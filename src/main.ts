import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import { AsyncSessionInterceptor } from '@shared/interceptors/async-session.interceptors';
import { AppModule } from './app.module';
import { AppConfigService } from './configuration/app';
import { AppLogger, buildStartupLogger } from './modules/app-logger';
import { MonitoringService } from './modules/monitoring';

async function bootstrap() {
  const logger: AppLogger = buildStartupLogger();
  const app: INestApplication = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: logger.CommonLoggerInterface,
    rawBody: true, // Enable rawBody for webhook signature verification
  });
  app.enableCors({
    origin: true,
    credentials: true,
  });

  app.enableShutdownHooks();
  const appConfig: AppConfigService = app.get(AppConfigService);
  const monitor: MonitoringService = app.get(MonitoringService);

  monitor.info('App Conifgs', { data: appConfig });

  // Simple interceptor setup - just the essential session interceptor
  app.useGlobalInterceptors(new AsyncSessionInterceptor(monitor));
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      exceptionFactory: (errors) => {
        throw new NotValidClientError({
          context: ValidationPipe.name,
          message: 'Data is not valid.',
          publicErrors: errors,
        });
      },
    }),
  );

  await app.listen(appConfig.port, () => monitor.info(`Server is listening on port: ${appConfig.port}`));
}
bootstrap();
