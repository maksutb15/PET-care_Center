from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers
from apps.core.contracts import LoginRequest, InvitationAcceptRequest, InvitationAcceptResponse
from .throttles import LoginThrottle, RegisterThrottle
from apps.core.pagination import ApiPagination
import hashlib
import secrets
from datetime import timedelta
from django.conf import settings
from django.contrib.auth import authenticate
from django.db import transaction
from django.utils import timezone
from rest_framework import generics, permissions, status, viewsets
from rest_framework.authtoken.models import Token
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from apps.clinics.access import has_clinic_role, managed_clinic_ids
from apps.clinics.models import Clinic, ClinicMembership
from .models import CustomUser, Invitation
from .serializers import UserSerializer, RegistrationSerializer, InvitationSerializer, ResetEmailSerializer, ResetPasswordSerializer
from .email_codes import DeliveryUnavailable, consume, issue, mail_enabled
from .recovery import RecoveryContact
from .passwords import set_recovered_password


class CodeRequested(serializers.Serializer):
    code_required = serializers.BooleanField()


def code_sent():
    return Response({"code_required": True}, status=status.HTTP_202_ACCEPTED)


def invalid_code():
    raise ValidationError("Invalid or expired verification code.")


class MailStatus(serializers.Serializer):
    open_team_registration = serializers.BooleanField(required=False)
    email_codes = serializers.BooleanField()
    local_mailpit = serializers.BooleanField(required=False)
    clinics = RecoveryContact(many=True, required=False)


class MailStatusView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    @extend_schema(responses=MailStatus)
    def get(self, request):
        data = {"email_codes": mail_enabled()}
        if settings.OPEN_TEAM_REGISTRATION:
            data["open_team_registration"] = True
        if settings.PETCARE_MAILPIT_INBOX and settings.PETCARE_LOCAL_MAIL:
            data["local_mailpit"] = True
        if not data["email_codes"]:
            clinics = Clinic.objects.filter(is_active=True).order_by("name", "pk")
            data["clinics"] = RecoveryContact(clinics, many=True).data
        return Response(data, headers={"Cache-Control": "no-store"})


