from datetime import date, timedelta
from io import StringIO

from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone


class BillApiTests(TestCase):
    def create_bill(self, **fields):
        response = self.client.post(
            "/api/bills/",
            {
                "name": "Apartment rent",
                "amount": "1200.00",
                "category": "Housing",
                "frequency": "monthly",
                "due_date": "2025-01-31",
            } | fields,
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        return response.json()["bill"]

    def pay_bill(self, bill_id, **fields):
        return self.client.post(f"/api/bills/{bill_id}/paid/", fields, content_type="application/json")

    def test_create_list_edit_and_delete(self):
        bill = self.create_bill(name="  Apartment rent ")
        self.assertEqual(bill["name"], "Apartment rent")
        self.assertEqual(bill["notes"], "")
        self.assertEqual(self.client.get("/api/bills/").json(), {"bills": [bill]})

        url = f"/api/bills/{bill['id']}/"
        response = self.client.patch(
            url, {"amount": "1350.5", "notes": "Lease renewal"}, content_type="application/json"
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["bill"]["amount"], "1350.50")
        self.assertEqual(response.json()["bill"]["notes"], "Lease renewal")
        self.assertEqual(response.json()["bill"]["due_date"], "2025-01-31")

        self.assertEqual(self.client.delete(url).status_code, 204)
        self.assertEqual(self.client.get("/api/bills/").json(), {"bills": []})
        self.assertEqual(self.client.delete(url).status_code, 404)

    def test_recurring_payment_preserves_anchor_and_rejects_stale_retry(self):
        bill = self.create_bill()
        first = self.pay_bill(bill["id"], paid_on="2025-01-25", expected_due_date="2025-01-31")
        self.assertEqual(first.status_code, 200, first.content)
        self.assertEqual(first.json()["bill"]["due_date"], "2025-02-28")

        stale = self.pay_bill(bill["id"], paid_on="2025-01-25", expected_due_date="2025-01-31")
        self.assertEqual(stale.status_code, 409)

        edited = self.client.patch(
            f"/api/bills/{bill['id']}/", {"due_date": "2025-02-28", "notes": "Keep anchor"},
            content_type="application/json",
        )
        self.assertEqual(edited.status_code, 200, edited.content)
        second = self.pay_bill(bill["id"], paid_on="2025-02-28", expected_due_date="2025-02-28")
        self.assertEqual(second.status_code, 200, second.content)
        self.assertEqual(second.json()["bill"]["due_date"], "2025-03-31")
        self.assertFalse(second.json()["bill"]["is_paid"])

        history = self.client.get("/api/payments/").json()["payments"]
        self.assertEqual([payment["due_date"] for payment in history], ["2025-02-28", "2025-01-31"])

    def test_quarterly_and_leap_year_renewals(self):
        quarterly = self.create_bill(frequency="quarterly", due_date="2025-08-31")
        paid_quarter = self.pay_bill(quarterly["id"])
        self.assertEqual(paid_quarter.json()["bill"]["due_date"], "2025-11-30")

        yearly = self.create_bill(frequency="yearly", due_date="2024-02-29")
        for due_date in ["2025-02-28", "2026-02-28", "2027-02-28", "2028-02-29"]:
            paid_year = self.pay_bill(yearly["id"])
            self.assertEqual(paid_year.json()["bill"]["due_date"], due_date)

    def test_one_time_payment_and_independent_history(self):
        bill = self.create_bill(
            name="Travel document", category="Other", frequency="once", amount="130.00"
        )
        response = self.pay_bill(bill["id"])
        self.assertTrue(response.json()["bill"]["is_paid"])
        self.assertEqual(response.json()["bill"]["due_date"], bill["due_date"])
        self.assertEqual(response.json()["bill"]["last_paid_on"], timezone.localdate().isoformat())
        self.assertEqual(self.pay_bill(bill["id"]).status_code, 409)

        url = f"/api/bills/{bill['id']}/"
        self.client.patch(url, {"name": "New label", "amount": "140.00"}, content_type="application/json")
        self.client.delete(url)

        history = self.client.get("/api/payments/").json()["payments"]
        self.assertEqual(len(history), 1)
        self.assertIsNone(history[0]["bill_id"])
        self.assertEqual(history[0]["name"], "Travel document")
        self.assertEqual(history[0]["amount"], "130.00")

    def test_invalid_data_returns_field_errors(self):
        response = self.client.post(
            "/api/bills/",
            {"name": [], "category": "Wrong", "amount": "-5.123", "frequency": "weekly", "due_date": "2025-2-30"},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.json()["fields"]), {"name", "category", "amount", "frequency", "due_date"})

        future = timezone.localdate() + timedelta(days=1)
        bill = self.create_bill()
        paid = self.pay_bill(bill["id"], paid_on=future.isoformat())
        self.assertEqual(paid.status_code, 400)
        self.assertIn("paid_on", paid.json()["fields"])

    def test_requires_json_and_local_origin_for_mutations(self):
        self.assertEqual(self.client.get("/api/health/").json(), {"status": "ok"})
        form_post = self.client.post("/api/bills/", {"name": "Unwanted"})
        self.assertEqual(form_post.status_code, 415)
        external = self.client.post(
            "/api/bills/", {}, content_type="application/json", HTTP_ORIGIN="https://elsewhere.test"
        )
        self.assertEqual(external.status_code, 403)
        malformed = self.client.post("/api/bills/", "[", content_type="application/json")
        self.assertEqual(malformed.status_code, 400)

    def test_demo_seed_is_idempotent_and_relative_to_today(self):
        command_output = StringIO()
        call_command("seed_demo", stdout=command_output)
        seeded = self.client.get("/api/bills/").json()["bills"]
        self.assertEqual(len(seeded), 8)
        self.assertEqual(len(self.client.get("/api/payments/").json()["payments"]), 4)
        today = timezone.localdate()
        self.assertEqual(date.fromisoformat(seeded[0]["due_date"]), today - timedelta(days=3))
        self.assertEqual(
            sum(today <= date.fromisoformat(bill["due_date"]) <= today + timedelta(days=7) for bill in seeded),
            4,
        )
        call_command("seed_demo", stdout=command_output)
        self.assertEqual(self.client.get("/api/bills/").json()["bills"], seeded)
