import { IsString, MaxLength, MinLength } from 'class-validator';

export class ClaimInviteDto {
  @IsString()
  @MinLength(4)
  @MaxLength(16)
  code: string;
}
