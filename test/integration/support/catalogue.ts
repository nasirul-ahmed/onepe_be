import { AppService } from '@modules/database/entities/app-service';
import { Biller } from '@modules/database/entities/biller.entity';
import { RewardCampaign, RewardTrigger } from '@modules/database/entities/reward-campaign.entity';
import { RewardPrize } from '@modules/database/entities/reward-prize.entity';
import { RewardAccountService } from '@modules/reward-account/reward-account.service';
import { BillersService } from '@modules/services/bills/billers.service';
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { dataSourceOf } from './db';

/** The services and billers that truncating the tables removed. */
export async function seedBillServices(app: INestApplication): Promise<void> {
  const services = dataSourceOf(app).getRepository(AppService);
  await services.save(
    ['electricity', 'dth', 'credit-card', 'insurance'].map((slug) =>
      services.create({
        slug,
        name: slug,
        type: 'bill',
        category: 'bill',
        screen: 'bill_payment',
        billerCategory: slug,
      } as Partial<AppService>),
    ),
  );
  await app.get(BillersService).syncAll();
}

export const billerByCode = (app: INestApplication, code: string): Promise<Biller> =>
  dataSourceOf(app).getRepository(Biller).findOneByOrFail({ code });

/** Puts money in the rewards account as an approved request would. */
export async function fundRewardAccount(app: INestApplication, amountPaise: number): Promise<void> {
  const id = randomUUID();
  await dataSourceOf(app).transaction((m) =>
    app.get(RewardAccountService).addMoney(m, { moneyActionId: id, amountPaise, bankReference: id, note: 'test' }),
  );
}

/** Generous limits and a filled rewards account; each test tightens the one it is about. */
export async function seedCampaign(
  app: INestApplication,
  trigger: RewardTrigger,
  settings: Partial<RewardCampaign> = {},
): Promise<void> {
  await dataSourceOf(app)
    .getRepository(RewardCampaign)
    .insert({
      trigger,
      isActive: true,
      amountPaise: trigger === RewardTrigger.INVITE ? 500 : 0,
      minAmountPaise: 10_000,
      monthlyLimitPerUser: 20,
      budgetPaise: 100_000,
      ...settings,
    });
  await fundRewardAccount(app, 100_000);
}

export function seedPrize(
  app: INestApplication,
  trigger: RewardTrigger,
  prize: Partial<RewardPrize> = {},
): Promise<RewardPrize> {
  const repo = dataSourceOf(app).getRepository(RewardPrize);
  return repo.save(repo.create({ trigger, kind: 'cash', amountPaise: 700, title: '₹7 cashback', ...prize }));
}
