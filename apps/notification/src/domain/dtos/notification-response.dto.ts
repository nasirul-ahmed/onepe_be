import { Notification } from '@modules/database/entities/notification.entity';
import { ApiProperty } from '@nestjs/swagger';
import { PaginatedResponseDto, PaginationMetaDto } from '@shared/dtos/pagination.dto';

export class NotificationPaginatedResponseDto extends PaginatedResponseDto<Notification> {
  @ApiProperty({
    type: [Notification],
    description: 'List of notifications',
  })
  data: Notification[];

  @ApiProperty({
    type: PaginationMetaDto,
    description: 'Pagination metadata',
  })
  meta: PaginationMetaDto;
}
