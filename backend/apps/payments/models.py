import uuid
from django.conf import settings
from django.db import models
from django.db.models import Q


class Payment(models.Model):
    class Status(models.TextChoices):
        PENDING = 'pending', 'Pending'
        PAID = 'paid', 'Paid'
        FAILED = 'failed', 'Failed'
        REFUNDED = 'refunded', 'Refunded'
        CANCELLED = 'cancelled', 'Cancelled'

    class Method(models.TextChoices):
        ON_SITE = 'on_site', 'On site'
        ONLINE = 'online', 'Online'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    appointment = models.OneToOneField('booking.Appointment', null=True, blank=True,
                                     on_delete=models.PROTECT, related_name='payment')
    order = models.OneToOneField("pharmacy.Order", null=True, blank=True, on_delete=models.PROTECT, related_name="payment")
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    currency = models.CharField(max_length=3, default='KZT')
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING)
    method = models.CharField(max_length=12, choices=Method.choices, default=Method.ON_SITE)
    provider = models.CharField(max_length=30, default='mock')
    provider_reference = models.CharField(max_length=200, blank=True)
    checkout_generation = models.PositiveIntegerField(default=0)
    idempotency_key = models.CharField(max_length=128)
    created_at = models.DateTimeField(auto_now_add=True)
    paid_at = models.DateTimeField(null=True, blank=True)

    @property
    def clinic_id(self):
        return self.appointment.clinic_id if self.appointment_id else self.order.clinic_id

    class Meta:
        constraints = [
            models.CheckConstraint(condition=(Q(appointment__isnull=False, order__isnull=True)
                                             | Q(appointment__isnull=True, order__isnull=False)), name='payment_exactly_one_target'),
            models.CheckConstraint(condition=Q(amount__gte=0), name='payment_nonnegative_amount'),
            models.UniqueConstraint(fields=['owner', 'idempotency_key'], name='payment_owner_idempotency'),
        ]


class HalykAttempt(models.Model):
    reference = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    invoice = models.CharField(max_length=15, unique=True)
    suffix = models.CharField(max_length=6, unique=True)
    mode = models.CharField(max_length=4)
    appointment = models.ForeignKey('booking.Appointment', null=True, blank=True, on_delete=models.PROTECT)
    order = models.ForeignKey('pharmacy.Order', null=True, blank=True, on_delete=models.PROTECT)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    status = models.CharField(max_length=12, default='pending')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=(Q(appointment__isnull=False, order__isnull=True)
                | Q(appointment__isnull=True, order__isnull=False)), name='halyk_attempt_one_target'),
        ]


class Refund(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        SUCCEEDED = "succeeded", "Succeeded"
        FAILED = "failed", "Failed"

    status = models.CharField(max_length=12, choices=Status.choices, default=Status.SUCCEEDED)
    request_key = models.CharField(max_length=128, null=True, blank=True)
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    payment = models.ForeignKey(Payment, on_delete=models.PROTECT, related_name='refunds')
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True)
    provider_reference = models.CharField(max_length=200, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)


    class Meta:
        constraints = [models.UniqueConstraint(fields=['payment', 'request_key'], name='payment_refund_request_key')]


class PaymentEvent(models.Model):
    payment = models.ForeignKey(Payment, on_delete=models.CASCADE, related_name='history')
    from_status = models.CharField(max_length=12, blank=True)
    to_status = models.CharField(max_length=12, choices=Payment.Status.choices)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True)
    event_key = models.CharField(max_length=200, unique=True, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at', 'pk']
