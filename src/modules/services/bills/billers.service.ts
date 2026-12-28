import { Biller } from '@modules/database/entities/biller.entity';
import { ProviderFactory } from '@modules/provider/provider.factory';
import { MonitoringService } from '@monitoring';
import { HttpStatus, Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { ErrorCodes } from '@shared/constants/error-codes';
import { ClientError } from '@shared/errors/client/client.error';
import { EntityManager, In, Repository } from 'typeorm';

/** Bills that were looked at and not paid. They hold personal details, so they aren't kept. */
const UNPAID_QUOTE_DAYS = 7;

/**
 * The companies bills can be paid to, copied from the providers once a day and served from our own database.
 * Every instance may sync at the same time: the upsert is keyed by (providerCode, code), so the result is the same.
 */
@Injectable()
export class BillersService implements OnApplicationBootstrap {
  constructor(
    @InjectRepository(Biller) private readonly repo: Repository<Biller>,
    private readonly providers: ProviderFactory,
    private readonly monitor: MonitoringService,
  ) {}

  /** A new provider's list is there right after the first start, without waiting for the night. */
  async onApplicationBootstrap(): Promise<void> {
    await this.syncAll();
  }

  @Cron('30 2 * * *', { name: 'billers-daily-sync', timeZone: 'Asia/Kolkata' })
  async syncAll(): Promise<void> {
    for (const provider of this.providers.billProviders()) {
      try {
        const count = await this.sync(provider.getId(), await provider.listBillers());
        this.monitor.info(`Biller list of ${provider.getId()} updated: ${count} billers`);
      } catch (error) {
        // The last good list stays in use.
        this.monitor.error(`Updating the biller list of ${provider.getId()} failed`, {
          context: BillersService.name,
          error,
        });
      }
    }
  }

  @Cron('45 2 * * *', { name: 'bill-quotes-cleanup', timeZone: 'Asia/Kolkata' })
  async deleteUnpaidQuotes(): Promise<void> {
    try {
      await this.repo.manager.query(
        `DELETE FROM bill_quotes q WHERE q."createdAt" < now() - make_interval(days => $1)
            AND NOT EXISTS (SELECT 1 FROM service_orders o WHERE o."billQuoteId" = q.id)`,
        [UNPAID_QUOTE_DAYS],
      );
    } catch (error) {
      this.monitor.error('Deleting old bill quotes failed', { context: BillersService.name, error });
    }
  }

  private async sync(
    providerCode: string,
    listings: Pick<Biller, 'code' | 'name' | 'category' | 'region' | 'fields' | 'amountMode'>[],
  ): Promise<number> {
    // An empty list is far more likely to be a provider fault than every biller leaving at once.
    if (!listings.length) throw new Error('The provider sent an empty list');
    await this.repo.manager.transaction(async (m) => {
      await m
        .createQueryBuilder()
        .insert()
        .into(Biller)
        .values(listings.map((listing) => ({ ...listing, providerCode, isOffered: true })) as never)
        // Not isActive: that is the staff's switch.
        .orUpdate(['name', 'category', 'region', 'fields', 'amountMode', 'isOffered'], ['providerCode', 'code'])
        .execute();
      await m.query(
        `UPDATE billers SET "isOffered" = false WHERE "providerCode" = $1 AND "isOffered" AND NOT (code = ANY($2))`,
        [providerCode, listings.map((l) => l.code)],
      );
    });
    return listings.length;
  }

  /** What the app may show. A biller of a provider this server doesn't have can't be paid, so it isn't listed. */
  listForSale(category: string): Promise<Biller[]> {
    const providerCode = In(this.providers.billProviders().map((p) => p.getId()));
    return this.repo.find({
      where: { category, isActive: true, isOffered: true, providerCode },
      order: { name: 'ASC' },
    });
  }

  async getForSale(id: string, category: string): Promise<Biller> {
    const biller = (await this.listForSale(category)).find((b) => b.id === id);
    if (biller) return biller;
    throw new ClientError({
      context: BillersService.name,
      code: ErrorCodes.BILLER_UNAVAILABLE,
      httpCode: HttpStatus.CONFLICT,
      public: { message: 'This company is not available right now. You have not been charged.' },
    });
  }

  /** CMS list, switched-off billers included. */
  listAll(category?: string): Promise<Biller[]> {
    return this.repo.find({ where: category ? { category } : {}, order: { category: 'ASC', name: 'ASC' } });
  }

  async setActive(id: string, isActive: boolean, m: EntityManager): Promise<{ before: Biller; after: Biller } | null> {
    const before = await m.findOneBy(Biller, { id });
    if (!before) return null;
    await m.update(Biller, { id }, { isActive });
    return { before, after: { ...before, isActive } };
  }
}
