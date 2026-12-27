from django.core.management.base import BaseCommand

from apps.clinics.models import ClinicMembership


class Command(BaseCommand):
    help = "List inactive staff and drivers for manual review without changing access."

    def handle(self, *args, **options):
        rows = ClinicMembership.objects.filter(
            is_active=False, role__in=[ClinicMembership.Role.STAFF, ClinicMembership.Role.TRANSPORT]
        ).order_by("clinic_id", "pk")
        self.stdout.write("Pending and revoked access share the same flag. Verify each record before approval.")
        for row in rows:
            self.stdout.write(f"clinic={row.clinic_id} membership={row.pk} user={row.user_id} role={row.role}")
