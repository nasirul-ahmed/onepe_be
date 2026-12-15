import { REQUEST_ID_HEADER } from '@logger';
import { MonitoringService } from '@monitoring';
import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { generateDeviceFingerprint } from '@shared/helpers/device-fingerprint';
import { generateUUid } from '@shared/helpers/utils';
import { ASYNC_STORAGE, asyncLocalStorage, IAsyncStorageData, TransportTypeEnum } from '@core/async-storage';
import { Observable, throwError } from 'rxjs';
import { catchError, tap } from 'rxjs/operators';
import UAParser from 'ua-parser-js';

const ignorePaths = ['/health', '/metrics'];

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

  private getClientIp(request: any): string {
    return (
      request.headers['x-forwarded-for'] ||
      request.connection.remoteAddress ||
      request.socket.remoteAddress ||
      request.connection.socket?.remoteAddress ||
      'unknown'
    );
  }

  private getMeta(context: ExecutionContext): {
    meta?: IAsyncStorageData;
    ignore: boolean;
  } {
    const req = context.switchToHttp().getRequest();
    const res = context.switchToHttp().getResponse();

    if (ignorePaths.includes(req?.url)) {
      return { ignore: true };
    }

    const requestId = req?.headers?.[REQUEST_ID_HEADER] || generateUUid();
    const action = req?.url?.split('?')?.[0];
    const variables = { body: req?.body, query: req?.query };
    const kind = req?.method;
    const country = req?.geo?.requestCountry || req?.headers?.['cf-ipcountry'] || 'unknown';

    const userAgentString = req?.headers?.['user-agent'];
    const { deviceType, os, browser, platform } = this.parseUserAgent(userAgentString);

    const ip = this.getClientIp(req);
    const source = req?.headers?.['origin'] || req?.headers?.['referer'] || 'unknown';

    res?.setHeader(REQUEST_ID_HEADER, requestId);

    const meta: IAsyncStorageData = {
      requestId,
      action,
      variables,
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

    const now = Date.now();
    const store = new Map<string, IAsyncStorageData>();
    store.set(ASYNC_STORAGE, meta);

    return asyncLocalStorage.run(store, () => {
      this.monitor.info('START processing incoming request', {
        context: this.constructor.name,
        data: { startedAt: now, meta },
      });

      return next.handle().pipe(
        tap(() => {
          const endAt = Date.now();
          this.monitor.info('END processing incoming request', {
            context: this.constructor.name,
            timeSpend: endAt - now,
            data: { startedAt: now, endAt, meta },
          });
        }),
        catchError((err) => {
          const endAt = Date.now();
          this.monitor.error(`Exception handled in global interceptor, message: ${err?.message}`, {
            context: this.constructor.name,
            timeSpend: endAt - now,
            data: { startedAt: now, endAt, meta },
            error: err,
          });
          return throwError(() => err);
        }),
      );
    });
  }
}
