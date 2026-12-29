import { Referral } from '@modules/database/entities/referral.entity';
import { UNOPENED_CARD } from '@modules/database/entities/scratch-card.entity';
import { ServiceOrder, ServiceOrderStatus, ServiceType } from '@modules/database/entities/service-order.entity';
import { InvitesService } from '@modules/rewards/invites.service';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import { randomUUID } from 'crypto';
import { authHeader, LoggedInUser } from './auth';
import { dataSourceOf } from './db';

/** A ₹200 DTH recharge that succeeded, without going through the provider. Returns its id. */
export async function addOrder(
  app: NestFastifyApplication,
  userId: string,
  order: Partial<ServiceOrder> = {},
): Promise<string> {
  const id = `SO_${randomUUID()}`;
  await dataSourceOf(app)
    .getRepository(ServiceOrder)
    .insert({
      id,
      userId,
      transactionId: id,
      serviceType: ServiceType.DTH,
      status: ServiceOrderStatus.SUCCESS,
      targetIdentifier: '1',
      amount: 200,
      completedAt: new Date(),
      ...order,
    });
  return id;
}

/** The order above and the event that follows a real one. */
export async function payAsFriend(app: NestFastifyApplication, userId: string, order: Partial<ServiceOrder> = {}) {
  await app.get(InvitesService).onPayment(await addOrder(app, userId, order));
}

export async function inviteCodeOf(app: NestFastifyApplication, user: LoggedInUser): Promise<string> {
  const reply = await app.inject({ method: 'GET', url: '/invites/me', headers: authHeader(user.accessToken) });
  return reply.json().code;
}

export function claimInvite(
  app: NestFastifyApplication,
  friend: LoggedInUser,
  code: string,
): ReturnType<NestFastifyApplication['inject']> {
  return app.inject({
    method: 'POST',
    url: '/invites/claim',
    headers: authHeader(friend.accessToken),
    payload: { code },
  });
}

export const referralOf = (app: NestFastifyApplication, friend: LoggedInUser): Promise<Referral> =>
  dataSourceOf(app).getRepository(Referral).findOneByOrFail({ inviteeId: friend.userId });

/** What must be true of the rewards account after any test. */
export async function expectBooksToMatch(app: NestFastifyApplication): Promise<void> {
  const [books] = await dataSourceOf(app).query(
    `SELECT a."balancePaise" = COALESCE((SELECT sum("amountPaise") FROM reward_account_entries), 0) AS entries_add_up,
            a."reservedPaise" = COALESCE((SELECT sum("amountPaise") FROM scratch_cards WHERE ${UNOPENED_CARD}), 0)
              AS reserved_is_unopened_cards,
            NOT EXISTS (SELECT 1 FROM transactions t FULL JOIN
                          (SELECT * FROM reward_account_entries WHERE "transactionId" IS NOT NULL) e
                            ON e."transactionId" = t.id
                         WHERE (t.provider = 'REWARD' OR e.id IS NOT NULL)
                           AND (t.amount IS DISTINCT FROM -e."amountPaise" OR t."userId" IS DISTINCT FROM e."userId"))
              AS both_sides_match
       FROM reward_account a`,
  );
  expect(books).toEqual({ entries_add_up: true, reserved_is_unopened_cards: true, both_sides_match: true });
}
