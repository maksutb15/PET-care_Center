import secrets

from django.db import transaction
from django.utils.crypto import constant_time_compare, salted_hmac
from drf_spectacular.utils import extend_schema
from rest_framework import permissions, serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import CustomUser
from .passwords import set_recovered_password
from .throttles import LoginThrottle


class GenerateBackupCode(serializers.Serializer):
    current_password = serializers.CharField(max_length=256, trim_whitespace=False, write_only=True)


class IssuedBackupCode(serializers.Serializer):
    backup_code = serializers.CharField(read_only=True)


class ResetWithBackupCode(serializers.Serializer):
    email = serializers.EmailField(max_length=100)
    backup_code = serializers.CharField(max_length=64, write_only=True)
    password = serializers.CharField(min_length=8, max_length=256, trim_whitespace=False, write_only=True)


def backup_digest(user, code):
    # Every password change also changes its salted encoding, invalidating older codes.
    value = f'{user.pk}:{user.password}:{code}'
    return salted_hmac('petcare.backup-code.v1', value, algorithm='sha256').hexdigest()


class BackupCodeThrottle(LoginThrottle):
    scope = 'backup_code'


class BackupCodeView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    throttle_classes = [BackupCodeThrottle]

    @extend_schema(request=GenerateBackupCode, responses=IssuedBackupCode)
    @transaction.atomic
    def post(self, request):
        serializer = GenerateBackupCode(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = CustomUser.objects.select_for_update().get(pk=request.user.pk, is_active=True)
        if not user.check_password(serializer.validated_data['current_password']):
            raise ValidationError('Current password is incorrect.')
        code = secrets.token_hex(16).upper()
        user.backup_code_digest = backup_digest(user, code)
        user.save(update_fields=['backup_code_digest'])
        display = '-'.join(code[i:i + 4] for i in range(0, len(code), 4))
        return Response({'backup_code': display}, headers={'Cache-Control': 'no-store'})


class BackupResetView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [BackupCodeThrottle]

    @extend_schema(request=ResetWithBackupCode, responses={204: None})
    @transaction.atomic
    def post(self, request):
        serializer = ResetWithBackupCode(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        code = data['backup_code'].replace('-', '').replace(' ', '').upper()
        user = CustomUser.objects.select_for_update().filter(email__iexact=data['email'], is_active=True).first()
        if not user or not user.backup_code_digest or not constant_time_compare(user.backup_code_digest, backup_digest(user, code)):
            raise ValidationError('Email or backup code is incorrect.')
        set_recovered_password(user, data['password'])
        user.backup_code_digest = ''
        user.save(update_fields=['backup_code_digest'])
        return Response(status=204, headers={'Cache-Control': 'no-store'})
