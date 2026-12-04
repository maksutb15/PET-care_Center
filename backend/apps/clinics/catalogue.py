from apps.booking.models import Service

from .models import Clinic, ClinicMembership


def initialize_catalogue():
    clinic = Clinic.objects.filter(memberships__user__email="admin@petcare.example",
                                   memberships__role=ClinicMembership.Role.ADMIN).order_by("pk").first()
    if clinic is None:
        clinic, _ = Clinic.objects.get_or_create(email="clinic@petcare.example", defaults={
            "name": "Pet Care Center", "timezone": "Asia/Almaty", "city": "Almaty",
            "address": "11 Demo Street", "phone": "+77000000000",
            "opening_hours": {d: [["09:00", "18:00"]] for d in ("mon", "tue", "wed", "thu", "fri")},
        })
    services = {}
    for name, minutes, description in [
        ("Wellness exam", 30, "A full health check and time to ask your questions."),
        ("Vaccination", 20, "Routine protection, based on your pet’s needs."),
        ("Dental check", 30, "A comfortable first look at oral health."),
        ("Skin & coat", 30, "Help with itching, irritation and coat changes."),
        ("Diagnostic visit", 45, "An assessment and a plan for further tests."),
        ("Follow-up visit", 20, "Review progress and discuss the next steps."),
    ]:
        services[name], _ = Service.objects.get_or_create(clinic=clinic, name=name, defaults={
            "duration_minutes": minutes, "description": description,
        })
    return clinic, services
