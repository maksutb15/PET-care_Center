import json
from email import policy
from email.parser import BytesParser
from smtplib import SMTPAuthenticationError
from unittest.mock import patch

from django.core.exceptions import ImproperlyConfigured
from django.test import override_settings
from rest_framework.test import APITestCase

from settings.mail import MAILPIT_MAILER, delivery_mode, smtp_mailer
from .email_codes import deliver
from .models import CustomUser, EmailChallenge


SMTP_ENV = {
    "PETCARE_SMTP_HOST": "smtp.example.test",
    "PETCARE_SMTP_USER": "test-user",
    "PETCARE_SMTP_PASSWORD": "test-password",
    "PETCARE_FROM_EMAIL": "clinic@example.test",
}


@override_settings(
    PETCARE_EMAIL_MODE="smtp", PETCARE_LOCAL_MAIL=False, PETCARE_MAILPIT_INBOX=False,
    PETCARE_FROM_EMAIL=SMTP_ENV["PETCARE_FROM_EMAIL"],
    MAILERS={"default": smtp_mailer(SMTP_ENV)},
)
class SmtpDeliveryTests(APITestCase):
    def test_starttls_delivery_has_branded_sender(self):
        with patch("smtplib.SMTP") as smtp:
            deliver("owner@example.test", "register", "123456")
        self.assertEqual(smtp.call_args.args, ("smtp.example.test", 587))
        connection = smtp.return_value
        connection.starttls.assert_called_once()
        connection.login.assert_called_once_with("test-user", "test-password")
        sender, recipients, raw = connection.sendmail.call_args.args
        self.assertEqual((sender, recipients), ("clinic@example.test", ["owner@example.test"]))
        message = BytesParser(policy=policy.default).parsebytes(raw)
        self.assertEqual(str(message["From"]), "Pet Care Center <clinic@example.test>")
        self.assertIn("123456", message.get_content())
        self.assertNotIn("local_mailpit", self.client.get("/api/auth/mail-status/").data)

    def test_implicit_tls_and_custom_port(self):
        config = dict(SMTP_ENV, PETCARE_SMTP_SECURITY="ssl")
        self.assertEqual(smtp_mailer(config)["OPTIONS"]["port"], 465)
        config["PETCARE_SMTP_PORT"] = "2465"
        with override_settings(MAILERS={"default": smtp_mailer(config)}), patch("smtplib.SMTP_SSL") as smtp:
            deliver("owner@example.test", "reset", "123456")
        self.assertEqual(smtp.call_args.args, ("smtp.example.test", 2465))
        self.assertIsNotNone(smtp.call_args.kwargs.get("context"))
        smtp.return_value.starttls.assert_not_called()

    def test_remote_smtp_rejects_unencrypted_or_incomplete_setup(self):
        for key, value in (("PETCARE_SMTP_SECURITY", "none"), ("PETCARE_FROM_EMAIL", "bad address"),
                           ("PETCARE_SMTP_PORT", "0"), ("PETCARE_SMTP_PASSWORD", "")):
            with self.subTest(key=key), self.assertRaises(ImproperlyConfigured):
                smtp_mailer(dict(SMTP_ENV, **{key: value}))

    def test_explicit_local_modes_cannot_start_on_hosted_settings(self):
        for mode in ("mailpit", "console"):
            for module in ("settings.cloud", "settings.settings"):
                with self.subTest(mode=mode, module=module), self.assertRaises(ImproperlyConfigured):
                    delivery_mode({"PETCARE_EMAIL_MODE": mode, "DJANGO_SETTINGS_MODULE": module})
            self.assertEqual(delivery_mode({"PETCARE_EMAIL_MODE": mode, "DJANGO_SETTINGS_MODULE": "settings.local"}), mode)

    def test_explicit_brevo_requires_key_and_sender(self):
        for options in ({}, {"BREVO_API_KEY": "test-key"}, {"PETCARE_FROM_EMAIL": "clinic@example.test"}):
            with self.subTest(options=list(options)), self.assertRaises(ImproperlyConfigured):
                delivery_mode(dict(options, PETCARE_EMAIL_MODE="brevo"))

    @override_settings(PETCARE_EMAIL_MODE="auto", BREVO_API_KEY="test-key")
    def test_existing_brevo_auto_delivery_still_uses_https(self):
        with patch("apps.users.email_codes.urlopen") as open_request:
            open_request.return_value.__enter__.return_value.status = 201
            deliver("owner@example.test", "register", "123456")
        request = open_request.call_args.args[0]
        self.assertEqual(request.full_url, "https://api.brevo.com/v3/smtp/email")
        self.assertEqual(json.loads(request.data)["sender"], {"email": "clinic@example.test", "name": "Pet Care Center"})

    def test_provider_refusal_rolls_back_registration_and_reset(self):
        owner = CustomUser.objects.create_user("owner@example.test", "Owner", password="OriginalPassword875!")
        with patch("smtplib.SMTP") as smtp:
            smtp.return_value.login.side_effect = SMTPAuthenticationError(535, b"Provider authentication failed")
            signup = self.client.post("/api/auth/register/", {
                "email": "new@example.test", "first_name": "New", "password": "OriginalPassword875!",
            })
            reset = self.client.post("/api/auth/password-reset/", {"email": owner.email})
        self.assertEqual((signup.status_code, reset.status_code), (503, 503))
        self.assertFalse(EmailChallenge.objects.exists())
        self.assertFalse(CustomUser.objects.filter(email="new@example.test").exists())

    @override_settings(PETCARE_EMAIL_MODE="mailpit", PETCARE_LOCAL_MAIL=True,
                       PETCARE_MAILPIT_INBOX=True, MAILERS={"default": MAILPIT_MAILER})
    def test_mailpit_only_uses_loopback_and_local_flag(self):
        self.assertTrue(self.client.get("/api/auth/mail-status/").data["local_mailpit"])
        with patch("smtplib.SMTP") as smtp:
            deliver("owner@example.test", "reset", "123456")
        self.assertEqual(smtp.call_args.args, ("127.0.0.1", 1025))
        smtp.return_value.login.assert_not_called()
