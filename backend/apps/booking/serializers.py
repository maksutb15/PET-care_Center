from datetime import datetime
from drf_spectacular.utils import extend_schema_field
from apps.users.drivers import DriverListing, drivers_at
from apps.core.contracts import TransportSummary
from .availability import ensure_slot_available
from apps.core.exceptions import SlotConflict
from datetime import timedelta
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework import serializers
from apps.clinics.models import Clinic
from apps.clinics.access import has_clinic_role, CLINIC_MANAGERS
from apps.clinics.models import ClinicMembership
from .models import Service, Appointment, TransportRequest, TransportStatusEvent


class ServiceSerializer(serializers.ModelSerializer):
    class Meta:
        model = Service
        fields = ["id", "clinic", "name", "description", "duration_minutes", "price", "is_active"]
        read_only_fields = ["id"]
        extra_kwargs = {"price": {"min_value": 0}}

    def validate_duration_minutes(self, value):
        if value < 1:
            raise serializers.ValidationError("Duration must be at least one minute.")
        return value

    def validate(self, attrs):
        if self.instance and "clinic" in attrs and attrs["clinic"] != self.instance.clinic:
            raise serializers.ValidationError("Cannot move a service to another clinic.")
        if self.instance and "duration_minutes" in attrs:
            new_duration = attrs["duration_minutes"]
            if new_duration != self.instance.duration_minutes and Appointment.objects.filter(
                service=self.instance, status=Appointment.Status.BOOKED,
                starts_at__gt=timezone.now(),
            ).exists():
                raise serializers.ValidationError("Cannot change duration while active bookings exist.")
        return attrs


def validate_trip_coordinates(attrs):
    errors = {}
    for leg in ("pickup", "return"):
        lat, lng = f"{leg}_latitude", f"{leg}_longitude"
        if (attrs.get(lat) is None) != (attrs.get(lng) is None):
            missing = lat if attrs.get(lat) is None else lng
            errors[missing] = "Enter both latitude and longitude or leave both blank."
    if errors:
        raise serializers.ValidationError(errors)


def create_transport(appointment, data):
    """Both booking paths validate availability in the transaction that saves the trip."""
    driver_id = data.pop("driver_id", None)
    if driver_id is not None:
        driver = drivers_at(appointment.clinic_id, available=True).select_for_update().filter(pk=driver_id).first()
        if not driver:
            raise serializers.ValidationError({"driver_id": "This driver is no longer available."})
        if not data.get("contact_phone"):
            raise serializers.ValidationError({"contact_phone": "Contact number is required."})
        data.update(assigned_driver=driver, owner_selected=True)
    return TransportRequest.objects.create(appointment=appointment, **data)


class TransportInputSerializer(serializers.Serializer):
    driver_id = serializers.IntegerField(min_value=1, required=False, write_only=True)
    pickup_latitude = serializers.DecimalField(max_digits=9, decimal_places=6, min_value=-90, max_value=90, required=False, allow_null=True)
    pickup_longitude = serializers.DecimalField(max_digits=9, decimal_places=6, min_value=-180, max_value=180, required=False, allow_null=True)
    return_latitude = serializers.DecimalField(max_digits=9, decimal_places=6, min_value=-90, max_value=90, required=False, allow_null=True)
    return_longitude = serializers.DecimalField(max_digits=9, decimal_places=6, min_value=-180, max_value=180, required=False, allow_null=True)

    pickup_address = serializers.CharField(max_length=255, error_messages={
        "required": "Pickup address is required.", "blank": "Pickup address is required.",
    })
    return_address = serializers.CharField(max_length=255, required=False)
    contact_phone = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")
    handling_notes = serializers.CharField(required=False, allow_blank=True, default="")
    preferred_pickup = serializers.CharField(max_length=100, required=False, allow_blank=True)

    def validate(self, attrs):
        validate_trip_coordinates(attrs)
        attrs.setdefault("return_address", attrs["pickup_address"])
        return attrs


