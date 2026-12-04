from io import StringIO
from unittest.mock import patch
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings
from apps.booking.models import Service
from apps.pets.models import Pet
from apps.users.models import CustomUser
from .models import Clinic, ClinicMembership


class SeedDemoTests(TestCase):
    @override_settings(DEBUG=False)
    def test_production_requires_force(self):
        with self.assertRaises(CommandError):
            call_command('seed_demo', stdout=StringIO())
        self.assertEqual(Clinic.objects.count(), 0)
        call_command('seed_demo', force=True, stdout=StringIO())
        self.assertEqual(Clinic.objects.count(), 1)

    @override_settings(DEBUG=True)
    def test_idempotent_and_does_not_reset_passwords(self):
        call_command('seed_demo', stdout=StringIO())
        owner = CustomUser.objects.get(email='owner1@petcare.example')
        password_hash = owner.password
        call_command('seed_demo', password='DifferentPassword444!', stdout=StringIO())
        owner.refresh_from_db()
        self.assertEqual(owner.password, password_hash)
        self.assertEqual(CustomUser.objects.count(), 5)
        self.assertEqual(ClinicMembership.objects.count(), 3)
        self.assertEqual(Pet.objects.count(), 2)
        self.assertEqual(Service.objects.count(), 4)


@patch.dict('os.environ', {'CLINIC_ADMIN_PASSWORD': 'PrivateTestPassword123!'})
class InitializeClinicTests(TestCase):
    def test_bootstrap_can_run_twice(self):
        call_command('initialize_clinic')
        admin = CustomUser.objects.get(email='admin@petcare.example')
        original_hash = admin.password
        call_command('initialize_clinic')
        admin.refresh_from_db()
        self.assertEqual(admin.password, original_hash)
        self.assertTrue(admin.check_password('PrivateTestPassword123!'))
        self.assertFalse(CustomUser.objects.get(email='driver@petcare.example').has_usable_password())
        self.assertEqual(ClinicMembership.objects.count(), 2)
        self.assertEqual(Service.objects.count(), 6)
        self.assertFalse(Pet.objects.exists())

    def test_existing_owner_cannot_be_promoted_by_bootstrap(self):
        CustomUser.objects.create_user('admin@petcare.example', 'Existing', 'Owner', 'OwnerPassword123!')
        with self.assertRaises(CommandError):
            call_command('initialize_clinic')
        self.assertFalse(ClinicMembership.objects.exists())

    def test_bootstrap_preserves_edited_clinic_contact(self):
        call_command('initialize_clinic')
        Clinic.objects.update(email='reception@clinic.kz', phone='+7 (727) 111-22-33')
        call_command('initialize_clinic')
        clinic = Clinic.objects.get()
        self.assertEqual(clinic.email, 'reception@clinic.kz')
        self.assertEqual(clinic.phone, '+7 (727) 111-22-33')
