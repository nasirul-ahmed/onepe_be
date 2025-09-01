# Notification System Documentation

## Overview
A simple, efficient notification system for the OneWallet backend application that supports multiple notification channels and queue-based processing for scalability.

## Architecture

### Core Components

#### 1. **NotificationService**
Main service for handling notifications with automatic routing based on user count:
- **Small notifications (≤10 users)**: Direct sending
- **Medium notifications (11-50 users)**: Queue with priority
- **Large notifications (>50 users)**: Background queue processing

#### 2. **NotificationQueueProcessor** 
Handles queued notifications with three job types:
- `single`: Individual user notifications
- `bulk`: Multiple users (batch processing)
- `broadcast`: All active users (with database pagination)

#### 3. **NotificationChannels**
- **PUSH**: Mobile push notifications via Firebase/APNS
- **EMAIL**: Email notifications (future)
- **SMS**: SMS notifications (future)

## Database Schema

### Notification Entity
```typescript
{
  id: string,
  userId: string,
  channel: NotificationChannel,
  category: NotificationCategory,
  title: string,
  content: string,
  actionUrl?: string,
  metadata?: object,
  status: NotificationStatus,
  readAt?: Date,
  createdAt: Date,
  updatedAt: Date
}
```

### NotificationPreference Entity
```typescript
{
  id: string,
  userId: string,
  category: NotificationCategory,
  channel: NotificationChannel,
  enabled: boolean,
  createdAt: Date,
  updatedAt: Date
}
```

## Usage Examples

### Single Notification
```typescript
await notificationService.sendNotification({
  userId: 'user-123',
  channel: NotificationChannel.PUSH,
  category: NotificationCategory.TRANSACTION,
  title: 'Payment Received',
  content: 'You received $50 from John Doe',
  actionUrl: '/transactions/abc123'
});
```

### Bulk Notification
```typescript
const userIds = ['user-1', 'user-2', 'user-3'];
await notificationService.sendBulkNotification(userIds, {
  channel: NotificationChannel.PUSH,
  category: NotificationCategory.SYSTEM,
  title: 'System Maintenance',
  content: 'Scheduled maintenance tonight from 2-4 AM'
});
```

### Broadcast Notification
```typescript
await notificationService.sendBroadcastNotification({
  channel: NotificationChannel.PUSH,
  category: NotificationCategory.ANNOUNCEMENT,
  title: 'New Feature Available',
  content: 'Check out our new budgeting tools!'
});
```

## Queue Processing

### Job Types

#### Single Job
```typescript
{
  type: 'single',
  payload: NotificationPayload
}
```

#### Bulk Job  
```typescript
{
  type: 'bulk',
  userIds: string[],
  basePayload: Omit<NotificationPayload, 'userId'>,
  batchSize: 100
}
```

#### Broadcast Job
```typescript
{
  type: 'broadcast',
  basePayload: Omit<NotificationPayload, 'userId'>
}
```

### Database Pagination for Broadcasts
For large user bases, broadcasts use efficient pagination:

1. Fetch users in chunks of 1000
2. Process each chunk as a bulk job
3. Add delays between queries to prevent DB overload
4. Continue until all users processed

```typescript
// Example user query (implement in getUserBatch method)
SELECT user.id 
FROM users user 
WHERE user.isActive = true 
  AND user.notificationsEnabled = true
ORDER BY user.id
LIMIT 1000 OFFSET 0;
```

## Configuration

### Queue Settings
- **Job Attempts**: 3 retries with exponential backoff
- **Job Cleanup**: Keep last 100 completed, 50 failed jobs
- **Stalled Jobs**: Check every 30 seconds
- **Batch Size**: 100 notifications per bulk job chunk

### Performance Optimization
- Database indexing on `(isActive, notificationsEnabled, id)`
- Connection pooling for high throughput
- Queue priority for urgent notifications
- Graceful error handling with retry logic

## Monitoring & Logging

Uses `MonitoringService` for all logging:
- **Info**: Job processing status, completion metrics
- **Debug**: Database query details, batch information  
- **Error**: Failed notifications, job errors with context
- **Warn**: Performance issues, rate limiting

## Error Handling

### Notification Failures
- Individual notification failures don't stop bulk processing
- Failed notifications are logged with user context
- Retry logic with exponential backoff
- Dead letter queue for persistent failures

### Database Issues
- Connection timeouts handled gracefully
- Query errors logged with full context
- Automatic retry for transient issues
- Circuit breaker for sustained failures

## Security & Privacy

- User preferences respected for all channels
- Sensitive data excluded from logs
- Rate limiting to prevent spam
- User consent validation before sending

## Future Enhancements

1. **Email Channel**: SMTP integration with templates
2. **SMS Channel**: Twilio/AWS SNS integration  
3. **In-App Notifications**: Real-time WebSocket delivery
4. **Analytics**: Open rates, click tracking
5. **A/B Testing**: Message variants and effectiveness
6. **Templates**: Dynamic content with variables
7. **Scheduling**: Delayed and recurring notifications

## Development Guidelines

1. Use `MonitoringService` for all logging (not `Logger`)
2. Use `timer()` from `@shared/helpers/utils` for delays
3. Use `CacheService` for any caching needs
4. Follow "clean & easy to understand" code principles
5. Add comprehensive error handling
6. Include user context in all logs
7. Test with various user volumes

## API Endpoints

- `POST /notifications/send` - Send single notification
- `POST /notifications/bulk` - Send bulk notifications  
- `POST /notifications/broadcast` - Send broadcast notification
- `GET /notifications/:userId` - Get user notifications
- `PUT /notifications/:id/read` - Mark notification as read
- `GET /notifications/preferences/:userId` - Get user preferences
- `PUT /notifications/preferences/:userId` - Update user preferences
