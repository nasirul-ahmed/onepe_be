import { IsNumber, IsObject, IsPositive, IsString, IsUUID, MaxLength } from 'class-validator';

export class ListBillersQueryDto {
  /** `app_services.slug`, for example "electricity". */
  @IsString()
  @MaxLength(64)
  service: string;
}

export class FetchBillDto extends ListBillersQueryDto {
  @IsUUID()
  billerId: string;

  /** Values by the names in the biller's `fields`. Checked against each field's pattern. */
  @IsObject()
  inputs: Record<string, unknown>;
}

export class PayBillDto {
  @IsUUID()
  quoteId: string;

  /** Rupees the user agreed to. For a bill that must be paid in full it is only compared with the quote. */
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount: number;

  /** Made once per confirmed payment and sent again unchanged on every retry. See InitiateRechargeDto. */
  @IsUUID()
  clientRequestId: string;
}
