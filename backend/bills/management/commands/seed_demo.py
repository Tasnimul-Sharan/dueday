from datetime import timedelta
from decimal import Decimal

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from bills.models import Bill, Category, Frequency, Payment


DEMO_BILLS = [
    ("Apartment rent", Category.HOUSING, "1250.00", Frequency.MONTHLY, 1,
     "Pay through the resident portal."),
    ("Electricity", Category.UTILITIES, "86.40", Frequency.MONTHLY, 3,
     "Check the utility statement for the exact amount."),
    ("Adobe Creative Cloud", Category.SUBSCRIPTIONS, "29.99", Frequency.MONTHLY, 5,
     "Monthly design software plan."),
    ("Car insurance", Category.INSURANCE, "145.00", Frequency.QUARTERLY, 7,
     "Quarterly policy payment."),
    ("Internet", Category.UTILITIES, "59.99", Frequency.MONTHLY, -3,
     "Home broadband."),
    ("Spotify Premium", Category.SUBSCRIPTIONS, "12.99", Frequency.MONTHLY, 12,
     "Individual plan."),
    ("Renter's insurance", Category.INSURANCE, "128.00", Frequency.YEARLY, 23,
     "Review the policy before it renews."),
    ("Passport renewal", Category.OTHER, "130.00", Frequency.ONCE, 56,
     "Set aside the application fee."),
]

DEMO_PAYMENTS = [
    ("Internet", 1),
    ("Apartment rent", -2),
    ("Electricity", 0),
    ("Adobe Creative Cloud", 0),
]


class Command(BaseCommand):
    help = "Add example bills and payments to an empty DueDay database."

    @transaction.atomic
    def handle(self, *args, **options):
        if Bill.objects.exists() or Payment.objects.exists():
            self.stdout.write("DueDay already contains data. Skipped demo seeding.")
            return

        today = timezone.localdate()
        bills = {}
        for name, category, amount, frequency, offset, notes in DEMO_BILLS:
            due_date = today + timedelta(days=offset)
            bills[name] = Bill.objects.create(
                name=name,
                category=category,
                amount=Decimal(amount),
                frequency=frequency,
                due_date=due_date,
                due_day=due_date.day,
                notes=notes,
            )

        for name, days_after_due in DEMO_PAYMENTS:
            bill = bills[name]
            due_date = bill.due_date_after_cycles(-1)
            paid_on = due_date + timedelta(days=days_after_due)
            Payment.objects.create(
                bill=bill,
                name=bill.name,
                category=bill.category,
                amount=bill.amount,
                due_date=due_date,
                paid_on=paid_on,
            )
            bill.last_paid_on = paid_on
            bill.save(update_fields=["last_paid_on"])

        self.stdout.write(self.style.SUCCESS(f"Added {len(bills)} demo bills and {len(DEMO_PAYMENTS)} payments."))
