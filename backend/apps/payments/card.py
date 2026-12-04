import hashlib
import hmac
import json
import time
import uuid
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


def locked_target(request, allow_free=False):
    serializer = CardTarget(data=request.data)
    serializer.is_valid(raise_exception=True)
    field, pk = next(iter(serializer.validated_data.items()))
    model = Appointment if field == 'appointment' else Order
    target = get_object_or_404(model.objects.select_for_update(), pk=pk, owner=request.user)
    amount = target.price_snapshot if field == 'appointment' else target.total_amount
    if target.status == 'cancelled' or amount < 0 or (amount == 0 and not allow_free):
        raise ValidationError('There is no outstanding amount for this booking.')
    return field, target, amount


def close_card_session(payment):
    # A checkout URL is only returned after its reference is committed.
    if not payment.provider_reference:
        return
    path = 'checkout/sessions/' + payment.provider_reference
    session = stripe_api(path)
    reconcile(payment, session)
    if session['status'] == 'open':
        session = stripe_api(path + '/expire', {}, 'expire:' + payment.provider_reference)
        reconcile(payment, session)
    if session['status'] != 'expired' and payment.status != Payment.Status.PAID:
        raise ValidationError('Card payment is processing. Try again after confirmation.')


class CardCheckout(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(request=CardTarget, responses=CardResponse)
    @transaction.atomic
    def post(self, request):
        field, target, amount = locked_target(request)
        if not all(os.environ.get(name) for name in ('STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET')):
            raise ProviderUnavailable('Card payments are not enabled at this clinic.')
        origin = os.environ.get('FRONTEND_ORIGIN', 'https://pet-care-center-group11.vercel.app').rstrip('/')
        # Even if the first request times out and rolls back locally, its retry identifies the same session.
        stable_id = uuid.uuid5(uuid.NAMESPACE_URL, f'{origin}/card/{field}/{target.pk}/{request.user.pk}')
        payment, created = Payment.objects.select_for_update().get_or_create(**{field: target}, defaults={
            'pk': stable_id, 'owner': request.user, 'amount': amount, 'method': 'online', 'provider': 'stripe',
            'idempotency_key': f'card:{field}:{target.pk}'})
        if payment.status == Payment.Status.PAID:
            return Response({'paid': True})
        if payment.status != Payment.Status.PENDING:
            raise ValidationError('Payment is closed.')
        if payment.method == Payment.Method.ON_SITE:
            payment.method = Payment.Method.ONLINE
            payment.provider = 'stripe'
            payment.provider_reference = ''
        elif payment.provider != 'stripe':
            raise ValidationError('Another payment method is already recorded.')
        if created:
            PaymentEvent.objects.create(payment=payment, to_status='pending', actor=request.user)
        session = None
        if payment.provider_reference:
            session = stripe_api('checkout/sessions/' + payment.provider_reference)
            reconcile(payment, session)
            if payment.status == Payment.Status.PAID:
                return Response({'paid': True})
        if not session or session['status'] == 'expired':
            result_url = origin + (f'/appointments/{target.pk}' if field == 'appointment' else '/pharmacy?tab=orders')
            fields = {
                'mode': 'payment', 'payment_method_types[0]': 'card', 'client_reference_id': str(payment.pk),
                'line_items[0][quantity]': 1, 'line_items[0][price_data][currency]': payment.currency.lower(),
                'line_items[0][price_data][unit_amount]': int(payment.amount * 100),
                'line_items[0][price_data][product_data][name]': 'Pet Care Center',
                'success_url': result_url, 'cancel_url': result_url,
            }
            previous = payment.provider_reference or 'first'
            key = f'checkout:{payment.pk}:{previous}'
            if payment.checkout_generation:
                key += f':{payment.checkout_generation}'
            session = stripe_api('checkout/sessions', fields, key)
            payment.provider_reference = session['id']
            payment.save(update_fields=['provider_reference', 'method', 'provider'])
        if session.get('status') != 'open' or not (session.get('url') or '').startswith('https://checkout.stripe.com/'):
            raise ValidationError('Payment is processing. Check again shortly.')
        return Response({'url': session['url'], 'paid': False})


class CardOnSite(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(request=CardTarget, responses=CardResponse)
    @transaction.atomic
    def post(self, request):
        field, target, amount = locked_target(request)
        payment = get_object_or_404(Payment.objects.select_for_update(), **{field: target})
        if payment.status == Payment.Status.PAID:
            return Response({'paid': True})
        if payment.status != Payment.Status.PENDING:
            raise ValidationError('Payment is closed.')
        if payment.method == Payment.Method.ON_SITE:
            return Response({'paid': False})
        if payment.provider != 'stripe':
            raise ValidationError('Another payment method is already recorded.')
        close_card_session(payment)
        if payment.status == Payment.Status.PAID:
            return Response({'paid': True})
        payment.method = Payment.Method.ON_SITE
        payment.provider = 'on_site'
        payment.provider_reference = ''
        payment.checkout_generation += 1
        payment.save(update_fields=['method', 'provider', 'provider_reference', 'checkout_generation'])
        return Response({'paid': False})


class CardNotification(APIView):
    authentication_classes = []
    permission_classes = [permissions.AllowAny]

    @extend_schema(exclude=True)
    def post(self, request):
        # Treat notifications solely as hints. Verify the status independently with Stripe.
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
        elif request.data.get('type') in ('refund.created', 'refund.updated', 'refund.failed'):
            from .card_refunds import handle_refund_notification
            handle_refund_notification(request.data.get('data', {}).get('object', {}))
        return Response(status=200)
