import { MonitoringService } from '@monitoring';
import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Injectable } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants/error-codes';
import { BaseRichError } from '@shared/errors/rich-error.base';
import type { FastifyReply, FastifyRequest } from 'fastify';

/**
 * The single error-shape authority for errors thrown inside Nest (guards, pipes, handlers).
 * Registered as APP_FILTER in AppModule so it can log through MonitoringService.
 * Nest installs its own Fastify error handler, so Fastify's errors (body too large, unsupported media
 * type, malformed body) arrive here too.
 */
@Catch()
@Injectable()
export class GlobalRichExceptionFilter implements ExceptionFilter {
  constructor(private readonly monitor: MonitoringService) {}

  catch(exception: unknown, host: ArgumentsHost): FastifyReply {
    const ctx = host.switchToHttp();
    const reply = ctx.getResponse<FastifyReply>();

    if (exception instanceof BaseRichError) {
      if (exception.httpCode >= 500) this.logServerError(exception, ctx.getRequest<FastifyRequest>());

      return reply.status(exception.httpCode).send({
        code: exception.code,
        message: exception.message,
        ...(exception.public ? exception.public : {}),
      });
    }

    if (exception instanceof HttpException) {
      return reply.status(exception.getStatus()).send(exception.getResponse());
    }

    // Fastify client errors (FST_ERR_CTP_BODY_TOO_LARGE 413, FST_ERR_CTP_INVALID_MEDIA_TYPE 415, ...).
    const fastifyStatus = getClientErrorStatus(exception);
    if (fastifyStatus) {
      return reply
        .status(fastifyStatus)
        .send({ code: ErrorCodes.INVALID_REQUEST, message: (exception as Error).message });
    }

    // Unknown error: the client gets a generic body, the log gets the detail (todo #24).
    this.logServerError(exception, ctx.getRequest<FastifyRequest>());

    return reply.status(500).send({
      code: 5000,
      message: 'Internal Server Error',
    });
  }

  private logServerError(exception: unknown, request: FastifyRequest | undefined): void {
    const message = exception instanceof Error ? exception.message : String(exception);

    this.monitor.error(`Unhandled error: ${message}`, {
      context: GlobalRichExceptionFilter.name,
      error: exception instanceof Error ? exception.stack : exception,
      data: { method: request?.method, path: request?.url?.split('?')[0] },
    });
  }
}

/** A 4xx `statusCode` on an Error, as Fastify sets on its own errors; otherwise undefined. */
function getClientErrorStatus(exception: unknown): number | undefined {
  if (!(exception instanceof Error) || !('statusCode' in exception)) return undefined;
  const { statusCode } = exception as { statusCode: unknown };
  return typeof statusCode === 'number' && statusCode >= 400 && statusCode < 500 ? statusCode : undefined;
}
