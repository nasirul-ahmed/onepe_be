import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class MarkNotificationsReadDto {
  @ApiProperty({ description: 'The newest notification the user has seen. It and all older ones become read.' })
  @IsUUID()
  readonly upToId: string;
}
