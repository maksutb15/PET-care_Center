import os
from unittest.mock import patch
from rest_framework.test import APITestCase
from decimal import Decimal
from django.utils import timezone
from apps.users.models import CustomUser
from apps.clinics.models import Clinic
from apps.booking.models import Appointment, Service
from apps.pets.models import Pet
from .models import Payment


class CardTests(APITestCase):
    def setUp(self):
        self.owner=CustomUser.objects.create_user('card@example.test','Owner')
        clinic=Clinic.objects.create(email='card@clinic.test',name='Clinic')
        pet=Pet.objects.create(owner=self.owner,name='Pet')
        service=Service.objects.create(clinic=clinic,name='Exam',price=120)
        self.visit=Appointment.objects.create(clinic=clinic,owner=self.owner,pet=pet,service=service,starts_at=timezone.now(),price_snapshot=Decimal('120'))
        self.client.force_authenticate(self.owner)
        self.url='/api/payments/card-checkout/'
        self.payload={'appointment':self.visit.pk}

    @patch.dict(os.environ,STRIPE_SECRET_KEY='')
    def test_unconfigured_does_not_lock_payment(self):
        self.assertEqual(self.client.post(self.url,self.payload).status_code,503)
        self.assertFalse(Payment.objects.exists())

    @patch.dict(os.environ,STRIPE_SECRET_KEY='test-fixture', STRIPE_WEBHOOK_SECRET='fixture-signing-secret')
    @patch('apps.payments.card.stripe_api')
    def test_checkout_and_provider_confirmation(self, provider):
        provider.return_value={'id':'cs_test','status':'open','url':'https://checkout.stripe.com/test'}
        result=self.client.post(self.url,self.payload)
        self.assertEqual(result.status_code,200,result.data)
        payment=Payment.objects.get(appointment=self.visit)
        self.assertEqual(payment.status,'pending')
        self.assertEqual(provider.call_args.args[1]['line_items[0][price_data][unit_amount]'],12000)
        provider.return_value={'client_reference_id':str(payment.pk),'amount_total':12000,'currency':'kzt','payment_status':'paid','status':'complete'}
        self.assertEqual(self.client.post(self.url,self.payload).data,{'paid':True})
        self.assertEqual(self.client.post(self.url,self.payload).data,{'paid':True})
        self.assertEqual(payment.history.filter(to_status='paid').count(),1)
        self.client.force_authenticate(CustomUser.objects.create_user('other@card.test','Other'))
        self.assertEqual(self.client.post(self.url,self.payload).status_code,404)

    @patch.dict(os.environ, STRIPE_SECRET_KEY='test-fixture', STRIPE_WEBHOOK_SECRET='signed-test')
    @patch('apps.payments.card.stripe_api')
    def test_order_signed_notification_and_replay(self, provider):
        import hashlib
        import hmac
        import json
        import time
        from apps.pharmacy.models import Order

        order = Order.objects.create(owner=self.owner, clinic=self.visit.clinic, total_amount=Decimal('800.50'))
        provider.return_value = {'id': 'cs_order', 'status': 'open', 'url': 'https://checkout.stripe.com/example'}
        checkout = self.client.post(self.url, {'order': str(order.pk)}, format='json')
        self.assertEqual(checkout.status_code, 200, checkout.data)
        self.assertEqual(provider.call_args.args[1]['line_items[0][price_data][unit_amount]'], 80050)
        payment = Payment.objects.get(order=order)
        body = json.dumps({'type': 'checkout.session.completed', 'data': {'object': {'id': 'cs_order'}}}).encode()
        stamp = str(int(time.time()))
        signature = hmac.new(b'signed-test', stamp.encode() + b'.' + body, hashlib.sha256).hexdigest()
        webhook = '/api/payments/webhook/stripe/'
        self.client.force_authenticate(None)
        self.assertEqual(self.client.post(webhook, body, content_type='application/json').status_code, 400)
        provider.return_value = {'client_reference_id': str(payment.pk), 'currency': 'kzt',
                                 'payment_status': 'paid', 'amount_total': 1}
        headers = {'HTTP_STRIPE_SIGNATURE': f't={stamp},v1={signature}'}
        self.assertEqual(self.client.post(webhook, body, content_type='application/json', **headers).status_code, 400)
        payment.refresh_from_db()
        self.assertEqual(payment.status, 'pending')
        provider.return_value['amount_total'] = 80050
        for _ in range(2):
            self.assertEqual(self.client.post(webhook, body, content_type='application/json', **headers).status_code, 200)
        payment.refresh_from_db()
        self.assertEqual(payment.status, 'paid')
        self.assertEqual(payment.history.filter(to_status='paid').count(), 1)
