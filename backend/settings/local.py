"""Single-process localhost development. The standard settings use Redis."""
from .settings import *  # noqa: F403

DEBUG = True
HALYK_DEFAULT_MODE = 'test'
PETCARE_LOCAL_MAIL = True
ALLOWED_HOSTS = ["localhost", "127.0.0.1", "testserver"]
CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}
CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}
WEBSOCKET_ALLOWED_ORIGINS = [
    f"http://{host}:{port}" for host in ("localhost", "127.0.0.1") for port in (5173, 5174, 5175, 8000)
]

