from datetime import timedelta
import re
import secrets

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import generics, permissions, serializers
from rest_framework.exceptions import ValidationError
from rest_framework.generics import get_object_or_404
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.clinics.access import has_clinic_role
from apps.clinics.models import Clinic, ClinicMembership
from apps.core.pagination import ApiPagination
from .email_codes import consume, digest
from .models import CustomUser, EmailChallenge, RecoveryRequest
from .passwords import set_recovered_password
from .serializers import ResetEmailSerializer
from .throttles import RegisterThrottle, LoginThrottle


class RecoveryContact(serializers.ModelSerializer):
    email = serializers.SerializerMethodField()
    phone = serializers.SerializerMethodField()

    def get_email(self, obj) -> str:
        domain = obj.email.rpartition('@')[-1].lower()
        if domain.endswith(('.example', '.test', '.invalid', '.localhost')) or domain in ('example.com', 'example.net', 'example.org'):
            return ''
        return obj.email

    def get_phone(self, obj) -> str:
        digits = re.sub(r'\D', '', obj.phone)
        if len(digits) < 7 or len(digits) > 15 or digits == '77000000000' or len(set(digits)) == 1:
            return ''
        return obj.phone

    class Meta:
        model = Clinic
        fields = ['id', 'name', 'email', 'phone']


def related_clinics(user):
    return Clinic.objects.filter(
        Q(pk__in=user.clinic_memberships.values('clinic_id')) |
        Q(pk__in=user.pets.values('clinic_id')) | Q(pk__in=user.appointments.values('clinic_id')) |
        Q(pk__in=user.order_set.values('clinic_id'))
    )


def serves_user(clinic, user):
    related = related_clinics(user)
    if related.exists():
        return related.filter(pk=clinic.pk).exists()
    # Owners who have just registered use the default clinic of the owner portal.
    first = Clinic.objects.filter(is_active=True).order_by('name', 'pk').values_list('pk', flat=True).first()
    return clinic.pk == first


def can_issue(clinic_id, user):
    if user.is_staff or user.is_superuser or not user.is_active or not user.has_usable_password():
        return False
    if user.clinic_memberships.filter(role=ClinicMembership.Role.ADMIN).exists():
        return False
    if user.clinic_memberships.filter(clinic_id=clinic_id, is_active=False).exists():
        return False
    return list(related_clinics(user).values_list('pk', flat=True)[:2]) == [clinic_id]


