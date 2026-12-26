import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IPostgresConnectionOptions } from '@shared/interfaces/IPostgesConnectionOptions';

/**
 * Service dealing with Postgres database config based operations.
 *
 * @class
 */
@Injectable()
export class DatabaseConfigService {
  constructor(private readonly configService: ConfigService) {}

  get postgres(): IPostgresConnectionOptions {
    return this.configService.get<IPostgresConnectionOptions>('database.postgres');
  }
}
