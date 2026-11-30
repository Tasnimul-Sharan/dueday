from django.urls import path

from bills import views


urlpatterns = [
    path("api/health/", views.health, name="health"),
    path("api/bills/", views.bills, name="bills"),
    path("api/bills/<int:bill_id>/", views.bill_detail, name="bill-detail"),
    path("api/bills/<int:bill_id>/paid/", views.pay_bill, name="pay-bill"),
    path("api/payments/", views.payments, name="payments"),
]
