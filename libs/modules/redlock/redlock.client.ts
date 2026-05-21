import { OnApplicationShutdown } from '@nestjs/common';
import * as Redis from 'ioredis';
import Redlock, { Lock } from 'redlock';
import { RedlockClientModuleOptions } from './redlock-client.interface';

export class RedlockClient implements OnApplicationShutdown {
  private readonly redlock: Redlock;

  constructor(clientOptions: RedlockClientModuleOptions) {
    const { redisClients, redisConfigs, options } = clientOptions;

    if (redisClients && redisClients.length > 0) {
      this.redlock = new Redlock(redisClients as any, options);

      return;
    }

    if (redisConfigs && redisConfigs.length > 0) {
      const clients = redisConfigs.map((config) => new Redis.default(config));
      this.redlock = new Redlock(clients as any, options);
      return;
    }

    throw new Error('RedlockClient requires at least one Redis client or configuration');
  }

  async onApplicationShutdown(): Promise<void> {
    await this.redlock.quit();
  }

  /*
   * @param resource - one or more resources to lock
   * @param ttl - how long to keep the lock (milliseconds)
   */
  async lock(resource: string | string[], ttl: number): Promise<Lock> {
    const resources = Array.isArray(resource) ? resource : [resource];
    return await this.redlock.acquire(resources, ttl);
  }

  public async unlock(locker: Lock): Promise<void> {
    if (locker && locker.expiration > Date.now()) {
      await this.redlock.release(locker);
    }
  }

  async using<T>(resource: string | string[], ttl: number, fn: () => Promise<T>): Promise<T> {
    const lock = await this.lock(resource, ttl);
    try {
      return await fn();
    } finally {
      await this.unlock(lock);
    }
  }
}
