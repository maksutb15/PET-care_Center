"""Render web service backed by Supabase PostgreSQL and Render Key Value."""
import os
from urllib.parse import urlsplit

from django.core.exceptions import ImproperlyConfigured

from .settings import *  # noqa: F403

DEBUG = False
HALYK_DEFAULT_MODE = 'test'
SECRET_KEY = os.environ["DJANGO_SECRET_KEY"]
ALLOWED_HOSTS = [os.environ["RENDER_EXTERNAL_HOSTNAME"]]
CORS_ALLOWED_ORIGINS = [os.environ["FRONTEND_ORIGIN"]]
CSRF_TRUSTED_ORIGINS = WEBSOCKET_ALLOWED_ORIGINS = CORS_ALLOWED_ORIGINS
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SECURE_SSL_REDIRECT = True
SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = True
SECURE_HSTS_SECONDS = 86400

DATABASES = {"default": dj_database_url.parse(os.environ["DATABASE_URL"], conn_max_age=0)}
if DATABASES["default"]["ENGINE"] != "django.db.backends.postgresql":
    raise ImproperlyConfigured("Cloud deployments require PostgreSQL.")
DATABASES["default"].setdefault("OPTIONS", {})["sslmode"] = "require"

# Session poolers accept ordinary SET statements across driver versions.
from django.db.backends.signals import connection_created
from django.dispatch import receiver


@receiver(connection_created)
def select_clinic_schema(sender, connection, **kwargs):
    with connection.cursor() as cursor:
        cursor.execute("SET search_path TO petcare")

redis_endpoint = urlsplit(os.environ["REDIS_URL"])
REDIS_URL = redis_endpoint._replace(path="/0").geturl()
CHANNEL_REDIS_URL = redis_endpoint._replace(path="/1").geturl()
CACHES["default"]["LOCATION"] = REDIS_URL
CHANNEL_LAYERS["default"]["CONFIG"]["hosts"][0]["address"] = CHANNEL_REDIS_URL
