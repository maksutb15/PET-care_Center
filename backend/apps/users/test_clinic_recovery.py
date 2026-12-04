from datetime import timedelta

from django.test import override_settings
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from apps.clinics.models import Clinic, ClinicMembership
from apps.pets.models import Pet
from .models import CustomUser, EmailChallenge, RecoveryRequest


@override_settings(PETCARE_LOCAL_MAIL=False, PETCARE_FROM_EMAIL='', BREVO_API_KEY='')
class ClinicRecoveryTests(APITestCase):
    def setUp(self):
        self.clinic = Clinic.objects.create(name='A Clinic', email='clinic@petcare.example', phone='+77000000000')
        self.other = Clinic.objects.create(name='B Clinic', email='desk@vet.kz', phone='+7 (727) 222-11-11')
        self.owner = CustomUser.objects.create_user('owner@sample.test', 'Owner', password='Original875!Password')
        self.pet = Pet.objects.create(name='Kit', owner=self.owner, clinic=self.clinic, species='cat')
        self.admin = CustomUser.objects.create_user('admin@sample.test', 'Admin')
        self.membership = ClinicMembership.objects.create(user=self.admin, clinic=self.clinic, role=ClinicMembership.Role.ADMIN)
        self.a = f'/api/clinics/{self.clinic.pk}/recovery-requests/'
        self.b = f'/api/clinics/{self.other.pk}/recovery-requests/'
        self.finish = '/api/auth/recovery-help/confirm/'
        self.email = self.owner.email
        self.password = 'SecureNew924!Password'

    def ask(self, email=None, clinic=None):
        return self.client.post(f'/api/auth/recovery-help/{(clinic or self.clinic).pk}/', {'email': email or self.email})

    def test_contacts_and_tenant_scoped_idempotent_private_queue(self):
        status = self.client.get('/api/auth/mail-status/').data
        self.assertFalse(status['email_codes'])
        first, second = status['clinics']
        self.assertEqual((first['email'], first['phone']), ('', ''))
        self.assertEqual((second['email'], second['phone']), (self.other.email, self.other.phone))
        for response in (self.ask('unknown@sample.test'), self.ask(clinic=self.other), self.ask(), self.ask()):
            self.assertEqual(response.status_code, 204)
            self.assertIsNone(response.data)
        self.assertEqual(RecoveryRequest.objects.count(), 1)
        self.assertIn(self.client.get(self.a).status_code, (401, 403))
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.client.get(self.a).status_code, 403)
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.get(self.b).status_code, 403)
        row = self.client.get(self.a).data['results'][0]
        self.assertEqual(row['email'], self.email)
        self.assertTrue(row['can_issue_code'])
        close = self.a + f"{row['id']}/close/"
        self.assertEqual(self.client.post(close).status_code, 204)
        self.assertEqual(self.client.post(close).status_code, 204)
        self.client.force_authenticate(None)
        self.ask()
        self.assertIsNotNone(RecoveryRequest.objects.get().closed_at)

    def issue(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.ask().status_code, 204)
        self.client.force_authenticate(self.admin)
        ticket = RecoveryRequest.objects.get()
        response = self.client.post(self.a + f'{ticket.pk}/issue/', {'identity_verified': True})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response['Cache-Control'], 'no-store')
        self.client.force_authenticate(None)
        return response.data['code']

    def finish_with(self, code):
        return self.client.post(self.finish, {'email': self.email, 'code': code, 'password': self.password})

    def test_assisted_code_rotates_expires_and_redeems_once(self):
        token = Token.objects.create(user=self.owner).key
        previous = self.issue()
        code = self.issue()
        self.assertNotEqual(previous, code)
        self.assertEqual(self.finish_with(previous).status_code, 400)
        self.assertNotEqual(EmailChallenge.objects.get().digest, code)
        EmailChallenge.objects.update(issued_at=timezone.now() - timedelta(minutes=11))
        self.assertEqual(self.finish_with(code).status_code, 400)
        code = self.issue()
        self.assertEqual(self.finish_with(code).status_code, 204)
        self.assertEqual(self.finish_with(code).status_code, 400)
        self.assertFalse(Token.objects.filter(key=token).exists())
        self.assertIsNotNone(RecoveryRequest.objects.get().closed_at)
        self.owner.refresh_from_db()
        self.assertTrue(self.owner.check_password(self.password))

    def test_five_attempts_and_scope_rechecked_at_redemption(self):
        code = self.issue()
        for _ in range(5):
            self.assertEqual(self.finish_with('x' * 24).status_code, 400)
        self.assertEqual(self.finish_with(code).status_code, 400)
        code = self.issue()
        Pet.objects.create(name='Elsewhere', owner=self.owner, clinic=self.other, species='cat')
        self.assertEqual(self.finish_with(code).status_code, 400)
        self.assertFalse(self.owner.check_password(self.password))

    def test_admin_cannot_issue_for_unrelated_privileged_or_multiclinic_users(self):
        self.ask()
        self.client.force_authenticate(self.admin)
        action = self.a + f'{RecoveryRequest.objects.get().pk}/issue/'
        self.assertEqual(self.client.post(action, {}).status_code, 400)
        self.assertEqual(self.client.post(action, {'identity_verified': False}).status_code, 400)
        self.pet.delete()
        self.assertEqual(self.client.post(action, {'identity_verified': True}).status_code, 400)
        ClinicMembership.objects.create(user=self.owner, clinic=self.clinic, role=ClinicMembership.Role.ADMIN)
        self.assertEqual(self.client.post(action, {'identity_verified': True}).status_code, 400)
        ClinicMembership.objects.filter(user=self.owner).update(role=ClinicMembership.Role.STAFF)
        self.owner.is_superuser = True
        self.owner.save(update_fields=['is_superuser'])
        self.assertEqual(self.client.post(action, {'identity_verified': True}).status_code, 400)
        self.owner.is_superuser = False
        self.owner.save(update_fields=['is_superuser'])
        ClinicMembership.objects.create(user=self.owner, clinic=self.other, role=ClinicMembership.Role.STAFF)
        self.assertEqual(self.client.post(action, {'identity_verified': True}).status_code, 400)
        self.assertFalse(EmailChallenge.objects.exists())
