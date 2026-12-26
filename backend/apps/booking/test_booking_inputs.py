from django.test import SimpleTestCase
from .serializers import ServiceSerializer, TransportInputSerializer, TransportSerializer


class BookingInputTests(SimpleTestCase):
    def test_negative_service_price_is_invalid(self):
        for price in ("0", "0.01", "-0.01"):
            with self.subTest(price=price):
                form = ServiceSerializer(data={"price": price}, partial=True)
                self.assertEqual(form.is_valid(), not price.startswith("-"), form.errors)

    def test_incomplete_coordinates_cannot_be_used_for_eta(self):
        for serializer in (TransportInputSerializer, TransportSerializer):
            for leg in ("pickup", "return"):
                for axis in ("latitude", "longitude"):
                    with self.subTest(serializer=serializer, leg=leg, axis=axis):
                        data = {"pickup_address": "Clinic Road", f"{leg}_{axis}": "0"}
                        form = serializer(data=data, partial=True)
                        self.assertFalse(form.is_valid())
                        other = "longitude" if axis == "latitude" else "latitude"
                        self.assertIn(f"{leg}_{other}", form.errors)

    def test_coordinates_are_optional_and_zero_is_valid(self):
        for serializer in (TransportInputSerializer, TransportSerializer):
            for pair in ({}, {"pickup_latitude": "0", "pickup_longitude": "0"}):
                form = serializer(data={"pickup_address": "Clinic Road", **pair}, partial=True)
                self.assertTrue(form.is_valid(), form.errors)
