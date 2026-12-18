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
