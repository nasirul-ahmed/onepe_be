import { RewardTrigger } from '@modules/database/entities/reward-campaign.entity';
import { EntityManager } from 'typeorm';

/**
 * One phone earns each reward type once (`reward_devices`). A user's phones are all those they ever signed in on with
 * the Android or iOS app. Browser ids don't count, so people who only use the website aren't checked.
 */
const phonesOf = (userId: string) =>
  `SELECT s."deviceId" FROM user_sessions s
    WHERE s."userId" = ${userId} AND s.platform IN ('android', 'ios') AND s."deviceId" IS NOT NULL`;

/** SQL: true when one of the user's phones already earned this reward. The arguments are SQL expressions. */
export const phoneHasEarned = (userId: string, trigger: string) =>
  `EXISTS (SELECT 1 FROM reward_devices d WHERE d.trigger = ${trigger} AND d."deviceId" IN (${phonesOf(userId)}))`;

/** SQL: true when two users have signed in on the same phone. */
export const sharePhone = (userId: string, otherId: string) =>
  `EXISTS (${phonesOf(userId)} AND s."deviceId" IN (${phonesOf(otherId)}))`;

/** Call under the campaign's lock, in the transaction that gives the reward. */
export async function rememberPhones(m: EntityManager, userId: string, trigger: RewardTrigger): Promise<void> {
  await m.query(
    `INSERT INTO reward_devices ("deviceId", trigger, "userId")
     SELECT DISTINCT p."deviceId", $2::varchar, $1::uuid FROM (${phonesOf('$1')}) p
     ON CONFLICT DO NOTHING`,
    [userId, trigger],
  );
}
