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

## Node.js concurrency boundaries

Keep network and database work asynchronous: HTTP handling, MongoDB and MySQL
queries, S3 transfers, and email delivery should use their asynchronous clients
and should not be wrapped in CPU workers merely because they take time. Database
aggregations execute on the database server. Organization report payment lookup
streams MongoDB booking IDs and submits them to payment queries in batches of
500, rather than materializing an unbounded ID array in the API process.

Use the bounded Worker Thread pool for report work that can consume CPU on the
Node.js thread, notably PDF rendering and large CSV parsing/validation. Report
jobs also perform asynchronous database and object-storage I/O inside those
workers to keep the request event loop independent from long report tasks. The
worker count is capped at two; MongoDB-backed durable jobs provide the queue and
the runner submits no more work than the worker limit.

Password hashing and comparison use asynchronous bcrypt APIs, which use native
work outside the JavaScript event loop (typically through libuv's thread pool).
Do not replace them with synchronous bcrypt APIs. Tune `UV_THREADPOOL_SIZE` only
after measuring contention between native tasks and application workloads.
Small synchronous operations such as hashing short idempotency inputs do not
currently warrant separate workers.

The backend periodically logs event-loop utilization and p50/p95/maximum delay
samples. Worker-pool tests include a CPU-bound task to check that main-thread
timers continue to run while worker work is active. These checks are not a
production-scale performance benchmark; use synthetic, representative data to
measure throughput, memory, and event-loop delay before changing worker or
libuv concurrency limits.
