from django.urls import path
from .drivers import DriverProfileView
from .views import MailStatusView
from .backup_codes import BackupCodeView, BackupResetView
from .recovery import RequestRecoveryHelp, RecoveryQueue, CloseRecoveryRequest, IssueRecoveryCode, UseRecoveryCode
from rest_framework.routers import DefaultRouter
from .views import RegisterView, LoginView, LogoutView, MeView, InvitationViewSet, ResetRequestView, ResetConfirmView

router = DefaultRouter()
router.register("invitations", InvitationViewSet, basename="invitation")
urlpatterns = [
    path("auth/driver-profile/", DriverProfileView.as_view()),
    path("auth/backup-code/", BackupCodeView.as_view()),
    path("auth/password-reset/backup/", BackupResetView.as_view()),
    path("auth/mail-status/", MailStatusView.as_view()),
    path("auth/recovery-help/<int:clinic_id>/", RequestRecoveryHelp.as_view()),
    path("auth/recovery-help/confirm/", UseRecoveryCode.as_view()),
    path("clinics/<int:clinic_id>/recovery-requests/", RecoveryQueue.as_view()),
    path("clinics/<int:clinic_id>/recovery-requests/<int:pk>/close/", CloseRecoveryRequest.as_view()),
    path("clinics/<int:clinic_id>/recovery-requests/<int:pk>/issue/", IssueRecoveryCode.as_view()),
    path("auth/password-reset/", ResetRequestView.as_view(), name="password-reset"),
    path("auth/password-reset/confirm/", ResetConfirmView.as_view(), name="password-reset-confirm"),
    path("auth/register/", RegisterView.as_view(), name="register"),
    path("auth/login/", LoginView.as_view(), name="login"),
    path("auth/logout/", LogoutView.as_view(), name="logout"),
    path("auth/me/", MeView.as_view(), name="me"),
] + router.urls
