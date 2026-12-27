"""Single-process localhost development. The standard settings use Redis."""
import os
from .settings import *  # noqa: F403
from .mail import MAILPIT_MAILER

DEBUG = True
HALYK_DEFAULT_MODE = 'test'
PETCARE_LOCAL_MAIL = PETCARE_EMAIL_MODE in {"auto", "console", "mailpit"}
PETCARE_MAILPIT_INBOX = PETCARE_EMAIL_MODE == "mailpit"
if PETCARE_MAILPIT_INBOX:
    MAILERS = {"default": MAILPIT_MAILER}
ALLOWED_HOSTS = ["localhost", "127.0.0.1", "testserver"]
CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}
CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}
WEBSOCKET_ALLOWED_ORIGINS = [
    f"http://{host}:{port}" for host in ("localhost", "127.0.0.1") for port in (5173, 5174, 5175, 8000)
]


# Require an explicit assertion that this database contains only test data.
OPEN_TEAM_REGISTRATION = (
    os.environ.get("PETCARE_TEST_DATA") == "1"
    and os.environ.get("OPEN_TEAM_REGISTRATION") == "1"
)
