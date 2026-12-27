import { AppConfigService } from '@configuration/app';
import { IntegrationsConfigService } from '@configuration/integrations';
import { HttpRequest, HttpRequestOptions, IHttpRequestOptions, IHttpResponse, MethodsEnum } from '@http-request';
import { CacheService } from '@modules/cache/cache.service';
import { MonitoringService } from '@monitoring';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCodes, OPERATOR_CODE_MAP, STATE_TO_CIRCLE } from '@shared/constants';
import { ClientError } from '@shared/errors/client/client.error';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import { isDevOnlyEnv } from '@shared/helpers/environment';

/** Each lookup costs money and people rarely change operator, but a number can be ported any day. */
const TTL_SECONDS = 7 * 24 * 60 * 60;

/** The lookup API's answer, as far as we read it. */
interface OperatorLookupResponse {
  code: string;
  /** The API's own spelling. */
  opearor: string;
  state: string;
  type: string;
}

/** What development and tests get for every number while no lookup API is connected. */
const SAMPLE_LOOKUP: OperatorLookupResponse = {
  code: 'RJP',
  opearor: 'Jio Prepaid',
  state: 'MADHYA PRADESH',
  type: 'PREPAID',
};

export interface OperatorDetectionResult {
  operatorId: string; // JIO | AIRTEL | VI | BSNL
  operatorName: string;
  circle: string; // telecom circle code
  circleName: string;
  type: 'PREPAID' | 'POSTPAID';
  fromCache: boolean;
}

@Injectable()
export class OperatorDetectionService {
  constructor(
    private readonly monitor: MonitoringService,
    private readonly cacheService: CacheService,
    private readonly integrations: IntegrationsConfigService,
    private readonly appConfig: AppConfigService,
  ) {}

  protected async requestJson<Body, Response>(input: {
    httpRequestOptions: IHttpRequestOptions<Body>;
  }): Promise<IHttpResponse<Response>> {
    const { httpRequestOptions } = input;

    httpRequestOptions.addHeaders({
      'Content-Type': 'application/json',
      Accept: 'application/json',
    });

    return HttpRequest.execute<Body, Response>(httpRequestOptions);
  }

  async detect(mobileNumber: string): Promise<OperatorDetectionResult> {
    // Basic guard — FE should never call this without a complete number
    if (!/^[6-9]\d{9}$/.test(mobileNumber)) {
      throw new NotValidClientError({
        context: 'Validation Error',
        code: ErrorCodes.INVALID_REQUEST,
        message: 'Provide a valid mobile number to proceed',
      });
    }

    const cacheKey = `operator:${mobileNumber}`;

    const cached = await this.cacheService.getCache<OperatorDetectionResult>(cacheKey);
    if (cached) {
      return { ...cached, fromCache: true };
    }

    const raw = await this.fetchFromProvider(mobileNumber);
    const operatorId = this.normalizeOperatorCode(raw.code);
    const circle = this.normalizeCircle(raw.state);

    const result: OperatorDetectionResult = {
      operatorId,
      operatorName: raw.opearor,
      circle: circle.code,
      circleName: circle.name,
      type: raw.type as 'PREPAID' | 'POSTPAID',
      fromCache: false,
    };

    await this.cacheService.setCache({ key: cacheKey, data: result, expire: TTL_SECONDS });

    return result;
  }

  private normalizeOperatorCode(code: string): string {
    const normalized = OPERATOR_CODE_MAP[code?.toUpperCase()];
    if (!normalized) {
      // Don't throw — log and return raw so UI can still proceed
      return code?.toUpperCase() ?? 'UNKNOWN';
    }
    return normalized;
  }

  private normalizeCircle(state: string): { code: string; name: string } {
    const upper = state?.toUpperCase().trim();
    const code = STATE_TO_CIRCLE[upper] ?? upper.replace(/\s+/g, '_');
    return {
      code,
      name: state,
    };
  }

  /** Never guesses for a real customer: a wrong operator would sell them a plan that doesn't fit their number. */
  private async fetchFromProvider(mobileNumber: string): Promise<OperatorLookupResponse> {
    const { url, key } = this.integrations.operatorLookup;
    if (!url || !key) {
      if (isDevOnlyEnv(this.appConfig.env)) return SAMPLE_LOOKUP;
      this.monitor.error('Operator lookup is not configured (MNP_LOOKUP_API_URL / MNP_LOOKUP_API_KEY)');
      throw this.unavailable();
    }

    const options = new HttpRequestOptions({ method: MethodsEnum.GET, url });
    options.addParams({ number: mobileNumber, api_key: key });
    const response = await this.requestJson<unknown, OperatorLookupResponse>({ httpRequestOptions: options });

    if (!response.success || !response.body?.code || !response.body?.state) {
      // Status only: the error object carries the request URL, and with it the API key and the phone number.
      this.monitor.error('Operator lookup failed', { data: { status: response.status } });
      throw this.unavailable();
    }
    return response.body;
  }

  private unavailable(): ClientError {
    return new ClientError({
      context: OperatorDetectionService.name,
      code: ErrorCodes.SERVICE_UNAVAILABLE,
      httpCode: HttpStatus.SERVICE_UNAVAILABLE,
      public: { message: "We couldn't find the operator for this number. Try again in a moment." },
    });
  }
}
