import { ValidationPipe } from '@nestjs/common';
import { PlatformBootstrap } from 'libs/bootstrap/bootstrap';
import { FrameworkEnum } from 'libs/bootstrap/framework.enum';
import { AppModule } from './app/app.module';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import { GlobalRichExceptionFilter } from '@shared/fliters/GlobalExceptionFilter';

new PlatformBootstrap().run({
  AppModule,
  framework: FrameworkEnum.EXPRESS,
  // startMicroservices: true,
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
  filters: [new GlobalRichExceptionFilter()]
});
