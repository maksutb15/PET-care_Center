"""Halyk ePay hosted card entry and server-to-server payment verification."""
import json
import os
import re
import secrets
from uuid import UUID
from decimal import Decimal, InvalidOperation
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

from django.conf import settings

from .providers import ProviderUnavailable


HOSTS = {
    'test': ('test-epay-oauth.epayment.kz', 'test-epay.epayment.kz', 'test-epay-api.epayment.kz'),
    'live': ('epay-oauth.homebank.kz', 'epay.homebank.kz', 'epay-api.homebank.kz'),
}
# Halyk publishes these shared, sandbox-only retail values at
# https://epayment.kz/ru/docs-new/test-credentials. They never qualify for live mode.
PUBLIC_SANDBOX = ('test', 'yF587AV9Ms94qN2QShFzVR3vFnWkhjbAK3sG', '67e34d63-102f-4bd1-898e-370781d0074d')
CREDENTIAL_NAMES = ('HALYK_CLIENT_ID', 'HALYK_CLIENT_SECRET', 'HALYK_TERMINAL_ID')


def mode():
    environment = os.environ.get('HALYK_MODE', getattr(settings, 'HALYK_DEFAULT_MODE', '')).strip()
    credentials = _credentials(environment)
    if environment in HOSTS and all(credentials):
        if environment == 'live' and any(
            supplied.casefold() == fixture.casefold() for supplied, fixture in zip(credentials, PUBLIC_SANDBOX)
        ):
            return None
        return environment
    return None


def _credentials(environment):
    values = tuple(os.environ.get(name, '').strip() for name in CREDENTIAL_NAMES)
    if environment == 'test' and not any(values):
        return PUBLIC_SANDBOX
    return values


def clinic_mode(clinic_id):
    environment = mode()
    if environment == 'live' and os.environ.get('HALYK_CLINIC_ID', '').strip() != str(clinic_id):
        return None
    return environment


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        # Neither OAuth credentials nor bearer tokens may follow an upstream redirect.
        return None


def _bank_json(request, *, allow_empty=False):
    try:
        with build_opener(_NoRedirect).open(request, timeout=10) as response:
            body = response.read(128 * 1024)
            if allow_empty and not body.strip():
                return {}
            result = json.loads(body, parse_float=Decimal)
    except (HTTPError, URLError, OSError, ValueError) as error:
        raise ProviderUnavailable('Halyk ePay is temporarily unavailable.') from error
    if not isinstance(result, dict):
        raise ProviderUnavailable('Unexpected response from Halyk ePay.')
    return result


def _token(host, credentials, **fields):
    # The bank specifies multipart/form-data for the OAuth endpoint.
    client, secret, terminal = credentials
    fields.update(grant_type='client_credentials', scope='payment', terminal=terminal,
                  client_id=client, client_secret=secret)
    boundary = secrets.token_hex(24)
    parts = [f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'
             for key, value in fields.items()]
    body = (''.join(parts) + f'--{boundary}--\r\n').encode()
    data = _bank_json(Request(f'https://{host}/oauth2/token', data=body, headers={
        'Content-Type': f'multipart/form-data; boundary={boundary}', 'Accept': 'application/json',
    }))
    if not isinstance(data.get('access_token'), str) or not data['access_token'] or str(data.get('token_type', '')).lower() != 'bearer':
        raise ProviderUnavailable('Halyk ePay did not authorize this operation.')
    return {key: data[key] for key in ('access_token', 'token_type', 'expires_in', 'scope', 'refresh_token') if key in data}


def _configuration(invoice):
    environment = mode()
    if not environment or not re.fullmatch(r'[0-9]{6,15}', str(invoice)):
        raise ProviderUnavailable('Halyk ePay is not configured for this invoice.')
    return environment, HOSTS[environment], _credentials(environment)


def checkout(*, invoice, amount, reference, email, return_url, callback_url, language='rus'):
    environment, (oauth, page, _), credentials = _configuration(invoice)
    auth = _token(oauth, credentials, invoiceID=str(invoice), amount=format(amount, '.2f'), currency='KZT',
                  secret_hash=secrets.token_hex(24), postLink=callback_url, failurePostLink=callback_url)
    payment = {
        'invoiceId': str(invoice), 'accountId': str(reference),
        'amount': float(amount), 'currency': 'KZT', 'terminal': credentials[2], 'auth': auth,
        'description': 'Pet Care Center', 'language': language if language in ('rus', 'kaz', 'eng') else 'rus',
        'email': 'owner@example.com' if environment == 'test' else email,
        'postLink': callback_url, 'failurePostLink': callback_url,
        'backLink': return_url, 'failureBackLink': return_url, 'autoBackLink': True,
        'recurrent': False, 'cardSave': False,
    }
    return {'script_url': f'https://{page}/payform/payment-api.js', 'payment': payment}


