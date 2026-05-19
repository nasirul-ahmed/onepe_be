import { CacheService } from '@modules/cache/cache.service';
import { Injectable } from '@nestjs/common';
import {
  NumberValidationRequest,
  NumberValidationResponse,
  RechargeProviderConfig,
  RechargeRequest,
  RechargeResponse,
  RechargeStatusRequest,
} from '../interfaces/recharge-provider.interface';
import { BaseRechargeProvider } from './base-recharge.provider';

@Injectable()
export class DemoRechargeProvider extends BaseRechargeProvider {
  private readonly supportedOperators = [
    'JIO',
    'AIRTEL',
    'VODAFONE',
    'BSNL',
    'IDEA',
    'TATA_DOCOMO',
    'AIRCEL',
    'TELENOR',
    'RELIANCE',
  ];

  private readonly operatorNames = {
    JIO: 'Reliance Jio',
    AIRTEL: 'Bharti Airtel',
    VODAFONE: 'Vodafone Idea',
    BSNL: 'BSNL',
    IDEA: 'Vodafone Idea',
    TATA_DOCOMO: 'Tata Docomo',
    AIRCEL: 'Aircel',
    TELENOR: 'Telenor',
    RELIANCE: 'Reliance Communications',
  };

  // private readonly pendingTransactions = new Map<string, RechargeResponse>();
  private readonly successRate: number;
  private readonly processingDelay: number;

  constructor(private readonly cacheService: CacheService) {
    const config: RechargeProviderConfig = {
      name: 'Demo Recharge Provider',
      apiUrl: 'https://demo-recharge-api.local',
      apiKey: 'demo-api-key',
      timeout: 30000,
      enabled: true,
    };

    super(config);

    // Configurable success rate (default 85%)
    this.successRate = parseInt(process.env.DEMO_RECHARGE_SUCCESS_RATE || '85', 10);
    this.processingDelay = parseInt(process.env.DEMO_RECHARGE_DELAY || '2000', 10);

    this.logger.log(`Demo provider initialized with ${this.successRate}% success rate`);
  }

  getName(): string {
    return 'DemoRecharge';
  }

  async validateNumber(request: NumberValidationRequest): Promise<NumberValidationResponse> {
    this.logger.log(`Validating number: ${request.mobileNumber}`);

    // Simulate API call delay
    await this.delay(500);

    // Basic validation for demo purposes
    const { mobileNumber } = request;

    // Check if number format is valid (already validated in DTO)
    if (!/^[6-9]\d{9}$/.test(mobileNumber)) {
      return {
        valid: false,
        message: 'Invalid mobile number format',
      };
    }

    // Mock operator detection based on number prefix
    const operatorId = this.detectOperator(mobileNumber);
    const operatorName = this.operatorNames[operatorId] || 'Unknown Operator';

    // Mock circle detection (using first digit after country code)
    const circleId = this.detectCircle(mobileNumber);
    const circleName = this.getCircleName(circleId);

    return {
      valid: true,
      operatorId,
      operatorName,
      circleId,
      circleName,
      message: 'Number validation successful',
    };
  }

