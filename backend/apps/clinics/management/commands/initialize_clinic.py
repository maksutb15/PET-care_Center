import os

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.clinics.catalogue import initialize_catalogue
from apps.clinics.models import ClinicMembership
from apps.users.models import CustomUser


class Command(BaseCommand):
    help = "Initialize the hosted clinic, service catalogue and private staff account."

    @transaction.atomic
    def handle(self, *args, **options):
        password = os.environ["CLINIC_ADMIN_PASSWORD"]
        clinic, _ = initialize_catalogue()
        for email, first, role in [
            ("admin@petcare.example", "Clinic", ClinicMembership.Role.ADMIN),
            ("driver@petcare.example", "Jordan", ClinicMembership.Role.TRANSPORT),
        ]:
            user, created = CustomUser.objects.get_or_create(email=email, defaults={
                "first_name": first, "last_name": "Administrator" if role == ClinicMembership.Role.ADMIN else "Driver",
            })
            if created:
                user.set_password(password if role == ClinicMembership.Role.ADMIN else None)
                user.save(update_fields=["password"])
                ClinicMembership.objects.create(user=user, clinic=clinic, role=role)
            elif not ClinicMembership.objects.filter(user=user, clinic=clinic, role=role).exists():
                raise CommandError("Reserved staff email already belongs to another account.")
