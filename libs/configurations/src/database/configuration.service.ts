import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IMongoConnectionOptions } from '@shared/interfaces/IMongoConnectionOptions';
import { IPostgresConnectionOptions } from '@shared/interfaces/IPostgesConnectionOptions';

/**
 * Service dealing with MongoDB and Postgres database config based operations.
 *
 * @class
 */
@Injectable()
export class DatabaseConfigService {
  constructor(private readonly configService: ConfigService) {}

  get mongodb(): IMongoConnectionOptions {
    return this.configService.get<IMongoConnectionOptions>('database.mongodb');
  }

  get postgres(): IPostgresConnectionOptions {
    return this.configService.get<IPostgresConnectionOptions>('database.postgres');
  }

}
