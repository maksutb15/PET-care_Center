import os
import secrets
from decimal import Decimal
from urllib.parse import urlencode

from django.core import signing
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.http import HttpResponse
from django.utils.html import format_html, json_script
from drf_spectacular.utils import extend_schema
from rest_framework import permissions, serializers
from rest_framework.exceptions import ValidationError
from rest_framework.generics import ListAPIView, get_object_or_404
from apps.core.pagination import ApiPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from . import halyk
from .card import CardTarget, locked_target
from .models import HalykAttempt, Payment, PaymentEvent, Refund
from .providers import ProviderUnavailable
from .services import mark_paid, transition


def new_attempt(field, target, amount, mode):
    for _ in range(8):
        suffix = f'{secrets.randbelow(1000000):06}'
        invoice = str(secrets.randbelow(90000000) + 10000000) + suffix
        try:
            with transaction.atomic():
                return HalykAttempt.objects.create(**{field: target}, amount=amount, mode=mode,
                                                   invoice=invoice, suffix=suffix)
        except IntegrityError:
            if not HalykAttempt.objects.filter(suffix=suffix).exists():
                raise
    raise ProviderUnavailable('Cannot allocate a bank invoice. Try again.')


def sync_attempt(reference):
    """Lock the payment before the attempt, including when processing a bank callback."""
    with transaction.atomic():
        payment = Payment.objects.select_for_update().filter(provider='halyk', provider_reference=str(reference),
                                                             method=Payment.Method.ONLINE).first()
        attempt = get_object_or_404(HalykAttempt.objects.select_for_update(), pk=reference)
        target = attempt.appointment if attempt.appointment_id else attempt.order
        if attempt.mode != halyk.clinic_mode(target.clinic_id):
            raise ProviderUnavailable('This invoice belongs to a different bank environment.')
        if attempt.status in ('failed', 'refunded'):
            return attempt
        state = halyk.status(invoice=attempt.invoice, amount=attempt.amount, reference=str(reference))
        if state == 'refunded':
            attempt.status = state
            attempt.save(update_fields=['status'])
            if payment and attempt.mode == 'live' and payment.status != 'refunded':
                Refund.objects.get_or_create(payment=payment, request_key=f'halyk-full:{reference}',
                                             defaults={'amount': attempt.amount, 'status': Refund.Status.SUCCEEDED})
                transition(payment, Payment.Status.REFUNDED)
        elif state in ('paid', 'failed') and attempt.status == 'pending':
            attempt.status = state
            attempt.save(update_fields=['status'])
            if attempt.mode == 'live' and payment and payment.status == Payment.Status.PENDING:
                if state == 'paid':
                    mark_paid(payment, None)
                else:
                    payment.method = Payment.Method.ON_SITE
                    payment.provider = 'on_site'
                    payment.provider_reference = ''
                    payment.save(update_fields=['method', 'provider', 'provider_reference'])
        return attempt


class HalykResponse(serializers.Serializer):
    reference = serializers.UUIDField()
    mode = serializers.CharField()
    status = serializers.CharField()
    launch_url = serializers.URLField(required=False)
    ticket = serializers.CharField(required=False)


def receipt(attempt):
    return {'reference': str(attempt.pk), 'mode': attempt.mode, 'status': attempt.status}


