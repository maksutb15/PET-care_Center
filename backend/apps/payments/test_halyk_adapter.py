import os
from decimal import Decimal
from unittest.mock import patch

from django.test import SimpleTestCase, override_settings

from . import halyk
from .providers import ProviderUnavailable


@patch.dict(os.environ, {'HALYK_MODE': 'test', 'HALYK_CLIENT_ID': 'merchant',
                         'HALYK_CLIENT_SECRET': 'fixture-secret', 'HALYK_TERMINAL_ID': 'terminal-1'})
class HalykAdapterTests(SimpleTestCase):
    target = {'invoice': '820194', 'amount': Decimal('123.45'), 'reference': 'payment-abc'}
    token = {'access_token': 'checkout-fixture', 'token_type': 'Bearer'}
    transaction = {'invoiceID': '820194', 'terminalID': 'terminal-1', 'id': 'bc0be2c3-b130-4672-9425-967b053a7e90',
                   'amount': '123.45', 'currency': 'KZT', 'accountID': 'payment-abc',
                   'statusName': 'CHARGE', 'reasonCode': '00', 'reason': 'Successfully'}

    def test_checkout_bound_token_and_sandbox_identity(self):
        args = {**self.target, 'email': 'private@example.test', 'return_url': 'https://app.example/paid',
                'callback_url': 'https://api.example/notify'}
        with patch.object(halyk, '_bank_json', return_value=self.token) as bank:
            result = halyk.checkout(**args)
        request = bank.call_args.args[0]
        self.assertEqual(request.full_url, 'https://test-epay-oauth.epayment.kz/oauth2/token')
        for field, value in [('amount', '123.45'), ('invoiceID', '820194'), ('scope', 'payment')]:
            self.assertIn(f'name="{field}"\r\n\r\n{value}\r\n'.encode(), request.data)
        self.assertNotIn('fixture-secret', str(result))
        self.assertNotIn(args['email'], str(result))
        self.assertEqual(result['payment']['auth'], self.token)
        self.assertEqual(result['payment']['postLink'], args['callback_url'])

    def test_only_configured_live_mode_uses_live_bank(self):
        with patch.dict(os.environ, HALYK_MODE='production'):
            self.assertIsNone(halyk.mode())
        with patch.dict(os.environ, HALYK_MODE='live', HALYK_CLIENT_SECRET=''):
            self.assertIsNone(halyk.mode())
        with patch.dict(os.environ, HALYK_MODE='live'), patch.object(halyk, '_bank_json', return_value=self.token) as bank:
            result = halyk.checkout(**self.target, email='p@example.test', return_url='https://app.example',
                                    callback_url='https://api.example/notify')
        self.assertEqual(bank.call_args.args[0].full_url, 'https://epay-oauth.homebank.kz/oauth2/token')
        self.assertEqual(result['script_url'], 'https://epay.homebank.kz/payform/payment-api.js')
        self.assertEqual(result['payment']['email'], 'p@example.test')

    @override_settings(HALYK_DEFAULT_MODE='test')
    def test_shared_credentials_are_sandbox_only(self):
        with patch.dict(os.environ, clear=True):
            self.assertEqual(halyk.mode(), 'test')
            with patch.object(halyk, '_bank_json', return_value=self.token):
                result = halyk.checkout(**self.target, email='p@example.test', return_url='https://app.example',
                                        callback_url='https://api.example/notify')
            self.assertEqual(result['payment']['terminal'], halyk.PUBLIC_SANDBOX[2])
            self.assertNotIn(halyk.PUBLIC_SANDBOX[1], str(result))
            os.environ['HALYK_MODE'] = 'live'
            self.assertIsNone(halyk.mode())
            os.environ.update(zip(halyk.CREDENTIAL_NAMES, halyk.PUBLIC_SANDBOX))
            self.assertIsNone(halyk.mode())

    def status(self, response):
        with patch.object(halyk, '_bank_json', side_effect=[self.token, response]) as bank:
            result = halyk.status(**self.target)
        lookup = bank.call_args.args[0]
        self.assertTrue(lookup.full_url.endswith('/check-status/payment/transaction/820194'))
        self.assertEqual(lookup.get_header('Authorization'), 'Bearer checkout-fixture')
        return result

    def test_only_matching_settled_charge_succeeds(self):
        result = {'resultCode': '100', 'resultMessage': 'SUCCESS', 'transaction': self.transaction}
        self.assertEqual(self.status(result), 'paid')
        for field, wrong in [('amount', '1.23'), ('accountID', 'another'), ('invoiceID', '120194'),
                             ('terminalID', 'other'), ('currency', 'USD'), ('reasonCode', '99')]:
            with self.subTest(field=field), self.assertRaises(ProviderUnavailable):
                self.status({**result, 'transaction': {**self.transaction, field: wrong}})
        for state, outcome in [('NEW', 'pending'), ('FAILED', 'failed')]:
            self.assertEqual(self.status({**result, 'transaction': {**self.transaction, 'statusName': state}}), outcome)

    def test_verified_authorization_capture_and_readback(self):
        authorized = {'resultCode': 100, 'resultMessage': 'SUCCESS', 'transaction': {
            **self.transaction, 'orgAmount': '123.45', 'statusName': 'AUTH'}}
        paid = {**authorized, 'transaction': self.transaction}
        for bank_reply in ({}, ProviderUnavailable()):
            with patch.object(halyk, '_bank_json', side_effect=[self.token, authorized, bank_reply, paid]) as bank:
                self.assertEqual(halyk.status(**self.target), 'paid')
                capture = bank.call_args_list[2].args[0]
                self.assertEqual(capture.get_method(), 'POST')
                self.assertEqual(capture.full_url, 'https://test-epay-api.epayment.kz/operation/' + self.transaction['id'] + '/charge')
        with patch.dict(os.environ, HALYK_MODE='live', HALYK_CAPTURE_AUTH='false'):
            self.assertEqual(self.status(authorized), 'pending')

    def test_not_found_and_bank_outage(self):
        self.assertEqual(self.status({'resultCode': 102}), 'pending')
        with self.assertRaises(ProviderUnavailable):
            self.status({'resultCode': 103})

    def test_generic_rejection_cannot_release_an_unverified_invoice(self):
        rejection = {'resultCode': 101, 'resultMessage': 'reject'}
        self.assertEqual(self.status({**rejection, 'transaction': None}), 'pending')
        self.assertEqual(self.status({**rejection, 'transaction': self.transaction}), 'pending')
        tx = {**self.transaction, 'statusName': 'REJECT'}
        self.assertEqual(self.status({**rejection, 'transaction': tx}), 'failed')
        for change in ({'id': ''}, {'orgAmount': '0.01'}):
            self.assertEqual(self.status({**rejection, 'transaction': {**tx, **change}}), 'pending')
        with self.assertRaises(ProviderUnavailable):
            self.status({**rejection, 'transaction': {**tx, 'accountID': 'another'}})

    def test_partial_and_full_external_refunds(self):
        tx = {**self.transaction, 'orgAmount': '123.45', 'statusName': 'REFUND'}
        result = {'resultCode': 100, 'resultMessage': 'SUCCESS'}
        self.assertEqual(self.status({**result, 'transaction': {**tx, 'amount': '100.00', 'payoutAmount': '23.45'}}), 'pending')
        self.assertEqual(self.status({**result, 'transaction': {**tx, 'amount': '0.00', 'payoutAmount': '123.45'}}), 'refunded')
        with self.assertRaises(ProviderUnavailable):
            self.status({**result, 'transaction': {**tx, 'amount': '0.00', 'payoutAmount': '234.56'}})
