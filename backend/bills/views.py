import json
from decimal import Decimal
from urllib.parse import urlsplit

from django.core.exceptions import RequestDataTooBig
from django.db import transaction
from django.http import HttpResponse, JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_exempt

from .forms import BillForm, PayBillForm
from .models import Bill, Frequency, Payment


def bill_data(bill):
    return {
        "id": bill.id,
        "name": bill.name,
        "category": bill.category,
        "amount": format(bill.amount, ".2f"),
        "frequency": bill.frequency,
        "due_date": bill.due_date.isoformat(),
        "notes": bill.notes,
        "is_paid": bill.is_paid,
        "last_paid_on": bill.last_paid_on.isoformat() if bill.last_paid_on else None,
        "created_at": bill.created_at.isoformat(),
    }


def payment_data(payment):
    return {
        "id": payment.id,
        "bill_id": payment.bill_id,
        "name": payment.name,
        "category": payment.category,
        "amount": format(payment.amount, ".2f"),
        "due_date": payment.due_date.isoformat(),
        "paid_on": payment.paid_on.isoformat(),
    }


def error(message, status, fields=None):
    body = {"error": message}
    if fields:
        body["fields"] = fields
    return JsonResponse(body, status=status)


def method_not_allowed(*methods):
    response = error("This method is unavailable here.", 405)
    response["Allow"] = ", ".join(methods)
    return response


def local_origin(request):
    origin = request.headers.get("Origin")
    if origin is None:
        return True
    try:
        parsed = urlsplit(origin)
        return parsed.scheme in {"http", "https"} and parsed.hostname in {
            "localhost", "127.0.0.1", "::1",
        }
    except ValueError:
        return False


def reject_json_constant(value):
    raise ValueError(f"Invalid JSON constant {value}")


def read_json(request, allowed_fields):
    if request.content_type != "application/json":
        return None, error("Use application/json for the request body.", 415)
    try:
        payload = json.loads(
            request.body, parse_float=Decimal, parse_constant=reject_json_constant
        )
    except RequestDataTooBig:
        return None, error("The request body is too large.", 413)
    except (ValueError, RecursionError):
        return None, error("Send a valid JSON object.", 400)
    if not isinstance(payload, dict):
        return None, error("Send a valid JSON object.", 400)

    unrecognized = payload.keys() - allowed_fields
    if unrecognized:
        fields = {name: "Unknown field." for name in sorted(unrecognized)}
        return None, error("Check the supplied fields.", 400, fields)
    return payload, None


def invalid_form(form):
    fields = {name: messages[0] for name, messages in form.errors.items()}
    return error("Check the supplied fields.", 400, fields)


@never_cache
def health(request):
    if request.method not in {"GET", "HEAD"}:
        return method_not_allowed("GET", "HEAD")
    return JsonResponse({"status": "ok"})


@csrf_exempt
@never_cache
def bills(request):
    if request.method in {"GET", "HEAD"}:
        return JsonResponse({"bills": [bill_data(bill) for bill in Bill.objects.all()]})
    if request.method != "POST":
        return method_not_allowed("GET", "HEAD", "POST")
    if not local_origin(request):
        return error("Open DueDay from a local origin to change bills.", 403)

    payload, failure = read_json(request, BillForm.base_fields)
    if failure is not None:
        return failure
    form = BillForm(payload)
    if not form.is_valid():
        return invalid_form(form)
    return JsonResponse({"bill": bill_data(form.save())}, status=201)


@csrf_exempt
@never_cache
def bill_detail(request, bill_id):
    if request.method not in {"PATCH", "DELETE"}:
        return method_not_allowed("PATCH", "DELETE")
    if not local_origin(request):
        return error("Open DueDay from a local origin to change bills.", 403)

    if request.method == "PATCH":
        payload, failure = read_json(request, BillForm.base_fields)
        if failure is not None:
            return failure

    with transaction.atomic():
        bill = Bill.objects.filter(pk=bill_id).first()
        if bill is None:
            return error("This bill could not be found.", 404)
        if request.method == "DELETE":
            bill.delete()
            return HttpResponse(status=204)

        values = {name: getattr(bill, name) for name in BillForm.base_fields}
        form = BillForm(values | payload, instance=bill)
        if not form.is_valid():
            return invalid_form(form)
        return JsonResponse({"bill": bill_data(form.save())})


@csrf_exempt
@never_cache
def pay_bill(request, bill_id):
    if request.method != "POST":
        return method_not_allowed("POST")
    if not local_origin(request):
        return error("Open DueDay from a local origin to record payments.", 403)

    payload, failure = read_json(request, PayBillForm.base_fields)
    if failure is not None:
        return failure
    form = PayBillForm(payload)
    if not form.is_valid():
        return invalid_form(form)

    with transaction.atomic():
        bill = Bill.objects.filter(pk=bill_id).first()
        if bill is None:
            return error("This bill could not be found.", 404)
        expected = form.cleaned_data["expected_due_date"]
        if bill.is_paid or (expected is not None and expected != bill.due_date):
            return error("This bill has changed. Refresh before recording a payment.", 409)

        paid_on = form.cleaned_data["paid_on"]
        next_due_date = bill.due_date
        if bill.frequency != Frequency.ONCE:
            try:
                next_due_date = bill.due_date_after_cycles()
            except (OverflowError, ValueError):
                return error("The next due date is outside the supported range.", 400)

        Payment.objects.create(
            bill=bill, name=bill.name, category=bill.category, amount=bill.amount,
            due_date=bill.due_date, paid_on=paid_on,
        )
        bill.due_date = next_due_date
        bill.is_paid = bill.frequency == Frequency.ONCE
        bill.last_paid_on = paid_on
        bill.save(update_fields=["due_date", "is_paid", "last_paid_on"])
        return JsonResponse({"bill": bill_data(bill)})


@never_cache
def payments(request):
    if request.method not in {"GET", "HEAD"}:
        return method_not_allowed("GET", "HEAD")
    return JsonResponse({"payments": [payment_data(payment) for payment in Payment.objects.all()]})
