import json
import os
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

from django.db import transaction
from rest_framework import permissions, serializers
from rest_framework.exceptions import ValidationError
from rest_framework.generics import get_object_or_404
from rest_framework.response import Response
from rest_framework.views import APIView
from drf_spectacular.utils import extend_schema
from apps.booking.models import Appointment
from apps.pharmacy.models import Order
from .models import Payment, PaymentEvent
from .providers import ProviderUnavailable
from .services import mark_paid
from .serializers import StrictSerializer


class CardTarget(StrictSerializer):
    appointment = serializers.IntegerField(required=False, min_value=1)
    order = serializers.UUIDField(required=False)

    def validate(self, data):
        if len(data) != 1:
            raise ValidationError('Choose one appointment or order.')
        return data


def stripe_api(path, fields=None, key=None):
    secret = os.environ.get('STRIPE_SECRET_KEY')
    if not secret:
        raise ProviderUnavailable()
    headers = {'Authorization': 'Bearer ' + secret}
    if key:
        headers['Idempotency-Key'] = key
    req = Request('https://api.stripe.com/v1/' + path, headers=headers,
                  data=urlencode(fields).encode() if fields is not None else None)
    try:
        with urlopen(req, timeout=12) as response:
            return json.load(response)
    except (HTTPError, URLError, TimeoutError, ValueError):
        raise ProviderUnavailable('Card service unavailable. Please try again later.')


def reconcile(payment, session):
    if (session.get('client_reference_id') != str(payment.pk)
        or session.get('amount_total') != int(payment.amount * 100)
        or session.get('currency') != payment.currency.lower()):
        raise ValidationError('Payment details do not match.')
    if session.get('payment_status') == 'paid' and payment.status == Payment.Status.PENDING:
        mark_paid(payment, None)


class CardResponse(serializers.Serializer):
    url = serializers.URLField(required=False)
    paid = serializers.BooleanField()


class CardCheckout(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(request=CardTarget, responses=CardResponse)
    def post(self, request):
        data = CardTarget(data=request.data)
        data.is_valid(raise_exception=True)
        field, pk = next(iter(data.validated_data.items()))
        model = Appointment if field == 'appointment' else Order
        if not all(os.environ.get(name) for name in ('STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET')):
            raise ProviderUnavailable('Card payments are not enabled at this clinic.')
        with transaction.atomic():
            target = get_object_or_404(model.objects.select_for_update(), pk=pk, owner=request.user)
            amount = target.price_snapshot if field == 'appointment' else target.total_amount
            if target.status == 'cancelled' or amount <= 0:
                raise ValidationError('There is no outstanding amount for this booking.')
            payment, created = Payment.objects.get_or_create(**{field:target}, defaults={
                'owner':request.user, 'amount':amount, 'method':'online','provider':'stripe',
                'idempotency_key':f'card:{field}:{pk}'})
            if created:
                PaymentEvent.objects.create(payment=payment, to_status='pending', actor=request.user)
            if payment.provider != 'stripe' or payment.method != 'online':
                raise ValidationError('Another payment method is already recorded.')
        # Persist payment identity before contacting the processor so retries reuse the same session.
        with transaction.atomic():
            payment = Payment.objects.select_for_update().get(pk=payment.pk)
            if payment.status == 'paid':
                return Response({'paid':True})
            if payment.status != 'pending':
                raise ValidationError('Payment is closed.')
            session = None
            if payment.provider_reference:
                session = stripe_api('checkout/sessions/' + payment.provider_reference)
                reconcile(payment, session)
                if payment.status == 'paid':
                    return Response({'paid':True})
            if not session or session['status'] == 'expired':
                origin = os.environ.get('FRONTEND_ORIGIN','https://pet-care-center-group11.vercel.app').rstrip('/')
                result_url = origin + (f'/appointments/{pk}' if field == 'appointment' else '/pharmacy?tab=orders')
                session = stripe_api('checkout/sessions', {
                    'mode':'payment','payment_method_types[0]':'card','client_reference_id':str(payment.pk),
                    'line_items[0][quantity]':1, 'line_items[0][price_data][currency]':payment.currency.lower(),
                    'line_items[0][price_data][unit_amount]':int(payment.amount*100),
                    'line_items[0][price_data][product_data][name]':'Pet Care Center',
                    'success_url':result_url,'cancel_url':result_url,
                }, f'checkout:{payment.pk}:{payment.provider_reference or "first"}')
                payment.provider_reference = session['id']
                payment.save(update_fields=['provider_reference'])
            if session.get('status') != 'open' or not (session.get('url') or '').startswith('https://checkout.stripe.com/'):
                raise ValidationError('Payment is processing. Check again shortly.')
            return Response({'url':session['url'], 'paid':False})


class CardNotification(APIView):
    authentication_classes = []
    permission_classes = [permissions.AllowAny]

    @extend_schema(exclude=True)
    def post(self, request):
        # Treat notifications solely as hints. Verify the status independently with Stripe.
        import hashlib, hmac, time
        secret = os.environ.get('STRIPE_WEBHOOK_SECRET','')
        parts = [part.split('=',1) for part in request.headers.get('Stripe-Signature','').split(',') if '=' in part]
        timestamp = next((v for k,v in parts if k=='t'),'')
        if not secret or not timestamp.isdigit() or len(timestamp)>12 or abs(time.time()-int(timestamp))>300:
            return Response(status=400)
        digest = hmac.new(secret.encode(),timestamp.encode()+b'.'+request.body,hashlib.sha256).hexdigest()
        if not any(k=='v1' and hmac.compare_digest(digest,v) for k,v in parts):
            return Response(status=400)
        if request.data.get('type')=='checkout.session.completed':
            session_id=request.data.get('data',{}).get('object',{}).get('id')
            if not session_id: return Response(status=400)
            with transaction.atomic():
                payment=Payment.objects.select_for_update().filter(provider='stripe',provider_reference=session_id).first()
                if payment and payment.status=='pending':
                    reconcile(payment,stripe_api('checkout/sessions/'+session_id))
        return Response(status=200)
