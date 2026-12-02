from django.test import TestCase
from rest_framework.test import APIClient
from apps.clinics.models import Clinic, ClinicMembership
from apps.users.models import CustomUser


class TeamEnrollmentTests(TestCase):
    def test_self_signup_needs_admin_activation(self):
        clinic = Clinic.objects.create(name='Clinic', email='clinic@example.test')
        admin = CustomUser.objects.create_user('admin@example.test', 'Admin')
        ClinicMembership.objects.create(user=admin, clinic=clinic, role='clinic_admin')
        client = APIClient()
        url = f'/api/clinics/{clinic.pk}/request-access/'
        self.assertIn(client.post(url, {'role':'clinic_staff'}).status_code, [401, 403])
        for role, active_role in [('clinic_staff', 'staff'), ('clinic_transport', 'driver')]:
            user = CustomUser.objects.create_user(f'{role}@example.test', 'Person')
            client.force_authenticate(user)
            self.assertEqual(client.post(url, {'role':'clinic_admin'}).status_code, 400)
            for _ in range(2):
                self.assertEqual(client.post(url, {'role':role}).data, {'active':False})
            member = ClinicMembership.objects.get(user=user, clinic=clinic)
            self.assertEqual(client.get('/api/auth/me/').data['role'], 'owner')
            self.assertEqual(client.patch(f'/api/memberships/{member.pk}/', {'is_active':True}).status_code, 404)
            client.force_authenticate(admin)
            self.assertEqual(client.patch(f'/api/memberships/{member.pk}/', {'is_active':True}).status_code, 200)
            client.force_authenticate(user)
            self.assertEqual(client.get('/api/auth/me/').data['role'], active_role)
