import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
import { BaseRichError } from '@shared/errors/rich-error.base';

@Catch()
export class GlobalRichExceptionFilter implements ExceptionFilter {
  catch(exception: any, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse();

    // ✅ Handle your custom errors
    if (exception instanceof BaseRichError) {
      return response.status(exception.httpCode).json({
        code: exception.code,
        message: exception.message,
        ...(exception.public ? exception.public : {}),
      });
    }

    // ✅ Pass through native HttpException
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      return response.status(status).json(body);
    }

    // ❌ Fallback for unknown errors
    return response.status(500).json({
      code: 5000,
      message: 'Internal Server Error',
    });
  }
}
