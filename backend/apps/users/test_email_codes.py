import re
from datetime import timedelta
from unittest.mock import patch

from django.core import mail
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from .email_codes import DeliveryUnavailable
from .models import CustomUser, EmailChallenge


def last_code():
    return re.search(r"\b[0-9]{6}\b", mail.outbox[-1].body).group()


@override_settings(PETCARE_LOCAL_MAIL=True)
class EmailCodeTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.email = "owner@demo.test"
        self.old = "OriginalPassword875!"
        self.new = "Replacement943!Password"
        self.user = CustomUser.objects.create_user(self.email, "Owner", password=self.old)
        self.start = "/api/auth/password-reset/"
        self.finish = self.start + "confirm/"

    def confirm(self, code, password=None):
        return self.client.post(self.finish, {"email": self.email, "code": code, "password": password or self.new})

    def test_reset_expires_consumes_and_revokes(self):
        token = Token.objects.create(user=self.user)
        self.assertEqual(self.client.post(self.start, {"email": self.email}).status_code, 202)
        code = last_code()
        self.assertEqual(self.confirm(code, "12345678").status_code, 400)
        self.assertEqual(self.confirm(code).status_code, 204)
        self.assertFalse(Token.objects.filter(pk=token.pk).exists())
        self.assertEqual(self.confirm(code).status_code, 400)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password(self.new))
        self.assertFalse(self.user.check_password(self.old))

    def test_unknown_address_and_resend(self):
        unknown = self.client.post(self.start, {"email": "absent@demo.test"})
        self.assertEqual(len(mail.outbox), 0)
        known = self.client.post(self.start, {"email": self.email})
        self.assertEqual((unknown.status_code, unknown.data), (known.status_code, known.data))
        self.client.post(self.start, {"email": self.email})
        self.assertEqual(len(mail.outbox), 1)
        code = last_code()
        EmailChallenge.objects.update(issued_at=timezone.now()-timedelta(minutes=11))
        self.assertEqual(self.confirm(code).status_code, 400)

    def test_attempt_limit_and_provider_failure(self):
        with patch("apps.users.email_codes.deliver", side_effect=DeliveryUnavailable):
            self.assertEqual(self.client.post(self.start, {"email": self.email}).status_code, 503)
        self.assertFalse(EmailChallenge.objects.exists())
        self.client.post(self.start, {"email": self.email})
        code = last_code()
        wrong = "000000" if code != "000000" else "111111"
        for _ in range(5):
            self.assertEqual(self.confirm(wrong).status_code, 400)
        self.assertEqual(self.confirm(code).status_code, 400)
