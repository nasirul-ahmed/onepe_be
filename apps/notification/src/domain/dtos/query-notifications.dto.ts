import { ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationRequestDto } from '@shared/dtos/pagination-request.dto';
import { NotificationCategory, NotificationChannel } from '@shared/enums/notification.enum';
import { IsEnum, IsOptional } from 'class-validator';

export class GetUserNotificationsQueryDto extends PaginationRequestDto {
  @ApiPropertyOptional({
    description: 'Filter by notification channel',
    enum: NotificationChannel,
    example: NotificationChannel.PUSH,
  })
  @IsOptional()
  @IsEnum(NotificationChannel)
  readonly channel?: NotificationChannel;

  @ApiPropertyOptional({
    description: 'Filter by notification category',
    enum: NotificationCategory,
    example: NotificationCategory.TRANSACTION,
  })
  @IsOptional()
  @IsEnum(NotificationCategory)
  readonly category?: NotificationCategory;
}
