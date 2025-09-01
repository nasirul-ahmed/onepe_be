# Redis-Based Notification Queue System

## Overview

This document describes the new Redis-based notification queue system implemented to handle large-scale notification sending efficiently. The system is designed to handle:

- **Single notifications**: Immediate processing for individual users
- **Bulk notifications**: Batch processing for multiple users (>50 users automatically queued)
- **Broadcast notifications**: System-wide announcements to all users
- **Performance optimization**: Prevents timeout issues when sending to many users

## Architecture

### Components

1. **NotificationService**: Main service handling notification logic
2. **NotificationQueueService**: Queue management and job creation
3. **NotificationQueueProcessor**: Background job processing
4. **Redis**: Job queue storage and management

### Queue Types

- `single-notification`: Individual notification processing
- `bulk-notification`: Batch processing with configurable batch sizes
- `broadcast-notification`: System-wide notifications

## Performance Characteristics

### Automatic Queue Decision Making

```typescript
// Small batches (≤10 users) - Process immediately
await notificationService.sendBulkNotifications(smallPayloadList);

// Medium batches (11-50 users) - Individual queuing
await notificationService.sendToMultipleUsers(mediumUserList, payload);

// Large batches (>50 users) - Bulk queue processing
await notificationService.sendToMultipleUsers(largeUserList, payload);
```

### Batch Processing

- **Default batch size**: 100 users per batch
- **Processing delay**: 100ms between batches to prevent system overload
- **Progress tracking**: Real-time job progress updates
- **Error handling**: Individual user failures don't stop the entire batch

## Configuration

### Redis Connection

```typescript
// In notification.module.ts
BullModule.registerQueue({
  name: 'notification-queue',
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379'),
    password: process.env.REDIS_PASSWORD,
  },
  defaultJobOptions: {
    removeOnComplete: 50,  // Keep last 50 completed jobs
    removeOnFail: 100,     // Keep last 100 failed jobs
  },
})
```

### Job Options

- **Retry attempts**: 
  - Single notifications: 3 attempts
  - Bulk notifications: 2 attempts
  - Broadcast notifications: 2 attempts
- **Backoff strategy**: Exponential (5s, 10s, 15s delays)
- **Job cleanup**: Automatic removal of old completed/failed jobs

## Usage Examples

### 1. Single Notification

```typescript
const payload: NotificationPayload = {
  userId: 'user-123',
  channel: NotificationChannel.PUSH,
  category: NotificationCategory.TRANSACTION,
  title: 'Payment Successful',
  content: 'Your payment of $100 has been processed.',
  actionUrl: '/transactions/xyz',
  metadata: { transactionId: 'txn-456' }
};

// Automatically queued for processing
const notification = await notificationService.sendNotification(payload);
```

### 2. Bulk Notifications

```typescript
const userIds = ['user-1', 'user-2', ...]; // 1000+ users
const payload = {
  channel: NotificationChannel.PUSH,
  category: NotificationCategory.SYSTEM,
  title: 'System Maintenance',
  content: 'Scheduled maintenance on Sunday 2AM-4AM EST',
  metadata: { maintenanceId: 'maint-123' }
};

// Automatically uses queue for large user sets
const notifications = await notificationService.sendToMultipleUsers(userIds, payload);
```

### 3. Broadcast Notifications

```typescript
const payload = {
  channel: NotificationChannel.PUSH,
  category: NotificationCategory.PROMOTIONAL,
  title: 'Flash Sale!',
  content: '50% off all premium features for the next 24 hours!',
  actionUrl: '/promotions/flash-sale'
};

// Queued with high priority
const result = await notificationService.sendBroadcastNotification(payload);
```

## API Endpoints

### Queue Management

- `GET /notifications/queue/stats` - Get queue statistics
- `POST /notifications/queue/pause` - Pause job processing
- `POST /notifications/queue/resume` - Resume job processing

### Notification Sending

- `POST /notifications/send` - Send single notification
- `POST /notifications/bulk` - Send bulk notifications
- `POST /notifications/broadcast` - Send broadcast notification

### Example API Usage

```bash
# Send bulk notification to 1000 users
curl -X POST http://localhost:3000/notifications/bulk \
  -H "Content-Type: application/json" \
  -d '{
    "userIds": ["user1", "user2", ...],
    "payload": {
      "channel": "push",
      "category": "system",
      "title": "Important Update",
      "content": "Please update your app to the latest version."
    }
  }'

# Check queue status
curl http://localhost:3000/notifications/queue/stats
```

## Monitoring and Debugging

### Queue Statistics

```typescript
const stats = await notificationService.getQueueStats();
// Returns: { waiting: 5, active: 2, completed: 100, failed: 3, delayed: 0 }
```

### Job Progress Tracking

- Bull dashboard UI can be added for visual monitoring
- Job IDs returned for tracking individual jobs
- Progress updates for bulk operations

### Error Handling

- Failed jobs are retried with exponential backoff
- Individual user failures in bulk operations are logged but don't stop processing
- Failed jobs are kept for debugging (last 100 failures)

## Environment Variables

Add to your `.env` file:

```env
# Redis Configuration (for queue)
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_PASSWORD=your-redis-password

# Optional: Queue-specific settings
NOTIFICATION_BATCH_SIZE=100
NOTIFICATION_MAX_RETRIES=3
```

## Benefits

1. **Scalability**: Handle thousands of users without timeout issues
2. **Reliability**: Automatic retries and error handling
3. **Performance**: Non-blocking notification sending
4. **Monitoring**: Real-time queue statistics and job tracking
5. **Flexibility**: Different processing strategies based on batch size
6. **Resource Management**: Prevents server overload with batch processing

## Best Practices

1. **Use bulk operations** for sending to multiple users (>10)
2. **Monitor queue statistics** regularly in production
3. **Set appropriate Redis memory limits** for job storage
4. **Use broadcast sparingly** - it processes all active users
5. **Include meaningful metadata** for debugging and analytics
6. **Test with realistic user volumes** before production deployment

## Migration from Synchronous System

The new system is backward compatible:

```typescript
// Old synchronous approach (still works for small batches)
await notificationService.sendNotification(payload);

// New optimized approach (automatically uses queue when beneficial)
await notificationService.sendToMultipleUsers(userIds, payload);
```

No code changes required for existing single notification calls. Bulk operations automatically benefit from the queue system.
