import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { NotificationCategory, NotificationChannel } from '@shared/enums/notification.enum';
import { AuthGuard } from '@shared/guards/auth.guard';
import { RateLimitGuard } from '@shared/guards/rate-limit.guard';
import { SecurityGuard } from '@shared/guards/security.guard';
import { NotificationPaginatedResponseDto } from './dtos/notification-response.dto';
import { GetUserNotificationsQueryDto } from './dtos/query-notifications.dto';
import { NotificationPayload } from './interfaces/notification.interface';
import { NotificationService } from './notification.service';
import { NotificationQueueService } from './queues/notification-queue.service';

@ApiTags('notifications')
@Controller('notifications')
@UseGuards(SecurityGuard, RateLimitGuard)
export class NotificationController {
  constructor(
    private readonly notificationService: NotificationService,
    private readonly queueService: NotificationQueueService,
  ) {}

  @Post('send')
  @ApiOperation({ summary: 'Send a single notification' })
  @ApiResponse({ status: 200, description: 'Notification queued successfully' })
  async sendNotification(@Body() payload: NotificationPayload) {
    return this.notificationService.sendNotification(payload);
  }

  @Post('bulk')
  @ApiOperation({ summary: 'Send notifications to multiple users' })
  @ApiResponse({ status: 200, description: 'Bulk notifications queued successfully' })
  async sendBulkNotifications(@Body() data: { userIds: string[]; payload: Omit<NotificationPayload, 'userId'> }) {
    return this.notificationService.sendToMultipleUsers(data.userIds, data.payload);
  }

  @Post('broadcast')
  @ApiOperation({ summary: 'Send broadcast notification to all users' })
  @ApiResponse({ status: 200, description: 'Broadcast notification queued successfully' })
  async sendBroadcast(@Body() payload: Omit<NotificationPayload, 'userId'>) {
    return this.notificationService.sendBroadcastNotification(payload);
  }

  @Get('queue/stats')
  @ApiOperation({ summary: 'Get notification queue statistics' })
  @ApiResponse({ status: 200, description: 'Queue statistics retrieved successfully' })
  async getQueueStats() {
    return this.notificationService.getQueueStats();
  }

  @Post('queue/pause')
  @ApiOperation({ summary: 'Pause the notification queue' })
  @ApiResponse({ status: 200, description: 'Queue paused successfully' })
  async pauseQueue() {
    await this.queueService.pauseQueue();
    return { message: 'Queue paused successfully' };
  }

  @Post('queue/resume')
  @ApiOperation({ summary: 'Resume the notification queue' })
  @ApiResponse({ status: 200, description: 'Queue resumed successfully' })
  async resumeQueue() {
    await this.queueService.resumeQueue();
    return { message: 'Queue resumed successfully' };
  }

  @Get('user/:userId')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Get user notifications' })
  @ApiResponse({
    status: 200,
    description: 'User notifications retrieved successfully',
    type: NotificationPaginatedResponseDto,
  })
  async getUserNotifications(@Param('userId') userId: string, @Query() query: GetUserNotificationsQueryDto) {
    return this.notificationService.getUserNotifications(
      userId,
      query.page,
      query.limit,
      query.channel,
      query.category,
    );
  }

  @Post('mark-read/:notificationId')
  @ApiOperation({ summary: 'Mark notification as read' })
  @ApiResponse({ status: 200, description: 'Notification marked as read' })
  async markAsRead(@Param('notificationId') notificationId: string, @Body() data: { userId: string }) {
    return this.notificationService.markAsRead(notificationId, data.userId);
  }

  // Example usage endpoints for testing
  @Post('examples/welcome')
  @ApiOperation({ summary: 'Send welcome notification example' })
  async sendWelcomeNotification(@Body() data: { userId: string }) {
    const payload: NotificationPayload = {
      userId: data.userId,
      channel: NotificationChannel.PUSH,
      category: NotificationCategory.SYSTEM,
      title: 'Welcome to OneP!',
      content: 'Thank you for joining our platform. Start exploring our features!',
      actionUrl: '/dashboard',
      metadata: { source: 'welcome_flow' },
    };

    return this.notificationService.sendNotification(payload);
  }

  @Post('examples/mass-announcement')
  @ApiOperation({ summary: 'Send mass announcement example' })
  async sendMassAnnouncement(@Body() data: { userIds: string[]; message: string }) {
    const payload: Omit<NotificationPayload, 'userId'> = {
      channel: NotificationChannel.PUSH,
      category: NotificationCategory.SYSTEM,
      title: 'Important Announcement',
      content: data.message,
      metadata: { type: 'announcement', timestamp: new Date().toISOString() },
    };

    // For large user sets, this will automatically use the queue
    return this.notificationService.sendToMultipleUsers(data.userIds, payload);
  }
}
