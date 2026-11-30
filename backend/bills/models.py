from calendar import monthrange
from decimal import Decimal

from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models


class Category(models.TextChoices):
    HOUSING = "Housing", "Housing"
    UTILITIES = "Utilities", "Utilities"
    SUBSCRIPTIONS = "Subscriptions", "Subscriptions"
    INSURANCE = "Insurance", "Insurance"
    OTHER = "Other", "Other"


class Frequency(models.TextChoices):
    MONTHLY = "monthly", "Monthly"
    QUARTERLY = "quarterly", "Quarterly"
    YEARLY = "yearly", "Yearly"
    ONCE = "once", "One-time"


MONTHS_PER_CYCLE = {
    Frequency.MONTHLY: 1,
    Frequency.QUARTERLY: 3,
    Frequency.YEARLY: 12,
}


class Bill(models.Model):
    name = models.CharField(max_length=80)
    category = models.CharField(max_length=20, choices=Category)
    amount = models.DecimalField(
        max_digits=9, decimal_places=2, validators=[MinValueValidator(Decimal("0.01"))]
    )
    frequency = models.CharField(max_length=12, choices=Frequency)
    due_date = models.DateField()
    due_day = models.PositiveSmallIntegerField(
        validators=[MinValueValidator(1), MaxValueValidator(31)]
    )
    notes = models.CharField(max_length=1000, blank=True, default="")
    is_paid = models.BooleanField(default=False)
    last_paid_on = models.DateField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["is_paid", "due_date", "id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(amount__gt=0), name="bill_has_positive_amount"),
            models.CheckConstraint(
                condition=models.Q(due_day__gte=1, due_day__lte=31), name="bill_has_valid_due_day"
            ),
            models.CheckConstraint(
                condition=models.Q(is_paid=False) | models.Q(frequency=Frequency.ONCE),
                name="only_one_time_bills_stay_paid",
            ),
        ]

    def due_date_after_cycles(self, cycles=1):
        months = MONTHS_PER_CYCLE[self.frequency] * cycles
        year, month_index = divmod(self.due_date.month - 1 + months, 12)
        year += self.due_date.year
        month = month_index + 1
        day = min(self.due_day, monthrange(year, month)[1])
        return self.due_date.replace(year=year, month=month, day=day)


class Payment(models.Model):
    bill = models.ForeignKey(Bill, null=True, on_delete=models.SET_NULL, related_name="payments")
    name = models.CharField(max_length=80)
    category = models.CharField(max_length=20, choices=Category)
    amount = models.DecimalField(max_digits=9, decimal_places=2)
    due_date = models.DateField()
    paid_on = models.DateField(db_index=True)

    class Meta:
        ordering = ["-paid_on", "-id"]
