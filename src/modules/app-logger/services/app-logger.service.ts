import { LoggerService as CommonLoggerService, Injectable } from '@nestjs/common';

import { getAppConfigFromEnv } from 'src/configuration/app';
import { getLoggerConfigFromEnv } from 'src/configuration/logger';
import { ILoggerServiceConfig } from '../app-logger.interfaces';
import { convertToPlainObject, removeSensitiveData } from '../helpers/helpers';
import { IAppLogger, ILoggerErrorPayload, ILoggerPayload } from '../interfaces/logger.interface';
import { sensitiveKeys } from '../sensitive-fields';
import { AbstractLogger } from './abstract-logger.service';
import { buildInternalLogger } from './internal-logger.service';

@Injectable()
export class AppLogger extends AbstractLogger implements IAppLogger {
  private readonly maxDepth: number;

  constructor(baseLogger, config: ILoggerServiceConfig) {
    super(baseLogger, config);
    this.maxDepth = config.maxDepth;
  }

  /**
   * NestJs common logger interface decoration
   *
   * @returns standard interface for NESTjs logger
   */
  public get CommonLoggerInterface(): CommonLoggerService {
    return {
      error: (message: string, payload?: ILoggerErrorPayload): void => {
        this.error(message, payload);
      },
      log: (message: string, payload?: ILoggerPayload): void => {
        this.info(message, payload);
      },
      warn: (message: string, payload?: ILoggerErrorPayload): void => {
        this.warn(message, payload);
      },
      debug: (message: string, payload?: ILoggerPayload): void => {
        this.debug(message, payload);
      },
      verbose: (message: string, payload?: ILoggerPayload): void => {
        this.trace(message, payload);
      },
    } as CommonLoggerService;
  }

  public info(message: string, payload?: ILoggerPayload): void {
    this.logger.info(this.formatPayload(message, payload));
  }

  public debug(message: string, payload?: ILoggerPayload): void {
    this.logger.debug(this.formatPayload(message, payload));
  }

  public trace(message: string, payload?: ILoggerPayload): void {
    this.logger.trace(this.formatPayload(message, payload));
  }

  public warn(message: string, payload?: ILoggerPayload): void {
    this.logger.warn(this.formatPayload(message, payload));
  }

  public error(message: string, payload?: ILoggerErrorPayload): void {
    this.logger.error(this.formatPayload(message, payload));
  }

  public fatal(message: string, payload?: ILoggerErrorPayload): void {
    this.logger.fatal(this.formatPayload(message, payload));
  }

  public verbose(message: string, payload?: ILoggerPayload): void {
    this.logger.debug(this.formatPayload(message, payload));
  }

  private isStackTrace(errorString: string): boolean {
    if (!errorString || typeof errorString !== 'string') return false;

    const lines = errorString.split('\n');

    // Ensure the first line contains a valid error type (e.g., TypeError, ReferenceError)
    const firstLineRegex = /^[a-zA-Z]*Error: .+/;
    if (!firstLineRegex.test(lines[0])) {
      return false;
    }

    // Ensure at least one subsequent line matches the stack trace format
    const stackLineRegex = /^\s*at\s.+\(.+\)$/;
    return lines.slice(1).some((line) => stackLineRegex.test(line));
  }

  private preparePayload(message: string, payload?: ILoggerErrorPayload): [any, string?, unknown?, unknown?] {
    const highOrderLogs = {
      context: payload?.context,
      timeSpend: payload?.timeSpend,
    };

    if (!payload?.data && !payload?.error) {
      if (this.isStackTrace(payload as any)) {
        return [highOrderLogs, `${message}, error: %j`, payload];
      }

      return [highOrderLogs, message];
    }

    if (!payload?.error) {
      const payloadData = removeSensitiveData(payload.data, sensitiveKeys, this.maxDepth);

      return [highOrderLogs, `${message}, payload: %j`, payloadData];
    }

    if (!payload?.data) {
      if (payload.error instanceof Error) {
        const err = convertToPlainObject(payload.error);

        const payloadData = removeSensitiveData(err, sensitiveKeys, this.maxDepth);
        return [highOrderLogs, `${message}, error: %j`, payloadData];
      }

      const payloadData = removeSensitiveData(payload.error, sensitiveKeys, this.maxDepth);
      return [highOrderLogs, `${message}, error: %j`, payloadData];
    }

    const payloadData = removeSensitiveData(payload.data, sensitiveKeys, this.maxDepth);
    let errorData;

    if (payload.error instanceof Error) {
      const err = convertToPlainObject(payload.error);

      errorData = removeSensitiveData(err, sensitiveKeys, this.maxDepth);
    } else {
      errorData = removeSensitiveData(payload.error, sensitiveKeys, this.maxDepth);
    }

    return [highOrderLogs, `${message}, payload: %j, error: %j`, payloadData, errorData];
  }

  private formatPayload(message: string, payload?: ILoggerErrorPayload): object {
    const prepared = this.preparePayload(message, payload);
    const [highOrderLogs, template, ...args] = prepared;
    let formattedMessage = template || message;
    if (args.length) {
      // Replace %j with JSON stringified args
      let i = 0;
      formattedMessage = formattedMessage.replace(/%j/g, () => {
        const arg = args[i++];
        try {
          return JSON.stringify(arg);
        } catch {
          return '[Circular]';
        }
      });
    }
    return {
      ...highOrderLogs,
      message: formattedMessage,
    };
  }
}

export function buildStartupLogger() {
  const config = getLoggerConfigFromEnv();
  const appConfig = getAppConfigFromEnv();

  const internalLogger = buildInternalLogger({
    ...config,
    isProd: appConfig.env === 'production',
  });
  return new AppLogger(internalLogger, {
    level: config.appLogLevel,
    maxDepth: config.appMaxDepth,
  });
}
