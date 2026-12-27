# Pet Care Center

The working React frontend and Django API are included in this repository. See [Local setup on Windows](#local-setup-on-windows) to install and run both services.

## Hosted configuration

With email delivery enabled, registration and password recovery use six-digit codes. Codes expire after ten minutes, allow five attempts and can be reissued after one minute. On the free Render service, set `BREVO_API_KEY` and the verified sender `PETCARE_FROM_EMAIL` to deliver through Brevo's HTTPS API. [Render SMTP port availability](https://render.com/articles/can-i-send-email-over-smtp-from-render)

Users can also create a single-use backup code in **My account** by confirming their current password. **Forgot password?** accepts a previously saved code and a new password. When email delivery is unavailable, the recovery page shows the clinic's published contact details and offers a private request to its administrator. After independently verifying the account holder's identity an administrator can issue a short-lived code for an eligible account belonging to that clinic. Administrative accounts use their own saved code or the configured email channel. A successful reset invalidates previous API tokens and backup codes.

The [hosted frontend](https://pet-care-center-group11.vercel.app/login) is a Vite build on Vercel. Set `VITE_API_BASE_URL` in the Vercel production environment to the deployed Django origin followed by `/api`, then rebuild. The visit tracker opens its secure WebSocket on the same API host.

`render.yaml` defines a free Docker web service and a private Key Value instance in Frankfurt. Supply the Supabase PostgreSQL **session pooler** connection URL (port 5432) as the Render secret `DATABASE_URL`. Set `FRONTEND_ORIGIN` to the exact HTTPS frontend origin. Django uses TLS and stores application tables in the `petcare` schema.

On startup, the API migrates the database and initializes the clinic, six services and a driver. Owners register through the website. Clinic staff sign in as `admin@petcare.example` with the private initial password from Render's `CLINIC_ADMIN_PASSWORD`. Check `/health/ready/` on the API host for database, cache and channel readiness.

## Project Overview

Owners use [Pet owner sign in](https://pet-care-center-group11.vercel.app/login), employees and administrators use [Clinic sign in](https://pet-care-center-group11.vercel.app/clinic/login), and drivers use [Driver sign in](https://pet-care-center-group11.vercel.app/driver/login). The server determines the workspace from active clinic membership.

In **Team**, a clinic administrator invites an employee or driver by email and shares the one-time code privately. The recipient opens **Join with an invitation** and signs in or creates a personal account using the invited email. Drivers complete their profile and switch on **Accept new requests**. Owners can then choose a driver for a visit. That driver accepts or declines the trip. Employees still review requests with no selected driver and record payment at the clinic. See [driver API and test access](backend/README.md#driver-selection). Owners see the booked price in KZT and the payment status in their visit details.

Pet Care Center is a web-based veterinary clinic service that helps pet owners manage veterinary appointments and pet transportation.

The main idea is to provide a convenient way for pet owners to book veterinary services and request transportation of their pets to and from the clinic.

## Card payments

### Halyk ePay

An owner opens an unpaid visit or pharmacy order and selects **Try Halyk ePay (test)** in the sandbox or **Pay with Halyk ePay** for a live payment. Django calculates the amount in KZT. The owner enters card details on the Halyk payment page and returns to Pet Care Center. The API verifies the invoice, amount, currency and transaction details directly with Halyk before updating the receipt. A pending receipt has a **Check payment status** button. [Halyk payment page](https://epayment.kz/ru/docs-new/platezhnaya-stranica)

For a classroom demo, open an unpaid visit with a zero-priced service and select **Test Halyk with 100 ₸**. For a priced visit or pharmacy order, the sandbox uses the actual invoice amount. Use a card from the bank’s test list. The owner can reopen the receipt under **Pharmacy → Payments → Halyk ePay**, where each attempt shows its amount, date, mode and status. Sandbox attempts are recorded separately from the clinic’s accounts. Only a verified live charge settles the bill. [Halyk sandbox and test cards](https://epayment.kz/ru/docs-new/test-credentials)

Set the following in the Django backend environment (Render for the hosted app), then redeploy the backend.

| Setting | Value and purpose |
| --- | --- |
| `HALYK_MODE` | `test` for the bank sandbox or `live` for the clinic’s merchant terminal. |
| `HALYK_CLINIC_ID` | In live mode, set this to the ID of the clinic that owns the merchant contract. Its terminal can accept payments only for that clinic. |
| `HALYK_CLIENT_ID`, `HALYK_CLIENT_SECRET`, `HALYK_TERMINAL_ID` | In test mode, leave all three unset to use the bank’s published sandbox configuration, or supply a complete set of sandbox credentials. In live mode, set all three to the clinic’s bank-issued values. Keep the secret on the backend. |
| `FRONTEND_ORIGIN` | The public frontend origin for the return from Halyk, e.g. `https://pet-care-center-group11.vercel.app`. The public API must also be reachable over HTTPS for Halyk’s payment notification. |
| `HALYK_CAPTURE_AUTH` | Optional. Set to `true` only if the clinic wants the backend to capture the full amount of a live authorized transaction. By default a live authorization awaits capture. The sandbox attempts full capture automatically. |

To accept real money, the clinic’s authorized representative completes merchant onboarding with Halyk and obtains production credentials for its terminal. The clinic initiates a refund through Halyk. **Pharmacy → Payments → Check Halyk status** reconciles a verified full refund with the clinic ledger. Partial refunds require manual reconciliation. [Halyk merchant onboarding](https://halykbank.kz/business/payment/epay) · [Halyk integration guide](https://epayment.kz/ru/quick-start)

### Stripe Checkout and on-site collection

Clinics with a configured Stripe merchant account can also offer **Pay by card** on priced visits and pharmacy orders. The owner enters the card details on Stripe Checkout. The backend verifies the amount, currency and payment reference before updating the payment.

To enable checkout for a clinic with a Stripe merchant account, set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` in the Render backend environment. In the same Stripe environment, register `https://pet-care-group11-api.onrender.com/api/payments/webhook/stripe/` for `checkout.session.completed`, `refund.created`, `refund.updated` and `refund.failed`. Set `FRONTEND_ORIGIN` to the public site origin and redeploy the backend. Use test-mode credentials for a classroom demonstration. In **Services**, the clinic administrator sets the price before an owner books. Existing bookings retain their original price. On-site collection remains available when the merchant integration is unconfigured.

## Accounts and pharmacy

Employees and drivers can create an account from their respective sign-in pages and request clinic access. An administrator opens **Team** and activates the request. An invitation code also grants the role specified by the administrator. Owners can attach a pet portrait from the camera or gallery. Pharmacy orders, prescriptions, stock and payment history are available according to the signed-in account’s permissions.

## Problem

Pet owners may have difficulties taking their pets to a veterinary clinic, especially when the pet is sick, injured, large, or the owner does not have transportation.

## Solution

The website allows pet owners to:

- Register an account
- Create and manage pet profiles
- View available veterinary services
- Book veterinary appointments
- Request pet transportation
- Manage their bookings

Clinic staff can manage appointments and transportation requests through the system.

## MVP Features

- User registration and login
- Pet profile management
- Veterinary service catalogue
- Appointment booking
- Pet transportation requests
- Admin/clinic management

## Out of Scope

The following features are not included in the MVP:

- Online veterinary consultations
- Continuous background transportation tracking
- Advanced route planning
- Loyalty programs

These features may be considered for future development.

## Team

| Member | Role |
|---|---|
| Bekzat | Project Manager |
| Akhniet | Backend Developer |
| Akhmetali | Frontend Developer |
| Aslan | UX/UI Designer |
| Alikhan | QA / Tester |

## Project Management

The project follows an Agile-oriented approach.

The team uses:

- Product Backlog
- User Stories
- Sprint Planning
- Weekly Planning
- Progress Monitoring
- Testing
- Risk Management

## Main Workflow

1. Pet owner registers on the website.
2. Owner adds a pet profile.
3. Owner selects a veterinary service.
4. Owner books an appointment.
5. If transportation is required, the owner submits a transportation request.
6. The clinic manages the appointment and transportation.
7. The pet receives the required service.

## Project Goal

The goal is to create a simple and manageable MVP that improves the process of booking veterinary services and arranging transportation for pets.

## Local setup on Windows

Install Node.js 22.12+ and Python 3.12+. From this directory in PowerShell, run the following once. If your Python launcher is named `py`, use `py -3.13 -m venv .venv` for the first command.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
.\.venv\Scripts\python.exe backend/manage.py migrate --settings=settings.local
.\.venv\Scripts\python.exe backend/manage.py seed_prototype --settings=settings.local
npm ci
```

Start the app with `npm run dev:full`. The command reuses running Pet Care Center services, starts any missing service and opens the [sign-in page](http://127.0.0.1:5174/login) in your default browser once both services are ready. Ctrl+C stops the services started by that terminal. The single-process local configuration uses SQLite, an in-memory cache and an in-memory Channels layer. The standard backend configuration supports PostgreSQL and Redis. [Backend setup](backend/README.md)

### Local email and SMTP

For a classroom demonstration, start Mailpit before starting Django. With Docker, run `docker compose -f backend/compose.yaml up -d mailpit` and then `npm run dev:full`. On Windows without Docker, extract the official Mailpit executable to `.npm-cache/tools/mailpit/mailpit.exe` and run the same npm command. The launcher starts it on loopback. If the development server is already running, restart it to pick up the mail settings. [Mailpit installation](https://mailpit.axllent.org/docs/install/)

Register a demo account, then open the local inbox to read the verification code. Sign out, choose **Forgot password?**, request another code, and use the newest password-reset email to change the password. The inbox captures development emails on this computer. Local development without Mailpit writes the emails to the Django console. [Local inbox](http://127.0.0.1:8025)

On a host that supports outbound SMTP, set `PETCARE_EMAIL_MODE=smtp`, `PETCARE_SMTP_HOST`, `PETCARE_SMTP_PORT`, `PETCARE_SMTP_SECURITY` (`starttls` or `ssl`), `PETCARE_SMTP_USER`, `PETCARE_SMTP_PASSWORD` and `PETCARE_FROM_EMAIL` in the backend environment. For Gmail, use `smtp.gmail.com`, port `587`, `starttls`, and the sender's Gmail address and app password. For Mailtrap Email Sandbox, use the SMTP details from your sandbox inbox. [Google app passwords](https://support.google.com/mail/answer/185833) · [Mailtrap Email Sandbox](https://docs.mailtrap.io/email-sandbox)

## Demonstration

Select **Sign in** for Alex Morgan and Milo. To try a fresh owner, select **New here? Create an account**, add a pet and book a visit. Select a service, an available date and a time. On the next screen, use the checkbox beside **Request pickup & return** to include or skip transport.

In another browser session, select **Open clinic workspace**, open **Transport**, review the request and choose an active driver. Enter capacity and estimated times. Approve the request, then mark pickup, arrival and return. The owner can leave the appointment detail page open to see changes.

| Local demo account | Email | Password |
| --- | --- | --- |
| Pet owner | `alex@example.test` | `DemoOnly-2026!` |
| Clinic administrator | `admin@petcare.example` | `DemoOnly-2026!` |
| QA tester (local clinic administrator) | `qa.tester@petcare.example` | `DemoOnly-2026!` |
| Clinic staff | `staff@petcare.example` | `DemoOnly-2026!` |
| Assigned driver | `driver@petcare.example` | `DemoOnly-2026!` |

The seed command creates fictional records and schedules the example visits on the next weekday. Run it only against a local demo database. Sample sign-in shortcuts are available in development with `VITE_DEMO_LOGIN=1`.

## Integration details

- Django authenticates requests with its token endpoint and checks record ownership and clinic membership. The browser keeps the token in session storage for that tab.
- The clinic slots endpoint supplies available times in the clinic timezone. Booking creation sends the appointment and optional transport together. The API returns HTTP 409 if a selected slot has been taken.
- The supplied API reserves successful appointments as `booked`, displayed as **Confirmed**. Transport begins as `requested`. Rejecting transport keeps the visit booked. Confirmed transport requires clinic coordination before a booking can be changed.
- The transport detail screen refreshes from REST on authenticated WebSocket events. Open portals also refresh on focus and periodically. Authorized staff can approve or reject requests. The clinic administrator can advance the journey in the web interface.
- The frontend forwards `/api/` and `/ws/` through Vite locally. For a deployment, build with `npm run build`, serve `dist/` with an SPA history fallback and forward those prefixes to Django. A separate API origin can be configured with `VITE_API_BASE_URL`. Set the allowed browser origins on the backend. [OpenAPI contract](backend/docs/openapi.yaml)

