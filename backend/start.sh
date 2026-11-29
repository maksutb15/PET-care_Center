#!/bin/sh
set -eu
if [ "${DJANGO_SETTINGS_MODULE:-}" = "settings.cloud" ]; then
    python manage.py shell -c 'from django.db import connection; connection.cursor().execute("CREATE SCHEMA IF NOT EXISTS petcare")'
fi
python manage.py migrate --noinput
if [ "${DJANGO_SETTINGS_MODULE:-}" = "settings.cloud" ]; then
    python manage.py initialize_clinic
fi
python manage.py collectstatic --noinput
exec daphne -b 0.0.0.0 -p "${PORT:-8000}" --access-log /dev/null --websocket_timeout 3600 --websocket-max-message-size 2048 --websocket-max-frame-size 2048 settings.asgi:application