class RequestRecoveryHelp(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [RegisterThrottle]

    @extend_schema(request=ResetEmailSerializer, responses={204: None})
    def post(self, request, clinic_id):
        clinic = get_object_or_404(Clinic, pk=clinic_id, is_active=True)
        form = ResetEmailSerializer(data=request.data)
        form.is_valid(raise_exception=True)
        user = CustomUser.objects.filter(email__iexact=form.validated_data['email'], is_active=True).first()
        if user and user.has_usable_password() and serves_user(clinic, user):
            ticket, created = RecoveryRequest.objects.get_or_create(clinic=clinic, user=user)
            if not created:
                now = timezone.now()
                RecoveryRequest.objects.filter(pk=ticket.pk, closed_at__lte=now - timedelta(hours=1)).update(
                    requested_at=now, closed_at=None)
        return Response(status=204)


class RecoveryItem(serializers.ModelSerializer):
    email = serializers.EmailField(source='user.email', read_only=True)
    can_issue_code = serializers.SerializerMethodField()

    def get_can_issue_code(self, obj) -> bool:
        return can_issue(obj.clinic_id, obj.user)

    class Meta:
        model = RecoveryRequest
        fields = ['id', 'email', 'requested_at', 'can_issue_code']


class ClinicAdminOnly(permissions.BasePermission):
    def has_permission(self, request, view):
        return has_clinic_role(request.user, view.kwargs['clinic_id'], [ClinicMembership.Role.ADMIN])


class RecoveryQueue(generics.ListAPIView):
    permission_classes = [permissions.IsAuthenticated, ClinicAdminOnly]
    serializer_class = RecoveryItem
    pagination_class = ApiPagination
    queryset = RecoveryRequest.objects.none()

    def get_queryset(self):
        return RecoveryRequest.objects.filter(clinic_id=self.kwargs['clinic_id'], closed_at__isnull=True
            ).select_related('user').order_by('requested_at', 'pk')


class CloseRecoveryRequest(APIView):
    permission_classes = [permissions.IsAuthenticated, ClinicAdminOnly]

    @extend_schema(request=None, responses={204: None})
    def post(self, request, clinic_id, pk):
        ticket = get_object_or_404(RecoveryRequest, clinic_id=clinic_id, pk=pk)
        RecoveryRequest.objects.filter(pk=ticket.pk, closed_at__isnull=True).update(closed_at=timezone.now())
        return Response(status=204)


class VerifiedIdentity(serializers.Serializer):
    identity_verified = serializers.BooleanField()

    def validate_identity_verified(self, value):
        if not value:
            raise serializers.ValidationError('Verify the account holder’s identity first.')
        return value


class IssuedCode(serializers.Serializer):
    code = serializers.CharField()


def assisted_binding(ticket, user):
    return f'{user.password}:{ticket.pk}:{ticket.issued_by_id}'


class IssueRecoveryCode(APIView):
    permission_classes = [permissions.IsAuthenticated, ClinicAdminOnly]

    @extend_schema(request=VerifiedIdentity, responses=IssuedCode)
    @transaction.atomic
    def post(self, request, clinic_id, pk):
        form = VerifiedIdentity(data=request.data)
        form.is_valid(raise_exception=True)
        user_id = get_object_or_404(RecoveryRequest, pk=pk, clinic_id=clinic_id).user_id
        user = CustomUser.objects.select_for_update().get(pk=user_id)
        ticket = get_object_or_404(RecoveryRequest.objects.select_for_update(), pk=pk, clinic_id=clinic_id, closed_at__isnull=True)
        if not can_issue(clinic_id, user):
            raise ValidationError('This account cannot be reset by a clinic administrator.')
        ticket.issued_by = request.user
        ticket.save(update_fields=['issued_by'])
        code = secrets.token_urlsafe(18)
        email = user.email.lower()
        EmailChallenge.objects.update_or_create(email=email, purpose='assisted', defaults={
            'digest': digest(email, 'assisted', code, assisted_binding(ticket, user)),
            'issued_at': timezone.now(), 'failures': 0,
        })
        return Response({'code': code}, headers={'Cache-Control': 'no-store'})


class AssistedReset(ResetEmailSerializer):
    code = serializers.RegexField(r'^[a-zA-Z0-9_-]{24}\Z')
    password = serializers.CharField(min_length=8, max_length=256, trim_whitespace=False, write_only=True)


class UseRecoveryCode(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [LoginThrottle]

    @extend_schema(request=AssistedReset, responses={204: None})
    def post(self, request):
        form = AssistedReset(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        email = data['email'].lower()
        with transaction.atomic():
            user = CustomUser.objects.select_for_update().filter(email__iexact=email, is_active=True).first()
            if user:
                ticket = RecoveryRequest.objects.select_for_update().filter(user=user, closed_at__isnull=True,
                    issued_by__isnull=False, clinic__is_active=True).order_by('-requested_at').first()
                if (ticket and can_issue(ticket.clinic_id, user) and
                    has_clinic_role(ticket.issued_by, ticket.clinic_id, [ClinicMembership.Role.ADMIN]) and
                    consume(email, 'assisted', data['code'], assisted_binding(ticket, user))):
                    set_recovered_password(user, data['password'])
                    ticket.closed_at = timezone.now()
                    ticket.save(update_fields=['closed_at'])
                    return Response(status=204)
        raise ValidationError('Invalid or expired verification code.')