class AppointmentSerializer(serializers.ModelSerializer):
    transport = TransportInputSerializer(required=False, write_only=True)
    pet_name = serializers.CharField(source="pet.name", read_only=True)
    service_name = serializers.CharField(source="service.name", read_only=True)
    service_duration_minutes = serializers.IntegerField(source="service.duration_minutes", read_only=True)
    clinic_name = serializers.CharField(source="clinic.name", read_only=True)
    ends_at = serializers.SerializerMethodField()
    payment_status = serializers.CharField(read_only=True)
    payment_provider = serializers.CharField(source="payment.provider", read_only=True, default=None)

    def get_ends_at(self, obj) -> datetime:
        return obj.starts_at + timedelta(minutes=obj.service.duration_minutes)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        transport = getattr(instance, "transport", None)
        data["transport"] = None if transport is None else {
            "id": transport.pk, "status": transport.status, "assigned_driver": transport.assigned_driver_id,
            "pickup_address": transport.pickup_address,
        }
        user = self.context["request"].user
        if user.is_superuser or instance.clinic_id in self.context.get("managed_clinics", ()):
            data["owner_name"] = f"{instance.owner.first_name} {instance.owner.last_name}".strip()
        return data

    class Meta:
        model = Appointment
        validators = []  # Slot conflicts are checked under the clinic lock and return 409.
        fields = ["id", "clinic", "owner", "pet", "service",
                  "starts_at", "status", "created_at", "payment_status", "payment_provider", "transport",
                  "pet_name", "service_name", "service_duration_minutes", "clinic_name", "ends_at", "price_snapshot"]
        read_only_fields = ["id", "owner", "status", "created_at", "payment_status", "price_snapshot"]

    def validate(self, attrs):
        clinic = attrs.get("clinic", getattr(self.instance, "clinic", None))
        pet = attrs.get("pet", getattr(self.instance, "pet", None))
        service = attrs.get("service", getattr(self.instance, "service", None))
        start = attrs.get("starts_at", getattr(self.instance, "starts_at", None))
        if not all([clinic, pet, service, start]):
            return attrs
        if not clinic.is_active or pet.owner_id != self.context["request"].user.pk:
            raise serializers.ValidationError("Clinic must be active and pet must belong to you.")
        if not service.is_active or service.clinic_id != clinic.pk:
            raise serializers.ValidationError("Service is not available in this clinic.")
        if start <= timezone.now():
            raise serializers.ValidationError({"starts_at": "Choose a future slot."})
        return attrs

    def create(self, validated_data):
        transport = validated_data.pop("transport", None)
        validated_data["owner"] = self.context["request"].user
        try:
            with transaction.atomic():
                clinic = Clinic.objects.select_for_update().get(pk=validated_data["clinic"].pk)
                ensure_slot_available(clinic, validated_data["service"], validated_data["starts_at"])
                validated_data["price_snapshot"] = Service.objects.get(pk=validated_data["service"].pk).price
                appointment = Appointment.objects.create(**validated_data)
                if transport is not None:
                    create_transport(appointment, transport)
                return appointment
        except IntegrityError:
            raise SlotConflict()


class RescheduleSerializer(serializers.Serializer):
    starts_at = serializers.DateTimeField()

    def validate_starts_at(self, value):
        if value <= timezone.now():
            raise serializers.ValidationError("Choose a future slot.")
        return value


class TransportEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = TransportStatusEvent
        fields = ["id", "from_status", "to_status", "actor", "note", "created_at"]
        read_only_fields = fields


class TransportAdvanceSerializer(serializers.Serializer):
    pickup_window = serializers.CharField(max_length=100, required=False)
    estimated_return = serializers.CharField(max_length=100, required=False)
    vehicle_capacity = serializers.CharField(max_length=160, required=False)
    status = serializers.ChoiceField(choices=TransportRequest.Status.choices)
    assigned_driver = serializers.IntegerField(min_value=1, required=False)
    staff_notes = serializers.CharField(required=False, allow_blank=True)
    rejection_reason = serializers.CharField(required=False, allow_blank=True)

    def validate(self, attrs):
        if attrs["status"] == TransportRequest.Status.REJECTED and not attrs.get("rejection_reason"):
            raise serializers.ValidationError({"rejection_reason": "Rejection reason is required."})
        return attrs


class TripDriver(DriverListing):
    phone = serializers.CharField(required=False)
    license_plate = serializers.CharField(required=False)

    class Meta(DriverListing.Meta):
        fields = (*DriverListing.Meta.fields, "phone", "license_plate")


