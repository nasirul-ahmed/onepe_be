import { ASYNC_STORAGE, asyncLocalStorage, IAsyncStorageData, TransportTypeEnum } from '@core/async-storage';
import { REQUEST_ID_HEADER } from '@logger';
import { MonitoringService } from '@monitoring';
import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { generateDeviceFingerprint } from '@shared/helpers/device-fingerprint';
import { generateUUid } from '@shared/helpers/utils';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';
import UAParser from 'ua-parser-js';

const ignorePaths = ['/health', '/metrics'];

/** Node types a repeated header as string[]; use the first value. */
const firstHeader = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

/**
 * Builds the per-request async-storage context (request id, device info, fingerprint) and writes
 * ONE summary log line per request when the response finishes. Request bodies and query strings
 * are never logged: they carry OTPs, phone numbers and payment data.
 */
@Injectable()
export class AsyncSessionInterceptor implements NestInterceptor {
  constructor(private readonly monitor: MonitoringService) {}

  private parseUserAgent(userAgent: string): {
    deviceType: string;
    os: string;
    browser: string;
    platform: string;
  } {
    const parser = new UAParser(userAgent);
    const result = parser.getResult();

    return {
      deviceType: result.device.type || 'desktop',
      os: result.os.name || 'unknown',
      browser: result.browser.name || 'unknown',
      platform: result.device.vendor || 'unknown',
    };
  }

  private getClientIp(request: FastifyRequest): string {
    return firstHeader(request.headers['x-forwarded-for']) || request.ip || request.socket?.remoteAddress || 'unknown';
  }

  private getMeta(context: ExecutionContext): {
    meta?: IAsyncStorageData;
    ignore: boolean;
  } {
    const req = context.switchToHttp().getRequest<FastifyRequest>();
    const res = context.switchToHttp().getResponse<FastifyReply>();

    if (ignorePaths.includes(req?.url)) {
      return { ignore: true };
    }

    const requestId = firstHeader(req.headers[REQUEST_ID_HEADER]) || generateUUid();
    const action = req?.url?.split('?')?.[0];
    const kind = req?.method;
    const country = firstHeader(req.headers['cf-ipcountry']) || 'unknown';

    const userAgentString = req?.headers?.['user-agent'];
    const { deviceType, os, browser, platform } = this.parseUserAgent(userAgentString);

    const ip = this.getClientIp(req);
    const source = req?.headers?.['origin'] || req?.headers?.['referer'] || 'unknown';

    res.header(REQUEST_ID_HEADER, requestId);

    const meta: IAsyncStorageData = {
      requestId,
      action,
      transport: TransportTypeEnum.HTTP,
      kind,
      country,
      browser,
      deviceType,
      os,
      platform,
      source,
      userAgent: userAgentString,
      ip,
    };

    meta.fingerprint = (req.headers['x-device-fingerprint'] as string) || generateDeviceFingerprint(meta);

    return {
      meta,
      ignore: false,
    };
  }

  public intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const { meta, ignore } = this.getMeta(context);

    if (ignore) {
      return next.handle();
    }

    const req = context.switchToHttp().getRequest<FastifyRequest>();
    const res = context.switchToHttp().getResponse<FastifyReply>();
    const startedAt = Date.now();

    // 'finish' fires after the exception filter has written the response, so status and
    // duration are the real ones the client saw.
    const rawResponse = res.raw;
    rawResponse.once('finish', () => {
      this.monitor.info('request completed', {
        context: this.constructor.name,
        timeSpend: Date.now() - startedAt,
        data: {
          requestId: meta.requestId,
          method: meta.kind,
          route: req.routeOptions?.url ?? meta.action,
          status: rawResponse.statusCode,
          userId: req.user?.id,
        },
      });
    });

    const store = new Map<string, IAsyncStorageData>();
    store.set(ASYNC_STORAGE, meta);

    return asyncLocalStorage.run(store, () =>
      next.handle().pipe(
        catchError((err) => {
          this.monitor.error(`Request failed: ${err?.message}`, {
            context: this.constructor.name,
            timeSpend: Date.now() - startedAt,
            data: { requestId: meta.requestId, method: meta.kind, path: meta.action, code: err?.code },
          });
          return throwError(() => err);
        }),
      ),
    );
  }
}
