import { IsMobilePhone, IsString, Length } from 'class-validator';

export class RequestOtpDto {
  @IsMobilePhone('en-IN', {}, { message: 'Invalid mobile number' })
  phone: string;
}

export class VerifyOtpDto {
  @IsMobilePhone('en-IN', {}, { message: 'Invalid mobile number' })
  phone: string;

  @IsString()
  @Length(6, 6)
  otp: string;
}
