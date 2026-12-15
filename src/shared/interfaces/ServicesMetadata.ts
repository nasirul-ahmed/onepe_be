export interface MobileRechargeMetadata {
  phoneNumber: string;
  operatorId: string;
  circleId?: string;
  planId?: string;
  planValidity?: string;
  planData?: string;
  planDescription?: string;
}

export interface DthMetadata {
  operatorId: string;
  customerId: string;
  packageName?: string;
}

export interface FastagMetadata {
  vehicleNumber: string;
  tagId?: string;
  bankName?: string;
}

export interface WaterBillMetadata {
  utilityId: string;
  consumerNumber: string;
  billPeriod?: string;
  billDueDate?: string;
}


// TODO: tuning the types once get access to provider data structure.