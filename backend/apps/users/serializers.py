from drf_spectacular.utils import extend_schema_field
from apps.core.contracts import MembershipSummary
from apps.clinics.models import ClinicMembership
from django.db import IntegrityError, transaction
from apps.core.exceptions import EmailExists
from django.contrib.auth import get_user_model, password_validation
from rest_framework import serializers
from .models import Invitation
from apps.pets.portrait import thumbnail

User = get_user_model()


class UserSerializer(serializers.ModelSerializer):
    memberships = serializers.SerializerMethodField()
    role = serializers.SerializerMethodField()

    def validate_portrait(self, value):
        return thumbnail(value, error_message='Choose a valid profile photo.')

    @extend_schema_field(MembershipSummary(many=True))
    def get_memberships(self, obj):
        if not hasattr(self, "_membership_rows"):
            self._membership_rows = list(obj.clinic_memberships.filter(
                is_active=True, clinic__is_active=True,
            ).select_related("clinic"))
        return [{"clinic": row.clinic_id, "clinic_name": row.clinic.name, "role": row.role}
                for row in self._membership_rows]

    def get_role(self, obj) -> str:
        if obj.is_superuser:
            return "admin"
        roles = {row["role"] for row in self.get_memberships(obj)}
        for membership, role in [(ClinicMembership.Role.ADMIN, "admin"),
                                 (ClinicMembership.Role.STAFF, "staff"),
                                 (ClinicMembership.Role.TRANSPORT, "driver")]:
            if membership in roles:
                return role
        return "owner"

    class Meta:
        model = User
        fields = ["id", "email", "first_name", "last_name", "avatar", "portrait",
                  "preferred_language", "timezone", "date_joined", "memberships", "role"]
        read_only_fields = ["id", "email", "date_joined"]


class RegistrationSerializer(serializers.ModelSerializer):
    code = serializers.RegexField(r"^[0-9]{6}\Z", write_only=True, required=False)
    email = serializers.EmailField(max_length=100)
    password = serializers.CharField(write_only=True, style={"input_type": "password"}, min_length=8, trim_whitespace=False)

    class Meta:
        model = User
        fields = ["id", "email", "first_name", "last_name", "password", "code"]
        read_only_fields = ["id"]

    def validate_email(self, value):
        value = value.strip().lower()
        if User.objects.filter(email__iexact=value).exists():
            raise EmailExists()
        return value

    def validate_password(self, value):
        password_validation.validate_password(value)
        return value

    def create(self, validated_data):
        try:
            with transaction.atomic():
                return User.objects.create_user(**validated_data)
        except IntegrityError:
            if User.objects.filter(email__iexact=validated_data["email"]).exists():
                raise EmailExists()
            raise


class ResetEmailSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=100)


class ResetPasswordSerializer(ResetEmailSerializer):
    code = serializers.RegexField(r"^[0-9]{6}\Z")
    password = serializers.CharField(min_length=8, max_length=256, trim_whitespace=False, write_only=True)


class InvitationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Invitation
        fields = ["id", "email", "clinic", "role", "invited_by",
                  "expires_at", "accepted_at", "created_at"]
        read_only_fields = ["id", "invited_by", "expires_at", "accepted_at", "created_at"]

    def validate_email(self, value):
        return value.strip().lower()
