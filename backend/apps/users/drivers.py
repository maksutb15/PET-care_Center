"""Private driver profiles and the limited directory visible before acceptance."""
from django.db import transaction
from rest_framework import generics, permissions, serializers
from rest_framework.exceptions import PermissionDenied

from apps.clinics.models import ClinicMembership
from .models import CustomUser


PUBLIC = ("id", "first_name", "last_name", "vehicle_model", "vehicle_color")
DETAILS = (*PUBLIC, "phone", "license_plate")
REQUIRED = DETAILS[1:]


def drivers_at(clinic_id, *, available=False):
    drivers = CustomUser.objects.filter(
        is_active=True, clinic_memberships__clinic_id=clinic_id,
        clinic_memberships__clinic__is_active=True, clinic_memberships__is_active=True,
        clinic_memberships__role=ClinicMembership.Role.TRANSPORT,
    )
    if available:
        drivers = drivers.filter(accepting_requests=True)
        for name in REQUIRED:
            drivers = drivers.exclude(**{name: ""})
    return drivers


class DriverListing(serializers.ModelSerializer):
    class Meta:
        model = CustomUser
        fields = PUBLIC
        read_only_fields = PUBLIC


class DriverProfile(serializers.ModelSerializer):
    class Meta:
        model = CustomUser
        fields = (*REQUIRED, "accepting_requests")

    def validate(self, attrs):
        if attrs.get("accepting_requests", self.instance.accepting_requests):
            errors = {key: "Required to accept new requests." for key in REQUIRED
                      if not attrs.get(key, getattr(self.instance, key)).strip()}
            if errors:
                raise serializers.ValidationError(errors)
        return attrs


class DriverProfileView(generics.RetrieveUpdateAPIView):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = DriverProfile
    http_method_names = ["get", "patch", "head", "options"]

    def get_object(self):
        user = self.request.user
        if not user.clinic_memberships.filter(
            is_active=True, clinic__is_active=True, role=ClinicMembership.Role.TRANSPORT,
        ).exists():
            raise PermissionDenied("Active driver membership required.")
        if self.request.method == "PATCH":
            return CustomUser.objects.select_for_update().get(pk=user.pk)
        return user

    @transaction.atomic
    def patch(self, request, *args, **kwargs):
        return super().patch(request, *args, **kwargs)
