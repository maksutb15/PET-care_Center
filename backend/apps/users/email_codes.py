import json
import secrets
from datetime import timedelta
from email.utils import formataddr
from urllib.error import URLError
from urllib.request import Request, urlopen

from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac
from rest_framework.exceptions import APIException

from .models import EmailChallenge


class DeliveryUnavailable(APIException):
    status_code = 503
    default_detail = "Email delivery is temporarily unavailable. Please try again later."
    default_code = "email_unavailable"


def mail_enabled():
    if settings.PETCARE_EMAIL_MODE == "smtp" or settings.PETCARE_LOCAL_MAIL:
        return True
    return settings.PETCARE_EMAIL_MODE in {"auto", "brevo"} and bool(settings.BREVO_API_KEY and settings.PETCARE_FROM_EMAIL)


def deliver(email, purpose, code):
    action = "complete your registration" if purpose == "register" else "reset your password"
    subject = "Pet Care Center verification code"
    message = f"Use {code} to {action} at Pet Care Center. It expires in 10 minutes. If you did not request this, ignore this email."
    if settings.PETCARE_LOCAL_MAIL or settings.PETCARE_EMAIL_MODE == "smtp":
        sender = formataddr(("Pet Care Center", settings.PETCARE_FROM_EMAIL or "clinic@petcare.example"))
        try:
            sent = send_mail(subject, message, sender, [email])
        except OSError as exc:
            raise DeliveryUnavailable() from exc
        if sent != 1:
            raise DeliveryUnavailable()
        return
    if not settings.BREVO_API_KEY or not settings.PETCARE_FROM_EMAIL:
        raise DeliveryUnavailable()
    payload = {"sender": {"name": "Pet Care Center", "email": settings.PETCARE_FROM_EMAIL},
               "to": [{"email": email}], "subject": subject, "textContent": message}
    request = Request("https://api.brevo.com/v3/smtp/email", data=json.dumps(payload).encode(),
                      headers={"api-key": settings.BREVO_API_KEY, "Content-Type": "application/json"})
    try:
        with urlopen(request, timeout=8) as response:
            if response.status != 201:
                raise DeliveryUnavailable()
    except (URLError, OSError) as exc:
        raise DeliveryUnavailable() from exc


def digest(email, purpose, code, binding):
    return salted_hmac("petcare.email-code", f"{purpose}:{email}:{binding}:{code}", algorithm="sha256").hexdigest()


@transaction.atomic
def issue(email, purpose, binding=""):
    now = timezone.now()
    EmailChallenge.objects.filter(issued_at__lt=now - timedelta(days=1)).delete()
    row, created = EmailChallenge.objects.select_for_update().get_or_create(email=email, purpose=purpose)
    if not created and row.issued_at > now - timedelta(minutes=1):
        return
    code = f"{secrets.randbelow(1000000):06d}"
    row.digest = digest(email, purpose, code, binding)
    row.issued_at = now
    row.failures = 0
    row.save()
    deliver(email, purpose, code)


def consume(email, purpose, code, binding=""):
    """Called inside the same transaction as the account change."""
    row = EmailChallenge.objects.select_for_update().filter(email=email, purpose=purpose).first()
    if not row or row.failures >= 5 or row.issued_at <= timezone.now() - timedelta(minutes=10):
        return False
    if not constant_time_compare(row.digest, digest(email, purpose, code, binding)):
        row.failures += 1
        row.save(update_fields=["failures"])
        return False
    row.delete()
    return True