class RegisterView(generics.CreateAPIView):
    throttle_classes = [RegisterThrottle]
    permission_classes = [permissions.AllowAny]
    serializer_class = RegistrationSerializer

    @extend_schema(responses={201: RegistrationSerializer, 202: CodeRequested})
    def post(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"]
        code = serializer.validated_data.pop("code", None)
        if not mail_enabled():
            if code is not None:
                raise DeliveryUnavailable()
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        if code is None:
            issue(email, "register")
            return code_sent()
        with transaction.atomic():
            if consume(email, "register", code):
                serializer.save()
                return Response(serializer.data, status=status.HTTP_201_CREATED)
        invalid_code()


class ResetRequestView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [RegisterThrottle]

    @extend_schema(request=ResetEmailSerializer, responses={202: CodeRequested})
    def post(self, request):
        serializer = ResetEmailSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"].lower()
        if not mail_enabled():
            raise DeliveryUnavailable()
        user = CustomUser.objects.filter(email__iexact=email, is_active=True).first()
        if user and user.has_usable_password():
            issue(email, "reset", user.password)
        return code_sent()


class ResetConfirmView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    throttle_classes = [LoginThrottle]

    @extend_schema(request=ResetPasswordSerializer, responses={204: None})
    def post(self, request):
        serializer = ResetPasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        email = data["email"].lower()
        with transaction.atomic():
            user = CustomUser.objects.select_for_update().filter(email__iexact=email, is_active=True).first()
            if user and user.has_usable_password() and consume(email, "reset", data["code"], user.password):
                set_recovered_password(user, data["password"])
                return Response(status=status.HTTP_204_NO_CONTENT)
        invalid_code()


class LoginView(APIView):
    throttle_classes = [LoginThrottle]
    permission_classes = [permissions.AllowAny]

    @extend_schema(request=LoginRequest, responses=inline_serializer(name="LoginResponse", fields={
        "token": serializers.CharField(), "user": UserSerializer(),
    }))
    def post(self, request):
        email = request.data.get("email", "")
        password = request.data.get("password", "")
        if not isinstance(email, str) or not isinstance(password, str):
            raise ValidationError("Email and password are required.")
        user = authenticate(request, username=email.strip().lower(), password=password)
        if user is None or not user.is_active:
            raise ValidationError("Invalid login credentials.")
        token, _ = Token.objects.get_or_create(user=user)
        return Response({"token": token.key, "user": UserSerializer(user).data})


class LogoutView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(request=None, responses={204: None})
    def post(self, request):
        Token.objects.filter(user=request.user).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class MeView(generics.RetrieveUpdateAPIView):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = UserSerializer
    http_method_names = ["get", "patch", "head", "options"]

    def get_object(self):
        return self.request.user


class InvitationViewSet(viewsets.ModelViewSet):
    pagination_class = ApiPagination
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = InvitationSerializer
    http_method_names = ["get", "post", "head", "options"]

    def get_queryset(self):
        user = self.request.user
        qs = Invitation.objects.select_related("clinic", "invited_by")
        if user.is_superuser:
            return qs
        return qs.filter(clinic_id__in=managed_clinic_ids(user, [ClinicMembership.Role.ADMIN]))

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        clinic = serializer.validated_data["clinic"]
        if not has_clinic_role(request.user, clinic.pk, [ClinicMembership.Role.ADMIN]):
            raise PermissionDenied("Only clinic administrators can invite staff.")
        raw_token = secrets.token_urlsafe(32)
        invitation = Invitation.objects.create(
            clinic=clinic, email=serializer.validated_data["email"],
            role=serializer.validated_data["role"],
            invited_by=request.user,
            token_hash=hashlib.sha256(raw_token.encode()).hexdigest(),
            expires_at=timezone.now() + timedelta(days=7),
        )
        result = self.get_serializer(invitation).data
        # MVP: provide the one-time invite token to the administrator (no email service).
        result["invitation_token"] = raw_token
        return Response(result, status=status.HTTP_201_CREATED)

    @extend_schema(request=InvitationAcceptRequest, responses=InvitationAcceptResponse)
    @action(detail=False, methods=["post"])
    def accept(self, request):
        token = request.data.get("token")
        if not isinstance(token, str) or not token:
            raise ValidationError({"token": "Invitation token is required."})
        digest = hashlib.sha256(token.encode()).hexdigest()
        with transaction.atomic():
            invitation = Invitation.objects.select_for_update().filter(token_hash=digest).first()
            if invitation is None or invitation.is_expired or invitation.is_accepted:
                raise ValidationError({"token": "Invitation is invalid or expired."})
            if invitation.email.lower() != request.user.email.lower():
                raise PermissionDenied("Invitation belongs to another user.")
            if not invitation.clinic.is_active:
                raise ValidationError("Clinic is inactive.")
            Clinic.objects.select_for_update().get(pk=invitation.clinic_id)
            if not has_clinic_role(invitation.invited_by, invitation.clinic_id, [ClinicMembership.Role.ADMIN]):
                raise ValidationError("This invitation is no longer authorized. Ask your clinic administrator for a new code.")
            existing = ClinicMembership.objects.filter(user=request.user, clinic=invitation.clinic, is_active=True).first()
            if existing and existing.role != invitation.role:
                raise ValidationError("You already belong to this clinic. Ask the administrator to update your role in Team.")
            ClinicMembership.objects.update_or_create(
                user=request.user, clinic=invitation.clinic,
                defaults={"role": invitation.role, "is_active": True},
            )
            invitation.accepted_at = timezone.now()
            invitation.save(update_fields=["accepted_at"])
        return Response({"clinic": invitation.clinic_id, "role": invitation.role})
