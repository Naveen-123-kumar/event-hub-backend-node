Backend API for EventHub, a multi-tenant Event & Subscription Management Platform.

## MongoDB (required for ticket holds)

Ticket holds use multi-document transactions, which need a replica set (not standalone mongod).

Local (Windows, no Docker):
```powershell
powershell -ExecutionPolicy Bypass -File ..\scripts\start-mongo-replica.ps1
```
Then set `MONGO_URI=mongodb://127.0.0.1:27018/eventhub?replicaSet=rs0` and optionally migrate data:
```bash
npm run mongo:migrate-replica
```

Docker Compose (repo root):
```bash
docker compose up -d
```
`MONGO_URI=mongodb://127.0.0.1:27017/eventhub?replicaSet=rs0`

## Test promo code

```bash
npm run seed:promo
```
Use `EH_TEST10` at checkout (10% off, min ₹100, max discount ₹500, dev/staging only).


EventHub allows organizations to create and manage events, sell tickets and subscriptions, manage customers, process payments, send notifications, and monitor transactions.

POST /api/events
GET /api/events
GET /api/events/:eventId
PATCH /api/events/:eventId
PATCH /api/events/:eventId/publish
DELETE /api/events/:eventId

POST /api/tickets/events/:eventId
GET /api/tickets/events/:eventId
GET /api/tickets/:ticketId
PATCH /api/tickets/:ticketId
DELETE /api/tickets/:ticketId

POST /api/bookings
GET /api/bookings/me
GET /api/bookings/:bookingId
PATCH /api/bookings/:bookingId/cancel

POST /api/payments/create
POST /api/payments/verify
POST /api/payments/webhook

Notifications (authentication required):

GET /api/notifications
GET /api/notifications/unread-count
PATCH /api/notifications/:notificationId/read
PATCH /api/notifications/read-all
DELETE /api/notifications/:notificationId

The unread count and read operations apply only to the authenticated user.

On startup, the backend verifies MySQL and creates either payment table if it
is missing. Existing tables are not altered automatically.

## Asynchronous reports

Configure `AWS_REGION` and `REPORT_S3_BUCKET`, and provide AWS credentials through
the SDK credential chain or an IAM role. For compatible storage, optionally set
`REPORT_S3_ENDPOINT` and `REPORT_S3_FORCE_PATH_STYLE=true`. The bucket must be
private, support AES256 server-side encryption and multipart uploads, and allow
the backend to read, write, delete, and abort multipart uploads under `reports/`.
Configure lifecycle rules to remove expired reports and inputs and abort
incomplete multipart uploads. Encryption alone does not make a bucket private.
The backend returns 503 for report creation until storage is configured.

Authenticated super admins, organization admins, and assigned event managers can
create CSV or PDF jobs with `POST /api/reports/bookings` or
`POST /api/reports/tickets`. The JSON body accepts `format` (`csv` or `pdf`),
optional `eventId`, `organizationId`, `startDate`, and `endDate`. Event managers
must specify an assigned event. An optional `Idempotency-Key` header prevents
duplicate report creation for the same request.

Use `GET /api/reports/jobs` (optional `eventId` filter), `GET
/api/reports/jobs/:jobId`, `POST /api/reports/jobs/:jobId/retry`, and `GET
/api/reports/jobs/:jobId/download` to list, inspect, retry, and download jobs.
Only the requesting user, retaining the original role and current scope access,
can access a job. Lists return the latest 25 matching jobs.

`POST /api/reports/validate-csv` accepts a raw `text/csv` body up to 512 MB,
with optional `eventId` and `organizationId` query parameters. Validation
does not modify bookings. The required columns, in order, are
`bookingNumber,eventId,organizationId,status,paymentStatus,totalAmount,createdAt`.
Its job result reports valid and invalid row counts, not a row-by-row error file.

Ticket reports show current ticket inventory; optional date filters apply to
booking and financial summaries, not the current inventory counters. Admin
summaries include cancellation quantities and payment totals; event-manager
summaries omit cancelled booking and financial information. Reports are streamed
and are not point-in-time snapshots: concurrent changes can affect totals.
MongoDB job leases allow retries and recovery after process failure, but work may
execute more than once. Each attempt writes a separate object, so lifecycle
cleanup is needed for orphaned objects as well as incomplete uploads.
