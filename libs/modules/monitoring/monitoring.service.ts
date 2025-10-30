import { Injectable } from '@nestjs/common';
import { ASYNC_STORAGE } from 'src/core/async-storage/async-storage.constants';
import { asyncLocalStorage } from 'src/core/async-storage/async-storage.helper';
import { AppLogger } from '../app-logger';
import { IMonitoringErrorPayload, IMonitoringPayload } from './interfaces/monitoring-payload.interface';
import { IMonitoringService } from './interfaces/monitoring-service.interface';

@Injectable()
export class MonitoringService implements IMonitoringService {
  constructor(private readonly logger: AppLogger) {}

  private getRequestContext(): Record<string, any> {
    const store = asyncLocalStorage.getStore();
    if (!store) return {};

    const asyncStorageData = store.get(ASYNC_STORAGE);
    if (!asyncStorageData) return {};

    return {
      requestId: asyncStorageData.requestId,
      action: asyncStorageData.action,
      deviceType: asyncStorageData.deviceType,
      os: asyncStorageData.os,
      browser: asyncStorageData.browser,
      country: asyncStorageData.country,
      ip: asyncStorageData.ip,
    };
  }

  public info(message: string, payload?: IMonitoringPayload): void {
    this.logger.info(message, payload);
  }

  public debug(message: string, payload?: IMonitoringPayload): void {
    this.logger.debug(message, payload);
  }

  public trace(message: string, payload?: IMonitoringPayload): void {
    this.logger.trace(message, payload);
  }

  public warn(message: string, payload?: IMonitoringPayload): void {
    this.logger.warn(message, payload);
  }

  public error(message: string, payload?: IMonitoringErrorPayload): void {
    this.logger.error(message, payload);
  }

  public fatal(message: string, payload?: IMonitoringErrorPayload): void {
    this.logger.fatal(message, payload);
  }

  public verbose(message: string, payload?: IMonitoringPayload): void {
    this.logger.verbose(message, payload);
  }

  log(level: string, message: string, context: Record<string, any> = {}) {
    const requestContext = this.getRequestContext();
    const logData = { ...requestContext, ...context };

    switch (level) {
      case 'info':
        this.logger.info(message, logData);
        break;
      case 'warn':
        this.logger.warn(message, logData);
        break;
      case 'error':
        this.logger.error(message, logData);
        break;
      case 'debug':
        this.logger.debug(message, logData);
        break;
      case 'verbose':
        this.logger.verbose(message, logData);
        break;

      //TODO: implement the rest
    }
  }
}