class TransportSerializer(serializers.ModelSerializer):
    driver_id = serializers.IntegerField(min_value=1, required=False, write_only=True)
    driver = serializers.SerializerMethodField()

    @extend_schema_field(TripDriver(allow_null=True))
    def get_driver(self, obj):
        if obj.driver_snapshot:
            return obj.driver_snapshot
        if obj.assigned_driver_id:
            return DriverListing(obj.assigned_driver).data
        return None

    pet_name = serializers.CharField(source="appointment.pet.name", read_only=True)
    pet_size = serializers.CharField(source="appointment.pet.size", read_only=True)
    starts_at = serializers.DateTimeField(source="appointment.starts_at", read_only=True)
    appointment_status = serializers.CharField(source="appointment.status", read_only=True)
    clinic = serializers.IntegerField(source="appointment.clinic_id", read_only=True)
    clinic_address = serializers.CharField(source="appointment.clinic.address", read_only=True)
    pickup_latitude = serializers.DecimalField(max_digits=9, decimal_places=6, min_value=-90, max_value=90, required=False, allow_null=True)
    pickup_longitude = serializers.DecimalField(max_digits=9, decimal_places=6, min_value=-180, max_value=180, required=False, allow_null=True)
    return_latitude = serializers.DecimalField(max_digits=9, decimal_places=6, min_value=-90, max_value=90, required=False, allow_null=True)
    return_longitude = serializers.DecimalField(max_digits=9, decimal_places=6, min_value=-180, max_value=180, required=False, allow_null=True)

    history = TransportEventSerializer(many=True, read_only=True)
    pickup_address = serializers.CharField(max_length=255, error_messages={
        "required": "Pickup address is required.", "blank": "Pickup address is required.",
    })

    def validate(self, attrs):
        validate_trip_coordinates(attrs)
        attrs.setdefault("return_address", attrs.get("pickup_address", ""))
        return attrs

    def to_representation(self, instance):
        data = super().to_representation(instance)
        user = self.context["request"].user
        if instance.appointment.owner_id != user.pk and not has_clinic_role(
            user, instance.appointment.clinic_id, CLINIC_MANAGERS
        ):
            for field in ("staff_notes", "rejection_reason"):
                data.pop(field, None)
            for event in data["history"]:
                event.pop("note", None)
                event.pop("actor", None)
        return data

    class Meta:
        model = TransportRequest
        fields = [
            "id", "appointment", "pickup_address", "contact_phone", "driver_id", "driver", "owner_selected",
            "pet_name", "pet_size", "starts_at", "appointment_status", "clinic", "clinic_address",
            "handling_notes", "status", "assigned_driver", "updated_at",
            "return_address", "staff_notes", "rejection_reason", "history",
            "preferred_pickup", "pickup_window", "estimated_return", "vehicle_capacity",
            "pickup_latitude", "pickup_longitude", "return_latitude", "return_longitude",
        ]
        read_only_fields = ["id", "status", "assigned_driver", "owner_selected", "updated_at", "staff_notes", "rejection_reason", "history",
                            "pickup_window", "estimated_return", "vehicle_capacity"]

    def validate_appointment(self, appointment):
        if appointment.owner_id != self.context["request"].user.pk:
            raise serializers.ValidationError("Appointment is not yours.")
        if appointment.status != Appointment.Status.BOOKED:
            raise serializers.ValidationError("Appointment is not active.")
        if appointment.starts_at <= timezone.now():
            raise serializers.ValidationError("Pickup requires a future appointment.")
        if hasattr(appointment, "transport"):
            raise serializers.ValidationError("Transport already requested.")
        return appointment

    def create(self, validated_data):
        try:
            with transaction.atomic():
                # Cancellation or rescheduling may have happened since validation.
                current = Appointment.objects.select_for_update().get(
                    pk=validated_data["appointment"].pk)
                try:
                    validated_data["appointment"] = self.validate_appointment(current)
                except serializers.ValidationError as exc:
                    raise serializers.ValidationError({"appointment": exc.detail}) from exc
                return create_transport(validated_data.pop("appointment"), validated_data)
        except IntegrityError:
            raise serializers.ValidationError({"appointment": "Transport request already exists."})


class AppointmentResponseSerializer(AppointmentSerializer):
    transport = TransportSummary(read_only=True, allow_null=True)
    owner_name = serializers.CharField(read_only=True, required=False)

    class Meta(AppointmentSerializer.Meta):
        fields = AppointmentSerializer.Meta.fields + ["owner_name"]
