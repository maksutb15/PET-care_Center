# Pet Care Center

The working React frontend and Django API are included in this repository. See [Local setup on Windows](#local-setup-on-windows) to install and run both services.

## Hosted configuration

The [hosted frontend](https://pet-care-center-group11.vercel.app/login) is a Vite build on Vercel. Set `VITE_API_BASE_URL` in the Vercel production environment to the deployed Django origin followed by `/api`, then rebuild. The visit tracker opens its secure WebSocket on the same API host.

`render.yaml` defines a free Docker web service and a private Key Value instance in Frankfurt. Supply the Supabase PostgreSQL **session pooler** connection URL (port 5432) as the Render secret `DATABASE_URL`. Set `FRONTEND_ORIGIN` to the exact HTTPS frontend origin. Django uses TLS and stores application tables in the `petcare` schema.

On startup, the API migrates the database and initializes the clinic, six services and a driver. Owners register through the website. Clinic staff sign in as `admin@petcare.example` with the private initial password from Render's `CLINIC_ADMIN_PASSWORD`. Check `/health/ready/` on the API host for database, cache and channel readiness.

## Project Overview

Owners use [Pet owner sign in](https://pet-care-center-group11.vercel.app/login), employees and administrators use [Clinic sign in](https://pet-care-center-group11.vercel.app/clinic/login), and drivers use [Driver sign in](https://pet-care-center-group11.vercel.app/driver/login). The server determines the workspace from active clinic membership.

In **Team**, a clinic administrator invites an employee or driver by email and shares the one-time code privately. The recipient opens **Join with an invitation** and signs in or creates a personal account using the invited email. Drivers see assigned pickups and returns. Employees assign drivers and record payment at the clinic. Owners see the booked price in KZT and the payment status in their visit details.

Pet Care Center is a web-based veterinary clinic service that helps pet owners manage veterinary appointments and pet transportation.

The main idea is to provide a convenient way for pet owners to book veterinary services and request transportation of their pets to and from the clinic.

## Card payments

Owners open a priced appointment or a pharmacy order and choose **Pay by card**. The Django API calculates the amount in KZT and opens Stripe Checkout. The card number and CVC are entered on the hosted checkout page. Returning to the app leaves the payment pending until the API verifies the amount, currency and payment reference with Stripe.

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

## Demonstration

Select **Sign in** for Alex Morgan and Milo. To try a fresh owner, select **New here? Create an account**, add a pet and book a visit. Select a service, an available date and a time. On the next screen, use the checkbox beside **Request pickup & return** to include or skip transport.

In another browser session, select **Open clinic workspace**, open **Transport**, review the request and choose an active driver. Enter capacity and estimated times. Approve the request, then mark pickup, arrival and return. The owner can leave the appointment detail page open to see changes.

| Local demo account | Email | Password |
| --- | --- | --- |
| Pet owner | `alex@example.test` | `DemoOnly-2026!` |
| Clinic administrator | `admin@petcare.example` | `DemoOnly-2026!` |
| Clinic staff | `staff@petcare.example` | `DemoOnly-2026!` |

The seed command creates fictional records and schedules the example visits on the next weekday. Run it only against a local demo database. Sample sign-in shortcuts are available in development with `VITE_DEMO_LOGIN=1`.

## Integration details

- Django authenticates requests with its token endpoint and checks record ownership and clinic membership. The browser keeps the token in session storage for that tab.
- The clinic slots endpoint supplies available times in the clinic timezone. Booking creation sends the appointment and optional transport together. The API returns HTTP 409 if a selected slot has been taken.
- The supplied API reserves successful appointments as `booked`, displayed as **Confirmed**. Transport begins as `requested`. Rejecting transport keeps the visit booked. Confirmed transport requires clinic coordination before a booking can be changed.
- The transport detail screen refreshes from REST on authenticated WebSocket events. Open portals also refresh on focus and periodically. Authorized staff can approve or reject requests. The clinic administrator can advance the journey in the web interface.
- The frontend forwards `/api/` and `/ws/` through Vite locally. For a deployment, build with `npm run build`, serve `dist/` with an SPA history fallback and forward those prefixes to Django. A separate API origin can be configured with `VITE_API_BASE_URL`. Set the allowed browser origins on the backend. [OpenAPI contract](backend/docs/openapi.yaml)