def status(*, invoice, amount, reference):
    environment, (oauth, _, api), credentials = _configuration(invoice)
    auth = _token(oauth, credentials)
    url = f'https://{api}/check-status/payment/transaction/{invoice}'
    headers = {'Authorization': 'Bearer ' + auth['access_token']}
    lookup = Request(url, headers=headers)
    result = _bank_json(lookup)
    terminal = credentials[2]
    outcome = _classify(result, invoice, amount, reference, terminal)
    if outcome != 'authorized':
        return outcome
    if environment != 'test' and os.environ.get('HALYK_CAPTURE_AUTH', '').lower() != 'true':
        return 'pending'
    # Full capture is tied to a single bank authorization. There is no partial
    # amount and a CHARGE cannot be captured again. Always read the bank state
    # after POST, including an ambiguous timeout or an already-captured response.
    transaction = str(UUID(result['transaction']['id']))
    capture = Request(f'https://{api}/operation/{transaction}/charge', method='POST', data=b'', headers=headers)
    try:
        _bank_json(capture, allow_empty=True)
    except ProviderUnavailable:
        pass
    outcome = _classify(_bank_json(lookup), invoice, amount, reference, terminal)
    return 'pending' if outcome == 'authorized' else outcome


def _classify(result, invoice, amount, reference, terminal):
    code = str(result.get('resultCode'))
    if code in ('102', '107'):
        # A freshly issued form has no transaction until its first submission.
        return 'pending'
    tx = result.get('transaction')
    if code == '101' and not tx:
        # Halyk can return a generic reject with no transaction. A new invoice
        # must not become payable on the strength of this response alone.
        return 'pending'
    if code not in ('100', '101') or (code == '100' and str(result.get('resultMessage', '')).strip().lower() != 'success'):
        raise ProviderUnavailable('Halyk ePay could not confirm the status.')
    if not isinstance(tx, dict) or (
        str(tx.get('invoiceID')) != str(invoice) or str(tx.get('accountID')) != str(reference)
        or tx.get('currency') != 'KZT' or str(tx.get('terminalID', '')).lower() != terminal.lower()
    ):
        raise ProviderUnavailable('The bank transaction does not match this invoice.')
    state = tx.get('statusName')
    if state in ('CANCEL', 'CANCEL_OLD', 'FAILED', 'REJECT'):
        try:
            UUID(tx['id'])
            original = Decimal(str(tx.get('orgAmount', tx.get('amount'))))
        except (InvalidOperation, ValueError, TypeError, KeyError, AttributeError):
            return 'pending'
        if not original.is_finite() or original != amount:
            return 'pending'
        return 'failed'
    if code == '101':
        return 'pending'
    if state not in ('CHARGE', 'REFUND', 'AUTH'):
        return 'pending'
    try:
        UUID(tx['id'])
        charged = Decimal(str(tx.get('amount')))
        if state == 'REFUND':
            original = Decimal(str(tx.get('orgAmount')))
            returned = Decimal(str(tx.get('payoutAmount')))
            if charged.is_finite() and original == amount and returned < original:
                # A partial refund requires a separate ledger reconciliation.
                return 'pending'
            correct_amount = charged == 0 and original == amount and returned == amount
        elif state == 'AUTH':
            original = Decimal(str(tx.get('orgAmount')))
            correct_amount = original == amount and charged in (Decimal(0), amount)
        else:
            correct_amount = charged.is_finite() and charged == amount
    except (InvalidOperation, ValueError, TypeError, KeyError, AttributeError):
        correct_amount = False
    if (not correct_amount or str(tx.get('reasonCode')) not in ('0', '00')
            or str(tx.get('reason', '')).strip().lower() not in ('success', 'successfully')
            or not tx.get('id')):
        raise ProviderUnavailable('The bank did not confirm the expected charge.')
    return {'REFUND': 'refunded', 'CHARGE': 'paid', 'AUTH': 'authorized'}[state]
