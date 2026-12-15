import { ValidationPipe } from '@nestjs/common';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import { GlobalRichExceptionFilter } from '@shared/fliters/GlobalExceptionFilter';
import cookieParser from 'cookie-parser';
import { PlatformBootstrap } from '@bootstrap/bootstrap';
import { FrameworkEnum } from '@bootstrap/framework.enum';
import { AppModule } from './app.module';

new PlatformBootstrap().run({
  AppModule,
  framework: FrameworkEnum.EXPRESS,
  factoryOptions: {
    rawBody: true,
  },
  middlewares: [cookieParser()],
  pipes: [
    new ValidationPipe({
      transform: true,
      exceptionFactory: (errors) =>
        new NotValidClientError({
          context: ValidationPipe.name,
          message: 'Data is not valid.',
          publicErrors: errors,
        }),
    }),
  ],
  filters: [new GlobalRichExceptionFilter()],
});
