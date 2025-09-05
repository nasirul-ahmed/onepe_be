import { IsObject, IsString } from 'class-validator';

export class ProcessWebhookDto {
  @IsObject()
  payload: any;

  @IsString()
  signature: string;

  @IsString()
  rawBody: string;
}
