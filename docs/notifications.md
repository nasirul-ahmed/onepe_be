# Notification Service Documentation

## Overview

A production-grade notification system that handles multi-channel delivery (Email, SMS, Push, In-App) with queue-based processing for scalability.

## Architecture
```
┌─────────────────────────────────────────────────────────────────┐
│ Notification Service                                            │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ NotificationService (Core Logic)                                │
│ ├── sendNotification() — single immediate send                  │
│ ├── sendNotificationDirect() — used by queue processor          │
│ ├── sendToMultipleUsers() — intelligent single/bulk routing     │
│ ├── getUserNotifications() — fetch with pagination              │
│ └── markAsRead() / markAllAsRead() — read tracking              │
│                                                                 │ 
│ Channels (Delivery)                                             │
│ ├── PushService — Firebase FCM to mobile devices                │
│ ├── EmailService — SMTP email delivery                          │
│ ├── SmsService — SMS provider integration                       │
│ └── InAppService — Database + Socket.io broadcast (TODO)        │
│                                                                 │
│ Queue System (Async Processing)                                 │
│ ├── NotificationQueueService — enqueue jobs                     │
│ ├── NotificationQueueProcessor — worker (BullMQ)                │
│ ├── NotificationHandlerFactory — route job types                │
│ ├── SingleNotificationHandler — 1 user delivery                 │
│ └── BulkNotificationHandler — batch delivery with progress      │
│                                                                 │
│ Database                                                        │
│ ├── notifications table — delivery records & status             │
│ └── notification_preferences table — user settings              │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```
### Send Flow (Single Notification)

#### Direct Send Path (< 50 users)

API or Service calls:
```notificationService.sendToMultipleUsers(['user1', 'user2'], payload)```

↓ (if count ≤ 50)

Loop through userIds:

1. Check user exists (UsersService.findById)
2. Check notification preference enabled (preferenceRepository)
3. Create Notification record (status: PENDING)
4. Get channel handler (e.g., PushService)
5. Call channel.send(notification)
   - PushService: fetch device tokens → Firebase.send() → status: SENT/FAILED
   - EmailService: build template → SMTP → status: SENT/FAILED
   - SmsService: provider API → status: SENT/FAILED
   - InAppService: emit Socket.io → status: SENT
6. Update notification status in DB
7. Emit event: 'notification.sent' or 'notification.failed'

#### Queued Path (> 50 users)

API calls:
```notificationService.sendToMultipleUsers(['user1', 'user2', ...300+], payload)```

↓ (if count > 50)

Enqueue bulk job:
```queueService.queueBulkNotification(userIds, payload)```

↓ (BullMQ Redis queue)

Background Worker processes:

1. NotificationQueueProcessor receives job
2. NotificationHandlerFactory.getHandler(BULK)
3. BulkNotificationHandler.handle(job)
   - Split into batches (default 100)
   - For each batch:
     - Promise.allSettled() parallel sends
     - Track processed/failed counts
     - updateProgress() for monitoring
   - Log: "Bulk: 98 sent, 2 failed"


Return result to queue (BullMQ stores completion state)

## Key Methods

1. ```sendNotification(payload)```
   Single synchronous send
   Checks user preferences → creates DB record → sends via channel
   Returns: Notification entity with updated status
   When to use: API endpoints, immediate delivery needed
2. ```sendToMultipleUsers(userIds, payload)```
   Smart routing (direct if ≤50, queue if >50)
   Returns: { queued: boolean; jobId?: string }
   When to use: Broadcasting, bulk operations
3. ```getUserNotifications(userId, page, limit, channel?, category?)```
   Paginated fetch from DB
   Optional filters by channel or category
   Returns: PaginatedResponseDto<Notification>
   When to use: Notification list API endpoint
4. ```markAsRead(notificationId, userId)```
   Updates status to READ + sets readAt timestamp
   Single notification marking
   When to use: User clicks on notification
5. ```markAllAsRead(userId)```
   Bulk mark operation (SQL UPDATE)
   Marks all SENT/DELIVERED as READ
   When to use: "Mark all as read" button

### Database Schema
```
id (uuid)
userId (string) — indexed
channel (enum: email, sms, push, in_app)
category (enum: transaction, security, promotional, system, wallet, recharge)
title (string)
content (text)
actionUrl (nullable) — deep link for in-app actions
metadata (json) — custom data
status (enum: pending, sent, delivered, failed, read, partially_sent)
sentAt (datetime, nullable)
readAt (datetime, nullable)
errorMessage (text, nullable)
createdAt (timestamp)
```
Indexes:

- (userId, status) — for fetching unread
- (userId, channel) — for filtering
- (userId, createdAt) — for sorting

`notification_preferences` table
```
id (uuid)
userId (string)
channel (enum)
category (enum)
enabled (boolean) — default: true
createdAt (timestamp)
```
Composite: unique(userId, channel, category)

### Queue Job Types

```typescript
{
  "type": "SINGLE",
  "payload": {
    "userId": "user-123",
    "channel": "push",
    "category": "transaction",
    "title": "Payment received",
    "content": "₹500 credited",
    "actionUrl": "/transactions/tx-123",
    "metadata": { "transactionId": "tx-123" }
  }
}
```

Processing: SingleNotificationHandler → sendNotificationDirect()

### BULK Job

```typescript
{
  "type": "BULK",
  "userIds": ["user-1", "user-2", ...],
  "basePayload": { "channel", "title", ... },
  "batchSize": 100
}
```

### Event Emissions

After sending, NotificationService emits events via EventEmitter2:

`notification.sent`

```typescript
{
  notificationId: string,
  channel: NotificationChannel,
  userId: string
}
```

Used for: Analytics, webhooks, follow-up actions
`notification.failed`

```typescript
{
  notificationId: string,
  channel: NotificationChannel,
  userId: string,
  error: string
}
```

## User Preferences

Users can disable notifications per channel + category combination:

```typescript
// Disable push for promotional
updateUserPreferences(userId, [{ channel: 'push', category: 'promotional', enabled: false }]);

// Check before sending
preference = preferenceRepository.findOne({
  userId,
  category,
  channel,
});

if (preference && !preference.enabled) {
  throw new Error('Channel disabled for user');
}
```

### Status Lifecycle
```
PENDING 
  -> SENT (success) → READ (user opens)
  -> DELIVERED (intermediate state for some channels)
  -> PARTIALLY_SENT (some devices failed)
  -> FAILED (all attempts failed)
```

#### Performance Notes
  1. Batch Processing: Bulk jobs split into configurable batches to avoid memory spikes
  2. Retry Logic: BullMQ retries failed jobs with exponential backoff (3 attempts, 5s delay)
  3. DB Indexes: Queries optimized for (userId, status) and (userId, channel)
  4. Queue Storage: Redis-backed (production-ready)
  5. Progress Tracking: Bulk jobs report progress % to queue (useful for monitoring)


#### Configuration
Located in ```apps/notification/.env```:

  * REDIS_HOST/PORT — BullMQ and cache
  * POSTGRES_* — TypeORM database
  * FIREBASE_* — Push notification credentials
  * SMTP_* — Email service (future)
  * SMS_PROVIDER_* — SMS service (future)

