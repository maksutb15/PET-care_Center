from django.urls import path
from .views import MailStatusView
from rest_framework.routers import DefaultRouter
from .views import RegisterView, LoginView, LogoutView, MeView, InvitationViewSet, ResetRequestView, ResetConfirmView

router = DefaultRouter()
router.register("invitations", InvitationViewSet, basename="invitation")
urlpatterns = [
    path("auth/mail-status/", MailStatusView.as_view()),
    path("auth/password-reset/", ResetRequestView.as_view(), name="password-reset"),
    path("auth/password-reset/confirm/", ResetConfirmView.as_view(), name="password-reset-confirm"),
    path("auth/register/", RegisterView.as_view(), name="register"),
    path("auth/login/", LoginView.as_view(), name="login"),
    path("auth/logout/", LogoutView.as_view(), name="logout"),
    path("auth/me/", MeView.as_view(), name="me"),
] + router.urls
