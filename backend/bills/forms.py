import re
from datetime import date, datetime
from decimal import Decimal

from django import forms
from django.core.exceptions import ValidationError
from django.utils import timezone

from .models import MONTHS_PER_CYCLE, Bill


class TextField(forms.CharField):
    def to_python(self, value):
        if value is not None and not isinstance(value, str):
            raise ValidationError("Enter text.")
        return super().to_python(value)


class IsoDateField(forms.DateField):
    def to_python(self, value):
        if isinstance(value, date) and not isinstance(value, datetime):
            return value
        if value is None or value == "":
            return None
        if isinstance(value, str) and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
            try:
                return date.fromisoformat(value)
            except ValueError:
                pass
        raise ValidationError("Enter a valid date in YYYY-MM-DD format.")


class BillForm(forms.ModelForm):
    name = TextField(max_length=80)
    due_date = IsoDateField()
    notes = TextField(max_length=1000, required=False)

    class Meta:
        model = Bill
        fields = ["name", "category", "amount", "frequency", "due_date", "notes"]

    def clean(self):
        cleaned = super().clean()
        if self.instance.is_paid and cleaned.get("frequency") in MONTHS_PER_CYCLE:
            self.instance.is_paid = False
        return cleaned

    def save(self, commit=True):
        if "due_date" in self.changed_data or not self.instance.due_day:
            self.instance.due_day = self.cleaned_data["due_date"].day
        return super().save(commit=commit)


class PayBillForm(forms.Form):
    paid_on = IsoDateField(required=False)
    expected_due_date = IsoDateField(required=False)

    def clean_paid_on(self):
        today = timezone.localdate()
        paid_on = self.cleaned_data["paid_on"] or today
        if paid_on > today:
            raise ValidationError("Choose today or an earlier payment date.")
        return paid_on
