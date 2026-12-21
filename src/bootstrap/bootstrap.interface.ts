import { NestApplicationOptions, PipeTransform } from '@nestjs/common';
import type { FastifyPluginAsync, FastifyPluginCallback } from 'fastify';
import { FrameworkEnum } from './framework.enum';

/** A Fastify plugin with its options, registered through `app.register` (never Express `app.use`). */
export interface BootstrapPlugin {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly plugin: FastifyPluginCallback<any> | FastifyPluginAsync<any>;
  readonly options?: Record<string, unknown>;
}

export interface IBootstrapOptions {
  readonly framework: FrameworkEnum;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly AppModule: any;
  readonly plugins?: BootstrapPlugin[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly pipes?: PipeTransform<any>[];
  readonly factoryOptions?: NestApplicationOptions;
  /** Fastify body size limit in bytes (Fastify's own default is also 1 MiB). */
  readonly bodyLimit?: number;
  readonly enableWebSockets?: boolean;
  readonly startMicroservices?: boolean;
}
