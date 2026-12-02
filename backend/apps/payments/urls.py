from django.urls import path
from rest_framework.routers import DefaultRouter
from .views import PaymentViewSet, WebhookView
from .card import CardCheckout, CardNotification, CardOnSite

router = DefaultRouter()
router.register('payments', PaymentViewSet, basename='payment')
urlpatterns = [
    path('payments/card-on-site/', CardOnSite.as_view()),
    path('payments/card-checkout/', CardCheckout.as_view()),
    path('payments/webhook/stripe/', CardNotification.as_view()),
    path('payments/webhook/<str:provider>/', WebhookView.as_view(), name='payment-webhook'),
] + router.urls
