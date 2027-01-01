import { Paginated } from '@modules/database/database.service';
import { InboxItem, InboxService } from '@modules/notification/inbox.service';
import { Body, Controller, Get, HttpCode, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsAuthenticated } from '@shared/decorators/is-authenticated.decorator';
import { PaginationRequestDto } from '@shared/dtos/pagination-request.dto';
import { AuthGuard } from '@shared/guards/auth.guard';
import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';
import { MarkNotificationsReadDto } from '../dtos/notification.dto';

@ApiTags('Notifications')
@UseGuards(AuthGuard)
@IsAuthenticated(true)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly inbox: InboxService) {}

  @Get()
  @ApiOperation({ summary: 'The user’s notifications, newest first' })
  list(
    @Req() req: AuthenticatedRequest,
    @Query() { page, limit }: PaginationRequestDto,
  ): Promise<Paginated<InboxItem>> {
    return this.inbox.list(req.user.id, page, limit);
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'How many notifications are unread' })
  async unreadCount(@Req() req: AuthenticatedRequest): Promise<{ unread: number }> {
    return { unread: await this.inbox.countUnread(req.user.id) };
  }

  @Post('read')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark a notification and all older ones as read; returns how many are still unread' })
  async markRead(
    @Req() req: AuthenticatedRequest,
    @Body() body: MarkNotificationsReadDto,
  ): Promise<{ unread: number }> {
    await this.inbox.markReadUpTo(req.user.id, body.upToId);
    return { unread: await this.inbox.countUnread(req.user.id) };
  }
}
