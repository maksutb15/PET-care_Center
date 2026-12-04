"""Idempotent, fictional data for the Figma walkthrough on a local database."""
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from apps.booking.models import Appointment, TransportRequest
from apps.clinics.catalogue import initialize_catalogue
from apps.clinics.models import ClinicMembership
from apps.pets.models import Pet
from apps.users.models import CustomUser


class Command(BaseCommand):
    help = "Create the Pet Care Center design walkthrough in a local development database."

    @transaction.atomic
    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError("Prototype accounts are for local development only.")
        clinic, catalogue = initialize_catalogue()

        def account(email, first, last, role=None):
            person, created = CustomUser.objects.get_or_create(email=email, defaults={"first_name": first, "last_name": last})
            if created:
                person.set_password("DemoOnly-2026!")
                person.save(update_fields=["password"])
            if role:
                ClinicMembership.objects.get_or_create(clinic=clinic, user=person, defaults={"role": role})
            return person

        account("admin@petcare.example", "Clinic", "administrator", ClinicMembership.Role.ADMIN)
        account("qa.tester@petcare.example", "QA", "Tester", ClinicMembership.Role.ADMIN)
        driver = account("driver@petcare.example", "Jordan", "Demo", ClinicMembership.Role.TRANSPORT)
        account("staff@petcare.example", "Clinic", "staff", ClinicMembership.Role.STAFF)
        zone = ZoneInfo(clinic.timezone)
        day = timezone.localdate(timezone=zone) + timedelta(days=1)
        while day.weekday() >= 5:
            day += timedelta(days=1)
        for email, first, last, name, species, breed, size, weight, service, hour, minute in [
            ("alex@example.test", "Alex", "Morgan", "Milo", "dog", "Golden retriever", "large", 28, "Wellness exam", 10, 30),
            ("jamie@example.test", "Jamie", "Lee", "Luna", "cat", "Domestic shorthair", "small", 4, "Vaccination", 9, 0),
            ("sam@example.test", "Sam", "Taylor", "Charlie", "dog", "Beagle", "medium", 11, "Dental check", 11, 30),
        ]:
            owner = account(email, first, last)
            pet, _ = Pet.objects.get_or_create(owner=owner, name=name, defaults={
                "clinic": clinic, "species": species, "breed": breed, "size": size, "weight_kg": weight,
                "date_of_birth": date(day.year-3, 1, 1),
                "notes": "Friendly with people. Use a harness during transport. Bring his blue carrier and confirm the handoff with the owner." if name=="Milo" else "",
            })
            if Appointment.objects.filter(owner=owner, pet=pet, service=catalogue[service]).exists():
                continue
            start = datetime.combine(day, time(hour, minute), zone)
            visit = Appointment.objects.create(owner=owner, pet=pet, clinic=clinic, service=catalogue[service], starts_at=start)
            if name=="Milo":
                TransportRequest.objects.create(appointment=visit, pickup_address="24 Willow Street · Demo",
                    return_address="24 Willow Street · Demo", contact_phone="+0 000 000 0000 · Demo",
                    preferred_pickup="09:45 – 10:00 AM", handling_notes="Use a harness. Owner will provide a carrier.")
                Appointment.objects.create(owner=owner, pet=pet, clinic=clinic, service=catalogue["Vaccination"],
                    starts_at=start-timedelta(days=90),status=Appointment.Status.COMPLETED)
            elif name=="Luna":
                TransportRequest.objects.create(appointment=visit, pickup_address="8 Elm Lane · Demo", return_address="8 Elm Lane · Demo",
                    contact_phone="+0 000 000 0000 · Demo", status="confirmed", assigned_driver=driver,
                    pickup_window="08:20 – 08:35 AM", estimated_return="10:00 AM", vehicle_capacity="1 carrier")
        self.stdout.write("Prototype clinic is ready.")

