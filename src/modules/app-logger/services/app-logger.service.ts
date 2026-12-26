import { LoggerService as CommonLoggerService, Injectable } from '@nestjs/common';
import { ILoggerServiceConfig } from '../app-logger.interfaces';
import { convertToPlainObject, removeSensitiveData } from '../helpers/helpers';
import { IAppLogger, ILoggerErrorPayload, ILoggerPayload } from '../interfaces/logger.interface';
import { sensitiveKeys } from '../sensitive-fields';
import { AbstractLogger } from './abstract-logger.service';
import { buildInternalLogger } from './internal-logger.service';
import { getLoggerConfigFromEnv } from '@configuration/logger';
import { getAppConfigFromEnv } from '@configuration/app';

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
      error: (message: unknown, ...params: unknown[]): void => {
        const [text, payload] = this.fromNestCall(message, params);
        this.error(text, payload);
      },
      log: (message: unknown, ...params: unknown[]): void => {
        const [text, payload] = this.fromNestCall(message, params);
        this.info(text, payload);
      },
      warn: (message: unknown, ...params: unknown[]): void => {
        const [text, payload] = this.fromNestCall(message, params);
        this.warn(text, payload);
      },
      debug: (message: unknown, ...params: unknown[]): void => {
        const [text, payload] = this.fromNestCall(message, params);
        this.debug(text, payload);
      },
      verbose: (message: unknown, ...params: unknown[]): void => {
        const [text, payload] = this.fromNestCall(message, params);
        this.trace(text, payload);
      },
    } as CommonLoggerService;
  }

  /**
   * Nest's `Logger` calls `error(message, stack?, context?)` and `log(message, context?)`, where
   * `message` may be an Error or an object, and where our own code passes an ILoggerPayload.
   * Passing an Error straight through used to print `"message":{}` and lose the context, hiding
   * cron and framework failures (M12.12). Turn every shape into text plus a payload.
   */
  private fromNestCall(message: unknown, params: unknown[]): [string, ILoggerErrorPayload | undefined] {
    // Our own call style: (message, { context, data, error }).
    if (params.length === 1 && params[0] && typeof params[0] === 'object' && !(params[0] instanceof Error)) {
      return [this.messageText(message), this.withErrorFrom(message, params[0] as ILoggerErrorPayload)];
    }

    let context: string | undefined;
    let stack: string | undefined;
    for (const param of params) {
      if (typeof param !== 'string') continue;
      if (this.isStackTrace(param) || param.includes('\n    at ')) stack = param;
      else context = param; // Nest puts the context last
    }

    const error = message instanceof Error ? message : stack ? { stack } : undefined;
    if (!context && !error) return [this.messageText(message), undefined];
    return [this.messageText(message), { context, ...(error && { error }) }];
  }

  private withErrorFrom(message: unknown, payload: ILoggerErrorPayload): ILoggerErrorPayload {
    return message instanceof Error && !payload.error ? { ...payload, error: message } : payload;
  }

  private messageText(message: unknown): string {
    if (typeof message === 'string') return message;
    if (message instanceof Error) return `${message.name}: ${message.message}`;
    try {
      return JSON.stringify(removeSensitiveData(message, sensitiveKeys, this.maxDepth));
    } catch {
      return String(message);
    }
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