class HalykCheckout(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(request=CardTarget, responses=HalykResponse)
    @transaction.atomic
    def post(self, request):
        mode = halyk.mode()
        if not mode:
            raise ProviderUnavailable('Halyk ePay is unavailable.')
        field, target, amount = locked_target(request, allow_free=mode == 'test')
        if not halyk.clinic_mode(target.clinic_id):
            raise ProviderUnavailable('Halyk ePay is not enabled for this clinic.')
        if amount == 0 and mode == 'test':
            amount = Decimal('100.00')
        payment = Payment.objects.select_for_update().filter(**{field: target}).first()
        if payment and (payment.status != 'pending' or
                        payment.method == 'online' and payment.provider != 'halyk'):
            raise ValidationError('Another payment is already recorded.')
        attempts = HalykAttempt.objects.filter(**{field: target}, mode=mode)
        attempt = attempts.filter(status='pending').order_by('-created_at').first()
        if attempt:
            if sync_attempt(attempt.pk).status != 'pending':
                attempt.refresh_from_db()
                if attempt.status in ('paid', 'refunded'):
                    return Response(receipt(attempt))
                attempt = None
        if not attempt:
            attempt = new_attempt(field, target, amount, mode)
        if mode == 'live':
            if payment is None:
                payment = Payment.objects.create(**{field: target}, owner=request.user, amount=amount,
                    idempotency_key=f'halyk:{attempt.pk}', method='online', provider='halyk')
                PaymentEvent.objects.create(payment=payment, to_status='pending', actor=request.user)
            payment.provider = 'halyk'
            payment.method = 'online'
            payment.provider_reference = str(attempt.pk)
            payment.save(update_fields=['provider', 'method', 'provider_reference'])
        origin = os.environ.get('FRONTEND_ORIGIN', 'http://127.0.0.1:5174').rstrip('/')
        path = f'/appointments/{target.pk}' if field == 'appointment' else '/pharmacy'
        query = {'halyk': str(attempt.pk)}
        if field == 'order':
            query['tab'] = 'orders'
        language = request.headers.get('Accept-Language', 'en').split(',')[0].split('-')[0]
        descriptor = halyk.checkout(invoice=attempt.invoice, amount=attempt.amount, reference=str(attempt.pk),
            email=request.user.email, return_url=origin+path+'?'+urlencode(query),
            callback_url=request.build_absolute_uri(f'/api/payments/halyk/notify/{attempt.pk}/'),
            language={'kk':'kaz','ru':'rus'}.get(language,'eng'))
        return Response({**receipt(attempt), 'launch_url': request.build_absolute_uri('/api/payments/halyk/launch/'),
                         'ticket': signing.dumps(descriptor, salt='halyk-launch')}, headers={'Cache-Control':'no-store'})


class HalykHistoryItem(serializers.ModelSerializer):
    class Meta:
        model = HalykAttempt
        fields = ['reference', 'appointment', 'order', 'mode', 'amount', 'status', 'created_at']
        read_only_fields = fields


class HalykHistory(ListAPIView):
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = ApiPagination
    serializer_class = HalykHistoryItem

    def get_queryset(self):
        if getattr(self, 'swagger_fake_view', False):
            return HalykAttempt.objects.none()
        user = self.request.user
        return HalykAttempt.objects.filter(Q(appointment__owner=user) | Q(order__owner=user)).order_by('-created_at', 'pk')


class HalykReceipt(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(request=None, responses=HalykResponse)
    def post(self, request, reference):
        owned = HalykAttempt.objects.filter(Q(appointment__owner=request.user) | Q(order__owner=request.user))
        get_object_or_404(owned, pk=reference)
        return Response(receipt(sync_attempt(reference)), headers={'Cache-Control':'no-store'})


class HalykNotification(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    @extend_schema(exclude=True)
    def post(self, request, reference):
        sync_attempt(reference)
        return Response(status=204)


class HalykLaunch(APIView):
    authentication_classes = []
    permission_classes = [permissions.AllowAny]

    @extend_schema(exclude=True)
    def post(self, request):
        try:
            data = signing.loads(request.data.get('ticket', ''), salt='halyk-launch', max_age=120)
        except signing.BadSignature:
            return HttpResponse('Checkout link expired. Return to Pet Care Center to try again.', status=400)
        script = data['script_url']
        nonce = secrets.token_urlsafe(24)
        html = format_html('<!doctype html><html><head><meta charset="utf-8"><title>Halyk ePay</title></head>'
            '<body><p>Pet Care Center · Halyk ePay</p>{}<script nonce="{}" src="{}"></script>'
            '<script nonce="{}">halyk.pay(JSON.parse(document.getElementById("checkout").textContent))</script></body></html>',
            json_script(data['payment'], 'checkout'), nonce, script, nonce)
        response = HttpResponse(html)
        response['Cache-Control'] = 'no-store'
        response['Referrer-Policy'] = 'no-referrer'
        response['Content-Security-Policy'] = (f"sandbox allow-scripts allow-forms allow-top-navigation; default-src 'none'; "
                                               f"script-src 'nonce-{nonce}'; base-uri 'none'; frame-ancestors 'none'")
        return response
