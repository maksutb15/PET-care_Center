from datetime import timedelta
from decimal import Decimal

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.clinics.models import Clinic, ClinicMembership
from apps.payments.models import Payment, PaymentEvent
from apps.pets.models import Pet
from apps.users.models import CustomUser
from .models import Appointment, Service, TransportRequest


class WorkspaceTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.clinic = Clinic.objects.create(name='Test clinic', email='clinic@roles.test', address='Test clinic address')
        self.owner = CustomUser.objects.create_user('owner@roles.test', 'Owner')
        self.other = CustomUser.objects.create_user('other@roles.test', 'Other')
        self.admin = CustomUser.objects.create_user('admin@roles.test', 'Admin')
        self.staff = CustomUser.objects.create_user('staff@roles.test', 'Staff')
        self.driver = CustomUser.objects.create_user('driver@roles.test', 'Driver')
        self.second_driver = CustomUser.objects.create_user('driver2@roles.test', 'Driver Two')
        for user, role in [(self.admin, 'clinic_admin'), (self.staff, 'clinic_staff'),
                           (self.driver, 'clinic_transport'), (self.second_driver, 'clinic_transport')]:
            ClinicMembership.objects.create(user=user, clinic=self.clinic, role=role)
        pet = Pet.objects.create(owner=self.owner, name='Milo', species='cat', size='small', clinic=self.clinic)
        self.service = Service.objects.create(clinic=self.clinic, name='Checkup', price=Decimal('4500.00'))
        self.visit = Appointment.objects.create(owner=self.owner, pet=pet, clinic=self.clinic, service=self.service,
            starts_at=timezone.now()+timedelta(days=2), price_snapshot=Decimal('4500.00'))
        self.trip = TransportRequest.objects.create(appointment=self.visit, pickup_address='Test pickup',
            return_address='Test return', handling_notes='Carrier required', staff_notes='Private staff note',
            contact_phone='+77000000000', assigned_driver=self.driver, status='confirmed')

    def test_driver_sees_only_assigned_jobs_and_can_complete_handoffs(self):
        self.client.force_authenticate(self.driver)
        self.assertEqual(self.client.get('/api/auth/me/').data['role'], 'driver')
        jobs = self.client.get('/api/transport/').data['results']
        self.assertEqual(len(jobs), 1)
        self.assertEqual(jobs[0]['pet_name'], 'Milo')
        self.assertEqual(jobs[0]['clinic_address'], 'Test clinic address')
        self.assertNotIn('staff_notes', jobs[0])
        self.assertEqual(self.client.get('/api/pets/').data['count'], 0)
        self.assertEqual(self.client.get('/api/appointments/').data['count'], 0)
        self.assertEqual(self.client.get('/api/payments/').data['count'], 0)
        self.assertEqual(self.client.get('/api/memberships/').data['count'], 0)
        for status in ['picked_up', 'at_clinic', 'returned']:
            result = self.client.post(f'/api/transport/{self.trip.pk}/advance/', {'status': status})
            self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(self.trip.history.count(), 3)
        self.client.force_authenticate(self.second_driver)
        self.assertEqual(self.client.get('/api/transport/').data['count'], 0)
        self.assertEqual(self.client.get(f'/api/transport/{self.trip.pk}/').status_code, 404)

    def test_revoked_driver_cannot_access_assigned_job(self):
        ClinicMembership.objects.filter(user=self.driver).update(is_active=False)
        self.client.force_authenticate(self.driver)
        self.assertEqual(self.client.get('/api/auth/me/').data['role'], 'owner')
        self.assertEqual(self.client.get('/api/transport/').data['count'], 0)
        self.assertEqual(self.client.post(f'/api/transport/{self.trip.pk}/advance/', {'status': 'picked_up'}).status_code, 404)

    def test_staff_collects_snapshot_once_and_owner_sees_receipt(self):
        self.service.price = Decimal('9000.00')
        self.service.save()
        self.client.force_authenticate(self.staff)
        url = f'/api/appointments/{self.visit.pk}/mark-paid/'
        for _ in range(2):
            result = self.client.post(url)
            self.assertEqual(result.status_code, 200, result.data)
            self.assertEqual(result.data['payment_status'], 'paid_on_site')
            self.assertEqual(result.data['price_snapshot'], '4500.00')
        payment = Payment.objects.get(appointment=self.visit)
        self.assertEqual(payment.amount, Decimal('4500.00'))
        self.assertEqual(PaymentEvent.objects.filter(payment=payment, to_status='paid').count(), 1)
        self.assertEqual(payment.history.get(to_status='paid').actor, self.staff)
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.client.get(f'/api/appointments/{self.visit.pk}/').data['payment_status'], 'paid_on_site')
        self.assertEqual(self.client.post(url).status_code, 403)
        self.client.force_authenticate(self.driver)
        self.assertEqual(self.client.post(url).status_code, 404)
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get(f'/api/payments/{payment.pk}/').status_code, 403)

    def test_cancelled_and_online_cannot_be_marked_paid_on_site(self):
        self.client.force_authenticate(self.staff)
        url = f'/api/appointments/{self.visit.pk}/mark-paid/'
        self.visit.status = 'cancelled'; self.visit.save()
        self.assertEqual(self.client.post(url).status_code, 400)
        self.assertEqual(Payment.objects.count(), 0)
        self.visit.status = 'booked'; self.visit.save()
        payment = Payment.objects.create(appointment=self.visit, owner=self.owner, amount=4500, method='online', idempotency_key='online')
        self.assertEqual(self.client.post(url).status_code, 400)
        payment.refresh_from_db()
        self.assertEqual(payment.status, 'pending')

    def test_completed_visit_can_be_paid_later(self):
        self.visit.status = 'completed'; self.visit.save()
        self.client.force_authenticate(self.staff)
        self.assertEqual(self.client.post(f'/api/appointments/{self.visit.pk}/mark-paid/').status_code, 200)

    def test_only_admin_can_invite_and_change_memberships(self):
        membership = ClinicMembership.objects.get(user=self.driver)
        for user in [self.owner, self.staff, self.driver]:
            self.client.force_authenticate(user)
            self.assertEqual(self.client.post('/api/invitations/', {
                'clinic': self.clinic.pk, 'email': self.other.email, 'role': 'clinic_transport'}).status_code, 403)
            self.assertEqual(self.client.patch(f'/api/memberships/{membership.pk}/', {'role': 'clinic_admin'}).status_code, 404)
        self.client.force_authenticate(self.admin)
        invitation = self.client.post('/api/invitations/', {
            'clinic': self.clinic.pk, 'email': self.other.email, 'role': 'clinic_transport'})
        self.assertEqual(invitation.status_code, 201)
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.post('/api/invitations/accept/', {'token': invitation.data['invitation_token']}).status_code, 200)
        self.assertEqual(self.client.get('/api/auth/me/').data['role'], 'driver')

    def test_invitation_cannot_demote_last_admin(self):
        self.client.force_authenticate(self.admin)
        invite = self.client.post('/api/invitations/', {'clinic': self.clinic.pk, 'email': self.admin.email, 'role': 'clinic_staff'})
        self.assertEqual(self.client.post('/api/invitations/accept/', {'token': invite.data['invitation_token']}).status_code, 400)
        self.assertEqual(ClinicMembership.objects.get(user=self.admin).role, 'clinic_admin')
