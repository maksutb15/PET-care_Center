from django.core.cache import cache
from django.test import override_settings
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from .models import CustomUser


@override_settings(PETCARE_LOCAL_MAIL=False, BREVO_API_KEY='', PETCARE_FROM_EMAIL='')
class BackupCodeTests(APITestCase):
    issue_url = '/api/auth/backup-code/'
    reset_url = '/api/auth/password-reset/backup/'
    old = 'First-Up-1843!Pwd'
    new = 'Change-Cedar!12345'

    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        self.user = CustomUser.objects.create_user('owner@clinic.test', 'Pet', password=self.old)
        self.token = Token.objects.create(user=self.user)

    def issue(self):
        self.client.credentials(HTTP_AUTHORIZATION='Token ' + self.token.key)
        response = self.client.post(self.issue_url, {'current_password': self.old})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response['Cache-Control'], 'no-store')
        self.client.credentials()
        return response.data['backup_code']

    def reset(self, code, email=None, password=None):
        return self.client.post(self.reset_url, {
            'email': email or self.user.email,
            'backup_code': code,
            'password': password or self.new,
        })

    def test_only_owner_with_current_password_can_issue_or_replace(self):
        self.assertIn(self.client.post(self.issue_url, {'current_password': self.old}).status_code, (401, 403))
        first = self.issue()
        self.client.credentials(HTTP_AUTHORIZATION='Token ' + self.token.key)
        self.assertEqual(self.client.post(self.issue_url, {'current_password': 'wrong'}).status_code, 400)
        self.assertNotIn('backup_code_digest', self.client.get('/api/auth/me/').data)
        second = self.issue()
        self.user.refresh_from_db()
        self.assertRegex(second, r'^(?:[0-9A-F]{4}-){7}[0-9A-F]{4}$')
        self.assertNotEqual(self.user.backup_code_digest, second.replace('-', ''))
        self.assertEqual(self.reset(first).status_code, 400)
        self.assertEqual(self.reset(second.lower()).status_code, 204)

    def test_reset_consumes_once_revokes_sessions_and_preserves_code_on_weak_password(self):
        code = self.issue()
        self.assertEqual(self.reset(code, password='12345678').status_code, 400)
        self.assertEqual(self.reset(code).status_code, 204)
        self.assertEqual(self.reset(code).status_code, 400)
        self.user.refresh_from_db()
        self.assertEqual(self.user.backup_code_digest, '')
        self.assertTrue(self.user.check_password(self.new))
        self.assertFalse(Token.objects.filter(pk=self.token.pk).exists())

    def test_no_account_disclosure_and_invalid_after_other_password_change(self):
        code = self.issue()
        self.user.refresh_from_db()
        self.user.set_password('Other-Change8!345')
        self.user.save(update_fields=['password'])
        stale = self.reset(code)
        unknown = self.reset(code, email='missing@clinic.test')
        self.assertEqual((stale.status_code, stale.data), (unknown.status_code, unknown.data))
        self.assertEqual(stale.status_code, 400)

    @override_settings(AUTH_LOGIN_RATE='2/min')
    def test_attempts_are_rate_limited(self):
        for _ in range(2):
            self.assertEqual(self.reset('invalid').status_code, 400)
        self.assertEqual(self.reset('invalid').status_code, 429)
