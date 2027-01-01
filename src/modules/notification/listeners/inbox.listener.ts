import { ServiceOrder, ServiceOrderStatus, ServiceType } from '@modules/database/entities/service-order.entity';
import { WalletTopups } from '@modules/database/entities/wallet-topups.entity';
import { MonitoringService } from '@monitoring';
import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { SERVICE_ORDER_SETTLED_EVENT, TOPUP_SETTLED_EVENT, TopupSettledEvent } from '@shared/constants/events';
import { NotificationCategory } from '@shared/enums/notification.enum';
import { PaymentStatus } from '@shared/enums/payment.enum';
import { formatPaise, rupeesToPaise } from '@shared/helpers/money';
import { DataSource } from 'typeorm';
import { InboxMessage, InboxService } from '../inbox.service';

/**
 * Puts payment results on the user's notifications page. It runs after the payment has committed and only reads it, so
 * a failure here never touches money. A crash at that moment loses the notification; History still shows the payment.
 */
@Injectable()
export class InboxListener {
  constructor(
    private readonly dataSource: DataSource,
    private readonly inbox: InboxService,
    private readonly monitor: MonitoringService,
  ) {}

  @OnEvent(SERVICE_ORDER_SETTLED_EVENT, { async: true })
  async onOrder({ orderId }: { orderId: string }): Promise<void> {
    await this.attempt(orderId, async () => {
      const order = await this.dataSource.getRepository(ServiceOrder).findOneBy({ id: orderId });
      return order && orderMessage(order);
    });
  }

  @OnEvent(TOPUP_SETTLED_EVENT, { async: true })
  async onTopup({ topupId, status }: TopupSettledEvent): Promise<void> {
    await this.attempt(topupId, async () => {
      const topup = await this.dataSource.getRepository(WalletTopups).findOneBy({ id: topupId });
      return topup && topupMessage(topup, status);
    });
  }

  private async attempt(paymentId: string, build: () => Promise<InboxMessage | null>): Promise<void> {
    try {
      const message = await build();
      if (message) await this.inbox.add(message);
    } catch (error) {
      this.monitor.error('Could not add a payment result to the notifications page', {
        context: InboxListener.name,
        // Not the error itself: a database error carries the text, which has the user's number in it.
        data: { paymentId, reason: (error as Error)?.message },
      });
    }
  }
}

function orderMessage(order: ServiceOrder): InboxMessage | null {
  const isRecharge = order.serviceType === ServiceType.MOBILE_RECHARGE;
  const amount = formatPaise(rupeesToPaise(order.amount)); // orders are in rupees
  const base = {
    userId: order.userId,
    category: isRecharge ? NotificationCategory.RECHARGE : NotificationCategory.TRANSACTION,
    order: { id: order.id, serviceType: order.serviceType, serviceSlug: order.metadata?.serviceSlug },
  };

  if (order.status === ServiceOrderStatus.SUCCESS) {
    // A bill's own number can be a card number, so only the company is named.
    return isRecharge
      ? { ...base, title: 'Recharge successful', content: `${amount} recharge for ${order.targetIdentifier} is done.` }
      : {
          ...base,
          title: 'Bill paid',
          content: `${amount} was paid to ${order.metadata?.billerName ?? 'the biller'}.`,
        };
  }
  if (order.status === ServiceOrderStatus.FAILED) {
    return {
      ...base,
      title: isRecharge ? 'Recharge failed' : 'Bill payment failed',
      content: `Your ${amount} is back in your wallet.`,
    };
  }
  return null;
}

function topupMessage(topup: WalletTopups, status: TopupSettledEvent['status']): InboxMessage {
  const amount = formatPaise(topup.amount);
  const base = { userId: topup.userId, category: NotificationCategory.WALLET };

  switch (status) {
    case PaymentStatus.SUCCESS:
      return { ...base, title: 'Money added', content: `${amount} was added to your wallet.` };
    case PaymentStatus.FAILED:
      return { ...base, title: 'Adding money failed', content: `${amount} was not added to your wallet.` };
    case PaymentStatus.REFUNDED:
      return { ...base, title: 'Payment refunded', content: `${amount} was refunded to your original payment method.` };
  }
}