  async processRecharge(request: RechargeRequest): Promise<RechargeResponse> {
    this.logger.log(`Processing recharge: ${JSON.stringify(request)}`);

    // Simulate API call delay
    await this.delay(this.processingDelay);

    const providerReferenceId = this.generateReferenceId();

    // Check if operator is supported
    if (!this.isOperatorSupported(request.operatorId)) {
      return this.createFailureResponse(`Operator ${request.operatorId} not supported`);
    }

    // Simulate random success/failure based on configured success rate
    const isSuccess = Math.random() * 100 < this.successRate;

    if (isSuccess) {
      const operatorTransactionId = `OPT_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

      const response = this.createSuccessResponse(
        providerReferenceId,
        operatorTransactionId,
        `Recharge of ₹${request.amount} successful for ${request.mobileNumber}`,
      );

      // Store in pending transactions for status checking
      this.cacheService.setCache<RechargeResponse>({
        key: `pending_recharge:${providerReferenceId}`,
        data: response,
        expire: 3600,
      });
      // this.pendingTransactions.set(providerReferenceId, response);

      return response;
    } else {
      // Simulate different types of failures
      const failureReasons = [
        'Operator service temporarily unavailable',
        'Invalid recharge amount for this operator',
        'Network timeout occurred',
        'Insufficient balance at operator end',
        'Invalid mobile number for selected operator',
      ];

      const randomReason = failureReasons[Math.floor(Math.random() * failureReasons.length)];

      return this.createFailureResponse(randomReason);
    }
  }

  async checkStatus(request: RechargeStatusRequest): Promise<RechargeResponse> {
    this.logger.log(`Checking status for: ${request.providerReferenceId}`);

    // Simulate API call delay
    await this.delay(1000);

    // Check if transaction exists in our mock storage
    // const storedTransaction = this.pendingTransactions.get(request.providerReferenceId);
    const storedTransaction = this.cacheService.getCache<RechargeResponse>(
      `pending_recharge:${request.providerReferenceId}`,
    );

    if (!storedTransaction) {
      return this.createFailureResponse('Transaction not found');
    }

    // For demo purposes, return the stored transaction
    return storedTransaction;
  }

  isOperatorSupported(operatorId: string): boolean {
    return this.supportedOperators.includes(operatorId.toUpperCase());
  }

  private detectOperator(mobileNumber: string): string {
    // Mock operator detection based on number prefixes
    const prefix = mobileNumber.substring(0, 3);

    const operatorMap: { [key: string]: string } = {
      '991': 'AIRTEL',
      '992': 'AIRTEL',
      '993': 'AIRTEL',
      '994': 'AIRTEL',
      '995': 'AIRTEL',
      '996': 'AIRTEL',
      '997': 'AIRTEL',
      '998': 'AIRTEL',
      '810': 'AIRTEL',
      '811': 'AIRTEL',
      '701': 'JIO',
      '702': 'JIO',
      '703': 'JIO',
      '704': 'JIO',
      '705': 'JIO',
      '706': 'JIO',
      '707': 'JIO',
      '708': 'JIO',
      '709': 'JIO',
      '880': 'JIO',
      '901': 'VODAFONE',
      '902': 'VODAFONE',
      '903': 'VODAFONE',
      '904': 'VODAFONE',
      '905': 'VODAFONE',
      '906': 'VODAFONE',
      '907': 'VODAFONE',
      '908': 'VODAFONE',
      '630': 'BSNL',
      '631': 'BSNL',
      '632': 'BSNL',
      '633': 'BSNL',
      '634': 'BSNL',
    };

    return operatorMap[prefix] || 'AIRTEL'; // Default to Airtel for demo
  }

  private detectCircle(mobileNumber: string): string {
    // Mock circle detection - using simple logic for demo
    const firstDigit = parseInt(mobileNumber[0]);
    const circles = [
      'DELHI',
      'MUMBAI',
      'KOLKATA',
      'CHENNAI',
      'KARNATAKA',
      'GUJARAT',
      'RAJASTHAN',
      'UP_WEST',
      'HARYANA',
    ];
    return circles[firstDigit % circles.length];
  }

  private getCircleName(circleId: string): string {
    const circleNames = {
      DELHI: 'Delhi',
      MUMBAI: 'Mumbai',
      KOLKATA: 'Kolkata',
      CHENNAI: 'Chennai',
      KARNATAKA: 'Karnataka',
      GUJARAT: 'Gujarat',
      RAJASTHAN: 'Rajasthan',
      UP_WEST: 'UP West',
      HARYANA: 'Haryana',
    };
    return circleNames[circleId] || 'Unknown Circle';
  }
}
