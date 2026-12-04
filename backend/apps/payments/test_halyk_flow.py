import os
from decimal import Decimal
from unittest.mock import patch

from django.utils import timezone
from rest_framework.test import APITestCase
from apps.booking.models import Appointment, Service
from apps.clinics.models import Clinic
from apps.pets.models import Pet
from apps.pharmacy.models import Order
from apps.users.models import CustomUser
from .models import HalykAttempt, Payment, Refund


class HalykFlowTests(APITestCase):
    def setUp(self):
        self.user = CustomUser.objects.create_user('h-owner@example.test', 'Owner')
        clinic = Clinic.objects.create(name='Clinic', email='halyk@clinic.test')
        self.enterContext(patch.dict(os.environ, HALYK_CLINIC_ID=str(clinic.pk)))
        pet = Pet.objects.create(owner=self.user, name='Pet')
        service = Service.objects.create(clinic=clinic, name='Exam', price=120)
        self.visit = Appointment.objects.create(owner=self.user, clinic=clinic, pet=pet, service=service,
            starts_at=timezone.now(), price_snapshot=Decimal('120.00'))
        self.order = Order.objects.create(owner=self.user, clinic=clinic, total_amount=Decimal('85.50'))
        self.client.force_authenticate(self.user)
        prefix = 'apps.payments.halyk_views.halyk.'
        self.mode = self.enterContext(patch(prefix+'mode', return_value='test'))
        self.bank = self.enterContext(patch(prefix+'checkout', return_value={
            'script_url':'https://test-epay.epayment.kz/payform/payment-api.js',
            'payment': {'invoiceId':'123456', 'auth':{'access_token':'fixture'}},
        }))
        self.status = self.enterContext(patch(prefix+'status', return_value='pending'))

    def checkout(self, target):
        return self.client.post('/api/payments/halyk/checkout/', target, format='json')

    def notify(self, attempt, data=None):
        return self.client.post(f'/api/payments/halyk/notify/{attempt.reference}/', data or {}, format='json')

    def test_sandbox_return_and_signed_launch_never_collect_real_money(self):
        result = self.checkout({'appointment': self.visit.pk})
        self.assertEqual(result.status_code, 200, result.data)
        attempt = HalykAttempt.objects.get()
        self.assertEqual(self.bank.call_args.kwargs['amount'], self.visit.price_snapshot)
        self.assertEqual(self.checkout({'appointment': self.visit.pk}).data['reference'], str(attempt.pk))
        self.assertFalse(Payment.objects.exists())
        self.client.force_authenticate(None)
        launch = self.client.post('/api/payments/halyk/launch/', {'ticket':result.data['ticket']})
        self.assertContains(launch, 'halyk.pay')
        self.assertEqual(launch['Cache-Control'], 'no-store')
        self.assertEqual(self.client.post('/api/payments/halyk/launch/', {'ticket':'invalid'}).status_code, 400)
        self.assertEqual(self.notify(attempt, {'status':'paid'}).status_code, 204)
        attempt.refresh_from_db()
        self.assertEqual(attempt.status,'pending')
        self.status.return_value = 'paid'
        self.assertEqual(self.notify(attempt).status_code, 204)
        self.assertFalse(Payment.objects.exists())

    def test_live_order_charge_and_full_refund_once(self):
        self.mode.return_value='live'
        checkout = self.checkout({'order':str(self.order.pk)})
        self.assertEqual(checkout.status_code, 200, checkout.data)
        self.assertEqual(self.bank.call_args.kwargs['amount'], self.order.total_amount)
        payment = Payment.objects.get(order=self.order)
        attempt = HalykAttempt.objects.get()
        self.status.return_value='paid'
        for _ in range(2):
            self.assertEqual(self.notify(attempt).status_code,204)
        payment.refresh_from_db()
        self.assertEqual(payment.status,'paid')
        self.assertEqual(payment.history.filter(to_status='paid').count(),1)
        self.status.return_value='refunded'
        self.assertEqual(self.notify(attempt).status_code,204)
        payment.refresh_from_db()
        self.assertEqual(payment.status,'refunded')
        self.assertEqual(Refund.objects.get(payment=payment).amount, self.order.total_amount)

    def test_foreign_target_and_manual_amount_rejected(self):
        self.assertEqual(self.checkout({'appointment':self.visit.pk, 'amount':1}).status_code,400)
        self.client.force_authenticate(CustomUser.objects.create_user('else@clinic.test','Else'))
        self.assertEqual(self.checkout({'appointment':self.visit.pk}).status_code,404)
        self.assertFalse(self.bank.called)

    def test_free_visit_uses_only_the_fixed_test_amount(self):
        self.visit.price_snapshot = Decimal('0.00')
        self.visit.save(update_fields=['price_snapshot'])
        response = self.checkout({'appointment': self.visit.pk})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(self.bank.call_args.kwargs['amount'], Decimal('100.00'))
        attempt = HalykAttempt.objects.get()
        history = self.client.get('/api/payments/halyk/history/')
        self.assertEqual(str(history.data['results'][0]['reference']), str(attempt.pk))
        self.mode.return_value = 'live'
        self.assertEqual(self.checkout({'appointment': self.visit.pk}).status_code, 400)
        self.assertFalse(Payment.objects.exists())
        self.visit.refresh_from_db()
        self.assertEqual(self.visit.price_snapshot, 0)

    def test_live_terminal_is_available_only_to_its_merchant_clinic(self):
        self.mode.return_value = 'live'
        other = Clinic.objects.create(name='Other', email='other-merchant@clinic.test')
        with patch.dict(os.environ, HALYK_CLINIC_ID=str(other.pk)):
            result = self.checkout({'appointment': self.visit.pk})
        self.assertEqual(result.status_code, 503)
        self.assertFalse(self.bank.called)
        self.assertFalse(Payment.objects.exists())
