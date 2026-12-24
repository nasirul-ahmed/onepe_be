import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CMSRole, CMSStatus } from '@shared/enums/cms-enums';
import { IsEmail, IsEnum, IsNotEmpty, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

const PASSWORD_MIN = 12; // keep in step with CMS_PASSWORD_MIN_LENGTH

export class CreateCmsUserDto {
  @ApiProperty()
  @IsEmail()
  @MaxLength(255)
  email: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  firstName: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lastName: string;

  @ApiProperty({ minLength: PASSWORD_MIN })
  @IsString()
  @MinLength(PASSWORD_MIN)
  @MaxLength(200)
  password: string;

  @ApiProperty({ enum: CMSRole })
  @IsEnum(CMSRole)
  role: CMSRole;
}

export class UpdateCmsUserDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  firstName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lastName?: string;

  @ApiPropertyOptional({ enum: CMSRole })
  @IsOptional()
  @IsEnum(CMSRole)
  role?: CMSRole;

  @ApiPropertyOptional({ enum: CMSStatus })
  @IsOptional()
  @IsEnum(CMSStatus)
  status?: CMSStatus;

  @ApiPropertyOptional({ minLength: PASSWORD_MIN, description: "Sets a new password and ends the user's sessions" })
  @IsOptional()
  @IsString()
  @MinLength(PASSWORD_MIN)
  @MaxLength(200)
  password?: string;
}
