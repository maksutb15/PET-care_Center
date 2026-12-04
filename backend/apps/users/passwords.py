from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework.authtoken.models import Token
from rest_framework.exceptions import ValidationError


def set_recovered_password(user, password):
    """The caller holds the user lock in the same transaction as token consumption."""
    try:
        validate_password(password, user)
    except DjangoValidationError as exc:
        raise ValidationError({'password': exc.messages}) from exc
    user.set_password(password)
    user.save(update_fields=['password'])
    Token.objects.filter(user=user).delete()
