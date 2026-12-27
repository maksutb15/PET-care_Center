from datetime import timedelta

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.clinics.models import Clinic, ClinicMembership
from apps.pets.models import Pet
from apps.users.models import CustomUser
from apps.users.test_email_codes import last_code
from .models import Appointment, Service, TransportRequest


class DriverChoiceTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.clinic = Clinic.objects.create(name="Clinic", email="clinic@example.test")
        self.other = Clinic.objects.create(name="Other", email="other@example.test")
        self.owner = self.person("owner")
        self.staff = self.person("staff", "clinic_staff")
        self.admin = self.person("admin", "clinic_admin")
        self.driver = self.person("driver", "clinic_transport")
        self.second = self.person("second", "clinic_transport")
        self.outside = self.person("outside", "clinic_transport", self.other)
        self.pet = Pet.objects.create(owner=self.owner, name="Milo", species="dog")
        self.service = Service.objects.create(clinic=self.clinic, name="Checkup")
        self.profile = dict(first_name="Jordan", last_name="Demo", phone="+70000000000",
                            vehicle_model="Test Car", vehicle_color="Blue", license_plate="DEMO01",
                            accepting_requests=True)
        self.endpoint = "/api/auth/driver-profile/"
        self.directory = f"/api/clinics/{self.clinic.pk}/transport-drivers/"
        self.payload = dict(driver_id=self.driver.pk, pickup_address="A", return_address="B",
                            contact_phone="123", handling_notes="Harness")
        self.as_user(self.driver)
        self.assertEqual(self.client.patch(self.endpoint, self.profile, format="json").status_code, 200)
        self.as_user(self.owner)

    def person(self, name, role=None, clinic=None):
        user = CustomUser.objects.create(email=name+"@demo.test", first_name=name)
        if role:
            ClinicMembership.objects.create(user=user, clinic=clinic or self.clinic, role=role)
        return user

    def as_user(self, user):
        self.client.force_authenticate(user)

    def book(self, **extra):
        slots = self.client.get(f"/api/clinics/{self.clinic.pk}/slots/", {
            "service": self.service.pk, "date": timezone.now().date() + timedelta(days=2),
        }).data["slots"]
        data = dict(clinic=self.clinic.pk, pet=str(self.pet.pk), service=self.service.pk,
                    starts_at=slots[0]["starts_at"], **extra)
        return self.client.post("/api/appointments/", data, format="json")

    def test_driver_directory_and_profile_permissions(self):
        self.assertEqual(self.client.get(self.endpoint).status_code, 403)
        self.as_user(self.second)
        self.assertEqual(self.client.patch(self.endpoint, {"accepting_requests": True}, format="json").status_code, 400)
        self.as_user(self.outside)
        self.assertEqual(self.client.patch(self.endpoint, self.profile, format="json").status_code, 200)
        self.as_user(self.owner)
        self.assertEqual(self.client.get(self.directory).data, [
            dict(id=self.driver.pk, first_name="Jordan", last_name="Demo", vehicle_model="Test Car", vehicle_color="Blue")
        ])
        for driver in [self.outside, self.second, self.staff]:
            self.assertEqual(self.book(transport={**self.payload, "driver_id": driver.pk}).status_code, 400)
        self.assertFalse(Appointment.objects.exists())
        self.as_user(self.driver)
        self.client.patch(self.endpoint, {"accepting_requests": False}, format="json")
        self.as_user(self.owner)
        self.assertEqual(self.client.get(self.directory).data, [])
        self.assertEqual(self.book(transport=self.payload).status_code, 400)
        self.assertEqual(self.book().status_code, 201)

    def test_direct_trip_is_private_and_snapshot_is_immutable(self):
        result = self.book(transport=self.payload)
        self.assertEqual(result.status_code, 201, result.data)
        trip = result.data["transport"]["id"]
        url = f"/api/transport/{trip}/"
        advance = url+"advance/"
        before = self.client.get(url).data["driver"]
        for private in ("phone", "license_plate"):
            self.assertNotIn(private, before)
        self.as_user(self.second)
        self.assertEqual(self.client.get("/api/transport/").data["count"], 0)
        self.assertEqual(self.client.get(url).status_code, 404)
        self.assertEqual(self.client.post(advance, {"status": "confirmed"}).status_code, 404)
        for user in (self.owner, self.staff, self.admin):
            self.as_user(user)
            self.assertEqual(self.client.post(advance, {"status": "confirmed", "assigned_driver": self.second.pk}).status_code, 403)
            self.assertEqual(self.client.post(advance, {"status": "rejected", "rejection_reason": "x"}).status_code, 403)
        self.as_user(self.driver)
        self.assertEqual(self.client.post(advance, {"status": "picked_up"}).status_code, 400)
        self.client.patch(self.endpoint, {"accepting_requests": False}, format="json")
        self.assertEqual(self.client.post(advance, {"status": "confirmed"}).status_code, 200)
        self.client.patch(self.endpoint, {"phone": "999", "first_name": "Edited", "license_plate": "NEW"})
        self.as_user(self.admin)
        self.assertEqual(self.client.post(advance, {"status": "picked_up"}).status_code, 403)
        self.as_user(self.driver)
        for status in ("picked_up", "at_clinic", "returned"):
            self.assertEqual(self.client.post(advance, {"status": status}).status_code, 200)
        self.as_user(self.owner)
        saved = self.client.get("/api/transport/").data["results"][0]
        self.assertEqual(saved["status"], "returned")
        self.assertEqual(saved["driver"], {**before, "phone": self.profile["phone"], "license_plate": "DEMO01"})

    def test_add_to_existing_and_decline(self):
        appointment = self.book().data["id"]
        body = {**self.payload, "appointment": appointment}
        invalid = self.client.post("/api/transport/", {**body, "driver_id": self.second.pk})
        self.assertEqual(invalid.status_code, 400)
        result = self.client.post("/api/transport/", body)
        self.assertEqual(result.status_code, 201, result.data)
        url = f"/api/transport/{result.data['id']}/"
        self.as_user(self.driver)
        for reason, expected in [("  ", 400), ("No space", 200)]:
            response = self.client.post(url+"advance/", {"status": "rejected", "rejection_reason": reason})
            self.assertEqual(response.status_code, expected)
        self.as_user(self.owner)
        trip = self.client.get(url).data
        self.assertEqual(trip["rejection_reason"], "No space")
        self.assertNotIn("license_plate", trip["driver"])
        self.assertNotIn("phone", trip["driver"])
        self.assertEqual(Appointment.objects.get(pk=appointment).status, "booked")
        self.assertFalse(TransportRequest.objects.get().driver_snapshot)


