import { RewardCampaign, RewardTrigger } from '@modules/database/entities/reward-campaign.entity';
import { EntityManager } from 'typeorm';

/** `transactions.provider` of every reward, so reports can tell reward money from money customers paid in. */
export const REWARD_PROVIDER = 'REWARD';

/** Always the first lock: with it, limits and the budget can't be passed by requests that arrive together. */
export function lockCampaign(m: EntityManager, trigger: RewardTrigger): Promise<RewardCampaign | null> {
  return m.findOne(RewardCampaign, { where: { trigger }, lock: { mode: 'pessimistic_write' } });
}
