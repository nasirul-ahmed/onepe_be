import { MobilePlan } from '@modules/database/entities/mobile-plan.entity';
import { ServiceOrder } from '@modules/database/entities/service-order.entity';
import { Wallet } from '@modules/database/entities/wallet.entity';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { randomUUID } from 'crypto';
import { authHeader } from './auth';
import { dataSourceOf } from './db';

/** A seeded JIO / MADHYA_PRADESH plan (migration SeedDummyJioPlans), by its rupee price. */
export async function seededPlan(app: NestFastifyApplication, amountRupees: number): Promise<MobilePlan> {
  return dataSourceOf(app)
    .getRepository(MobilePlan)
    .findOneByOrFail({ operatorId: 'JIO', circleId: 'MADHYA_PRADESH', amount: amountRupees });
}

/**
 * Precondition only: sets the wallet balance (paise) directly, with no ledger row. Behaviour under test must
 * still go through the real endpoints and services.
 */
export async function seedBalance(app: NestFastifyApplication, userId: string, balancePaise: number): Promise<void> {
  await dataSourceOf(app).getRepository(Wallet).update({ userId }, { balance: balancePaise });
}

/** POST /services/mobile-recharge/initiate. The last digit of the number picks the demo outcome. */
export async function initiateRecharge(
  app: NestFastifyApplication,
  accessToken: string,
  input: { mobileNumber: string; plan: MobilePlan; expectedAmount?: number; clientRequestId?: string },
  // Explicit type: the inferred one points into a nested light-my-request copy, which tsc can't name (TS2742).
): ReturnType<NestFastifyApplication['inject']> {
  return app.inject({
    method: 'POST',
    url: '/services/mobile-recharge/initiate',
    headers: authHeader(accessToken),
    payload: {
      mobileNumber: input.mobileNumber,
      operatorId: input.plan.operatorId,
      circleId: input.plan.circleId,
      planId: input.plan.id,
      expectedAmount: input.expectedAmount ?? Number(input.plan.amount),
      clientRequestId: input.clientRequestId ?? randomUUID(),
    },
  });
}

export function readOrder(app: NestFastifyApplication, orderId: string): Promise<ServiceOrder> {
  return dataSourceOf(app).getRepository(ServiceOrder).findOneByOrFail({ id: orderId });
}

/**
 * Order processing runs asynchronously after the HTTP response (in-process event). Polls the DB until
 * `done(order)` holds, or fails with the last state seen.
 */
export async function waitForOrder(
  app: NestFastifyApplication,
  orderId: string,
  done: (order: ServiceOrder) => boolean,
  timeoutMs = 8_000,
): Promise<ServiceOrder> {
  const deadline = Date.now() + timeoutMs;
  let order = await readOrder(app, orderId);
  while (!done(order)) {
    if (Date.now() > deadline) {
      throw new Error(`Order ${orderId} did not reach the expected state; last: ${JSON.stringify(order)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
    order = await readOrder(app, orderId);
  }
  return order;
}

/** Test-only time travel: makes a PENDING order due for the poller now. */
export async function makeDueForPoll(app: NestFastifyApplication, orderId: string): Promise<void> {
  await dataSourceOf(app).query(`UPDATE service_orders SET "nextRetryAt" = now() - interval '1 second' WHERE id = $1`, [
    orderId,
  ]);
}

/** Test-only time travel: ages an order past the scheduler's 90 s expiry window. */
export async function ageOrder(app: NestFastifyApplication, orderId: string): Promise<void> {
  await dataSourceOf(app).query(`UPDATE service_orders SET "createdAt" = now() - interval '5 minutes' WHERE id = $1`, [
    orderId,
  ]);
}