@override_settings(OPEN_TEAM_REGISTRATION=True, PETCARE_LOCAL_MAIL=False, BREVO_API_KEY="")
class RegistrationTests(TestCase):
    def setUp(self):
        self.clinic = Clinic.objects.create(name="Demo", email="demo@clinic.test")
        self.client = APIClient()
        self.data = dict(email="person@example.test", first_name="Person", password="StrongDemo111!",
                         team_role="clinic_staff")
        self.url = "/api/auth/register/"

    def test_only_new_members_get_access(self):
        old = CustomUser.objects.create(email="old@demo.test")
        member = ClinicMembership.objects.create(user=old, clinic=self.clinic, role="clinic_staff", is_active=False)
        self.assertEqual(self.client.post(self.url, {**self.data, "team_role": "clinic_admin"}).status_code, 400)
        self.assertEqual(self.client.post(self.url, self.data).status_code, 201)
        self.assertEqual(self.client.post("/api/auth/login/", self.data).data["user"]["role"], "staff")
        self.client.force_authenticate(old)
        self.client.post(f"/api/clinics/{self.clinic.pk}/request-access/", {"role": "clinic_staff"})
        member.refresh_from_db()
        self.assertFalse(member.is_active)

    @override_settings(OPEN_TEAM_REGISTRATION=False)
    def test_team_approval_still_available(self):
        self.assertEqual(self.client.post(self.url, self.data).status_code, 201)
        self.assertFalse(ClinicMembership.objects.get().is_active)

    @override_settings(PETCARE_LOCAL_MAIL=True)
    def test_email_verification_precedes_driver_access(self):
        self.data["team_role"] = "clinic_transport"
        self.assertEqual(self.client.post(self.url, self.data).status_code, 202)
        self.assertFalse(ClinicMembership.objects.exists())
        self.assertEqual(self.client.post(self.url, {**self.data, "code": last_code()}).status_code, 201)
        self.assertEqual(self.client.post("/api/auth/login/", self.data).data["user"]["role"], "driver")
