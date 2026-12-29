import { OwnerAlertsService } from '@modules/back-office/owner-alerts.service';
import { CmsActor, CmsAuditService } from '@modules/cms/cms-audit.service';
import { cmsError } from '@modules/cms/cms-errors';
import { Referral } from '@modules/database/entities/referral.entity';
import { ScratchCard } from '@modules/database/entities/scratch-card.entity';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants/error-codes';
import { formatPaise } from '@shared/helpers/money';
import { DataSource, In } from 'typeorm';
import { lockCampaign } from './reward-campaign.lock';
import { ScratchCardsService } from './scratch-cards.service';

const notFound = () => cmsError(ErrorCodes.CMS_ENTITY_NOT_FOUND, HttpStatus.NOT_FOUND);
const tooLate = (what: string) =>
  cmsError(ErrorCodes.CMS_REWARD_RULE, HttpStatus.CONFLICT, `This ${what} was already paid or closed.`);

/** Staff stop a reward that isn't paid yet. Money that is already in a wallet can't be taken back here. */
@Injectable()
export class RewardRefusalsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly cards: ScratchCardsService,
    private readonly audit: CmsAuditService,
    private readonly alerts: OwnerAlertsService,
  ) {}

  refuseInvite(actor: CmsActor, id: string, reason: string) {
    return this.audit.audited(actor, 'reward.refuse', 'referral', async (m) => {
      const before = await m.findOneBy(Referral, { id });
      if (!before) throw notFound();
      const { affected } = await m.update(
        Referral,
        { id, status: In(['waiting', 'earned']) },
        { status: 'refused', note: reason, closedAt: new Date() },
      );
      if (!affected) throw tooLate('invite');
      await this.alerts.add(m, actor, {
        kind: 'reward.refused',
        severity: 'warning',
        entityType: 'customer',
        entityId: before.inviterId,
        summary: `${actor.email} refused an invite reward of ${formatPaise(before.offeredPaise)}. Reason: ${reason}`,
      });
      return {
        result: { id, status: 'refused' as const },
        entityId: id,
        before: { status: before.status },
        after: { status: 'refused', reason },
      };
    });
  }

  async refuseCard(actor: CmsActor, id: string, reason: string) {
    const known = await this.dataSource.manager.findOneBy(ScratchCard, { id });
    if (!known) throw notFound();
    return this.audit.audited(actor, 'reward.refuse', 'scratch_card', async (m) => {
      await lockCampaign(m, known.trigger);
      if (!(await this.cards.close(m, known.trigger, [id], 'refused', reason))) throw tooLate('card');
      await this.alerts.add(m, actor, {
        kind: 'reward.refused',
        severity: 'warning',
        entityType: 'customer',
        entityId: known.userId,
        summary: `${actor.email} refused a scratch card (${known.title}). Reason: ${reason}`,
      });
      return {
        result: { id, status: 'refused' as const },
        entityId: id,
        before: { status: 'ready' },
        after: { status: 'refused', reason },
      };
    });
  }
}
