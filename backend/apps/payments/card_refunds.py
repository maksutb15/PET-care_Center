"""Reconcile durable refund requests against the clinic's Stripe account."""
import uuid
from datetime import timedelta
from decimal import Decimal
from urllib.parse import urlencode

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from .card import stripe_api
from .models import Payment, Refund
from .providers import ProviderUnavailable
from .services import transition


def _find_existing(intent, refund):
    query = {'payment_intent': intent, 'limit': 100}
    while True:
        page = stripe_api('refunds?' + urlencode(query))
        for item in page['data']:
            if item.get('metadata', {}).get('petcare_refund') == str(refund.pk):
                return item
        if not page.get('has_more') or not page['data']:
            return None
        query['starting_after'] = page['data'][-1]['id']


def sync_refund(payment, refund, reference=None):
    """Caller holds the payment lock. Requests can be replayed safely after a timeout."""
    if refund.status != Refund.Status.PENDING:
        return
    session = stripe_api('checkout/sessions/' + payment.provider_reference)
    intent = session.get('payment_intent')
    if not intent or session.get('client_reference_id') != str(payment.pk):
        raise ValidationError('The card payment could not be verified.')
    reference = refund.provider_reference or reference
    if reference:
        remote = stripe_api('refunds/' + reference)
    elif timezone.now() - refund.created_at >= timedelta(hours=23):
        # Idempotency records may expire after 24 hours. Never replay a stale POST.
        remote = _find_existing(intent, refund)
        if remote is None:
            raise ProviderUnavailable('This refund requires review in the merchant dashboard.')
    else:
        remote = stripe_api('refunds', {
            'payment_intent': intent, 'amount': int(refund.amount * 100),
            'metadata[petcare_refund]': str(refund.pk)
        }, f'refund:{refund.pk}')
    if (remote.get('payment_intent') != intent or remote.get('amount') != int(refund.amount * 100)
            or remote.get('currency') != payment.currency.lower()
            or remote.get('metadata', {}).get('petcare_refund') != str(refund.pk)):
        raise ValidationError('Refund details do not match.')
    refund.provider_reference = remote['id']
    refund.status = {
        'succeeded': Refund.Status.SUCCEEDED, 'failed': Refund.Status.FAILED,
        'canceled': Refund.Status.FAILED,
    }.get(remote.get('status'), Refund.Status.PENDING)
    refund.save(update_fields=['provider_reference', 'status'])
    if refund.status == Refund.Status.SUCCEEDED:
        total = payment.refunds.filter(status=Refund.Status.SUCCEEDED).aggregate(total=Sum('amount'))['total'] or Decimal(0)
        if total == payment.amount and payment.status == Payment.Status.PAID:
            transition(payment, Payment.Status.REFUNDED, refund.actor)


def submit_after_commit(refund):
    def submit():
        try:
            with transaction.atomic():
                payment = Payment.objects.select_for_update().get(pk=refund.payment_id)
                sync_refund(payment, Refund.objects.get(pk=refund.pk))
        except (ProviderUnavailable, ValidationError):
            # The persistent pending request can be reconciled by its webhook or administrator.
            return
    transaction.on_commit(submit)


def handle_refund_notification(remote):
    raw = remote.get('metadata', {}).get('petcare_refund')
    try:
        identifier = uuid.UUID(str(raw))
    except ValueError:
        return
    refund = Refund.objects.filter(pk=identifier, payment__provider='stripe').first()
    if not refund or not remote.get('id'):
        return
    with transaction.atomic():
        payment = Payment.objects.select_for_update().get(pk=refund.payment_id)
        refund.refresh_from_db()
        sync_refund(payment, refund, remote['id'])
