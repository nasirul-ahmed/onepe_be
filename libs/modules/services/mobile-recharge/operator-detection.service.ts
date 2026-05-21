import { CacheService } from '@modules/cache/cache.service';
import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { ErrorCodes, OPERATOR_CODE_MAP, STATE_TO_CIRCLE } from '@shared/constants';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import { HttpRequest, HttpRequestOptions, IHttpRequestOptions, IHttpResponse, MethodsEnum } from 'libs/http-request';

const TTL_SECONDS = 0; //60 * 60 * 24 * 30; // 30 days — operator rarely changes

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

    console.log({ raw });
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

  private async fetchFromProvider(mobileNumber: string): Promise<any> {
    return {
      status: 'success',
      result: 0,
      state: 'MADHYA PRADESH',
      state_id: 18,
      circleId: 18,
      operatorId: 304,
      opearor: 'Jio Prepaid',
      code: 'RJP',
      type: 'PREPAID',
    };
    try {
      const options = new HttpRequestOptions({
        method: MethodsEnum.GET,
        url: process.env.MNP_LOOKUP_API_URL,
      });
      options.addParams({ number: mobileNumber, api_key: process.env.MNP_LOOKUP_API_KEY });

      const res = await this.requestJson<any, any>({ httpRequestOptions: options });

      //   if (!res) {
      //     throw new NotValidServerError({
      //       context: OperatorDetectionService.name,
      //       code: ErrorCodes.INTERNAL_SERVER_ERROR,
      //       message: `Operator API returned non-success: ${JSON.stringify(res.body)}`,
      //     });
      //   }

      return res.body;
    } catch (err) {
      this.monitor.error(`Error fetching operator details for ${mobileNumber}`, {
        error: err,
      });
      // return {
      //   "circleId": 18,
      //   "operatorId": 304
      //   code: 'RJP',
      //   opearor: 'Jio Prepaid',
      //   state: 'ASSAM',
      //   type: 'PREPAID',
      // };

      return {
        status: 'success',
        result: 0,
        state: 'MADHYA PRADESH',
        state_id: 18,
        circleId: 18,
        operatorId: 304,
        opearor: 'Jio Prepaid',
        code: 'RJP',
        type: 'PREPAID',
      };
    }
  }
}
