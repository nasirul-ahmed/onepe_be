import { AppConfigService } from '@configuration/app';
import { RedisClientConfigService } from '@configuration/redis-client';
import { AppLogger, buildStartupLogger } from '@logger';
import { MonitoringService } from '@monitoring';
import { NestApplicationOptions } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { MicroserviceOptions, Transport } from '@nestjs/microservices';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { CatchAll } from '@shared/decorators/catch.decorator';
import type { RawServerDefault } from 'fastify';
import { parse as parseQueryString } from 'querystring';
import { IBootstrapOptions } from './bootstrap.interface';
import { FrameworkEnum } from './framework.enum';

const DEFAULT_BODY_LIMIT = 1_048_576;

export class PlatformBootstrap {
  @CatchAll((err) => {
    console.error(err);

    process.exit(1);
  })
  public async run(options: IBootstrapOptions): Promise<void> {
    const framework = this?.[options.framework];

    if (!framework) {
      throw new Error(`Bootstrap for ${options.framework} not implemented`);
    }

    const logger: AppLogger = buildStartupLogger();

    const app: NestFastifyApplication = await framework.call(this, options.AppModule, logger, options);

    app.enableShutdownHooks();

    const appConfig: AppConfigService = app.get(AppConfigService);
    const monitor: MonitoringService = app.get(MonitoringService);

    this.registerBodyParsers(app);

    if (options.startMicroservices) {
      const redisClientConfig: RedisClientConfigService = app.get(RedisClientConfigService);

      // we are using redis based microservices for all our services, so we can directly connect to it without checking the framework type
      app.connectMicroservice<MicroserviceOptions>({ transport: Transport.REDIS, options: redisClientConfig.redis });

      await app.startAllMicroservices();
    }

    if (options.enableWebSockets) {
      // const redisConfigService = app.get(RedisClientConfigService);
      // app.useWebSocketAdapter(new RedisIoAdapter(app, redisConfigService));
    }

    app.enableCors({ credentials: true, origin: true });

    for (const { plugin, options: pluginOptions } of options.plugins ?? []) {
      await app.register(plugin, pluginOptions);
    }

    options?.pipes?.forEach((pipe) => app.useGlobalPipes(pipe));

    // Fastify binds to 127.0.0.1 by default, which is unreachable from outside a container.
    await app.listen(appConfig.port, '0.0.0.0');
    monitor.info(`Server is listening on port: ${appConfig.port}`);
  }

  /**
   * Replaces Nest's default JSON and urlencoded parsers (registering any parser makes Nest skip its
   * own, so both are registered here). Differences from Nest's defaults:
   * - An empty body with `Content-Type: application/json` parses as `{}`, as Express did. Clients
   *   send that header on body-less POSTs (logout, refresh); Fastify's default rejects them.
   * - `rawBody` (NestApplicationOptions) is still captured by Nest's wrapper for webhook signatures.
   * Errors raised here (malformed JSON, body too large) reach GlobalRichExceptionFilter, because Nest
   * installs its own Fastify error handler at init.
   */
  private registerBodyParsers(app: NestFastifyApplication): void {
    const fastify = app.getHttpAdapter().getInstance();
    const { bodyLimit, onProtoPoisoning, onConstructorPoisoning } = fastify.initialConfig;
    const defaultJsonParser = fastify.getDefaultJsonParser(
      onProtoPoisoning ?? 'error',
      onConstructorPoisoning ?? 'error',
    );

    app.useBodyParser<RawServerDefault>('application/json', { bodyLimit }, (request, body, done) => {
      if (body.length === 0) {
        done(null, {});
        return;
      }
      defaultJsonParser(request, body.toString('utf8'), done);
    });

    app.useBodyParser('application/x-www-form-urlencoded', { bodyLimit }, (_request, body, done) => {
      done(null, parseQueryString(body.toString()));
    });
  }

  private async [FrameworkEnum.FASTIFY](
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    module: any,
    logger: AppLogger,
    options: IBootstrapOptions,
  ): Promise<NestFastifyApplication> {
    const factoryOptions: NestApplicationOptions = {
      logger: logger.CommonLoggerInterface,
      ...(options.factoryOptions || {}),
    };

    // logger: false — pino via MonitoringService is the app logger; Fastify's own logger stays off.
    const adapter = new FastifyAdapter({ bodyLimit: options.bodyLimit ?? DEFAULT_BODY_LIMIT, logger: false });

    return NestFactory.create<NestFastifyApplication>(module, adapter, factoryOptions);
  }
}
