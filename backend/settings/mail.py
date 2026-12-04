from django.core.exceptions import ImproperlyConfigured, ValidationError
from django.core.validators import validate_email


def delivery_mode(env):
    mode = env.get("PETCARE_EMAIL_MODE", "auto").strip().lower()
    if mode not in {"auto", "brevo", "smtp", "mailpit", "console"}:
        raise ImproperlyConfigured("Unknown PETCARE_EMAIL_MODE.")
    if mode in {"mailpit", "console"} and env.get("DJANGO_SETTINGS_MODULE") != "settings.local":
        raise ImproperlyConfigured(f"PETCARE_EMAIL_MODE={mode} requires DJANGO_SETTINGS_MODULE=settings.local.")
    if mode == "brevo":
        if not env.get("BREVO_API_KEY"):
            raise ImproperlyConfigured("BREVO_API_KEY is required for Brevo delivery.")
        validate_sender(env)
    return mode


def validate_sender(env):
    try:
        validate_email(env.get("PETCARE_FROM_EMAIL", ""))
    except ValidationError as exc:
        raise ImproperlyConfigured("PETCARE_FROM_EMAIL must be a sender email address.") from exc


def smtp_mailer(env):
    required = ("PETCARE_SMTP_HOST", "PETCARE_SMTP_USER", "PETCARE_SMTP_PASSWORD", "PETCARE_FROM_EMAIL")
    for key in required:
        if not env.get(key):
            raise ImproperlyConfigured(f"{key} is required for SMTP delivery.")
    validate_sender(env)

    security = env.get("PETCARE_SMTP_SECURITY", "starttls").strip().lower()
    if security not in ("starttls", "ssl"):
        raise ImproperlyConfigured("PETCARE_SMTP_SECURITY must be starttls or ssl.")
    try:
        port = int(env.get("PETCARE_SMTP_PORT", 465 if security == "ssl" else 587))
    except ValueError as exc:
        raise ImproperlyConfigured("PETCARE_SMTP_PORT must be a port number.") from exc
    if not 1 <= port <= 65535:
        raise ImproperlyConfigured("PETCARE_SMTP_PORT must be between 1 and 65535.")
    return {
        "BACKEND": "django.core.mail.backends.smtp.EmailBackend",
        "OPTIONS": {
            "host": env["PETCARE_SMTP_HOST"].strip(),
            "port": port,
            "username": env["PETCARE_SMTP_USER"],
            "password": env["PETCARE_SMTP_PASSWORD"],
            "use_tls": security == "starttls",
            "use_ssl": security == "ssl",
            "timeout": 8,
        },
    }


MAILPIT_MAILER = {
    "BACKEND": "django.core.mail.backends.smtp.EmailBackend",
    "OPTIONS": {"host": "127.0.0.1", "port": 1025, "timeout": 8},
}
