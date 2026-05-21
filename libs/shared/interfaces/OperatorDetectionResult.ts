export interface OperatorDetectionResult {
  operatorId: string; // JIO | AIRTEL | VI | BSNL
  operatorName: string;
  circle: string; // telecom circle code
  circleName: string;
  type: 'PREPAID' | 'POSTPAID';
  fromCache: boolean;
}

export interface OperatorCircleEntry {
  providerOperatorId: number; // what 3rd party uses
  operatorId: string; // internal code
  providerCircleId: number; // what 3rd party uses
  circleId: string; // internal code
  circleName: string;
}
