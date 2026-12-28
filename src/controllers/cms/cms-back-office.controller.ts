import { paiseToRupeesText, toCsv } from '@modules/back-office/csv';
import { CustomersService } from '@modules/back-office/customers.service';
import {
  EXPORT_ROW_CAP,
  LedgerRow,
  MoneyRecordsService,
  TransactionRow,
} from '@modules/back-office/money-records.service';
import { CmsActor, CmsAuditService } from '@modules/cms/cms-audit.service';
import { CmsAuthGuard } from '@modules/cms/cms-auth.guard';
import { CMS_ADMINS, CmsRoles, CurrentCmsActor } from '@modules/cms/cms.decorators';
import { SessionRevokeReason } from '@modules/database/entities/user-session.entity';
import { SessionService } from '@modules/session/session.service';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipSerialization } from '@shared/decorators/skip-serialization.decorator';
import { createValidationPipe } from '@shared/pipes/validation.pipe';
import type { FastifyReply } from 'fastify';
import {
  CmsCustomerActionDto,
  CmsCustomersQueryDto,
  CmsLedgerQueryDto,
  CmsSearchQueryDto,
  CmsTransactionsQueryDto,
  pageRequest,
} from '../../dtos/cms/cms-back-office.dto';

/** Unknown query fields are refused: a mistyped filter must not silently return everything. */
const strict = createValidationPipe({ whitelist: true, forbidNonWhitelisted: true });

/**
 * Back office BO1 (docs/plan-cms-back-office-lean.md). Every CMS role can look; super admins and admins can export
 * and act on an account. Everything here reads money, nothing moves it.
 */
@ApiTags('cms')
@Controller('cms/search')
@UseGuards(CmsAuthGuard)
export class CmsSearchController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  async search(@Query(strict) query: CmsSearchQueryDto) {
    return { items: await this.customers.search(query.q) };
  }
}

@ApiTags('cms')
@Controller('cms/customers')
@UseGuards(CmsAuthGuard)
export class CmsCustomersController {
  constructor(
    private readonly customers: CustomersService,
    private readonly audit: CmsAuditService,
    private readonly sessions: SessionService,
  ) {}

  @Get()
  list(@Query(strict) query: CmsCustomersQueryDto) {
    const filters = { status: query.status, phone: query.phone };
    const page = pageRequest(query);
    return page ? this.customers.listPage(filters, page) : this.customers.list(filters, query.limit, query.cursor);
  }

  @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.customers.detail(id);
  }

  @Post(':id/suspend')
  @HttpCode(200)
  @CmsRoles(...CMS_ADMINS)
  suspend(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(strict) body: CmsCustomerActionDto,
    @CurrentCmsActor() actor: CmsActor,
  ) {
    return this.audit.audited(
      actor,
      'customer.suspend',
      'customer',
      (m) => this.customers.act(id, 'suspend', body.reason, actor, m),
      // Clears pre-Phase-A Redis sessions too; the database sessions were revoked in the transaction.
      () => this.sessions.revokeAll(id, SessionRevokeReason.USER_BLOCKED),
    );
  }

  @Post(':id/unsuspend')
  @HttpCode(200)
  @CmsRoles(...CMS_ADMINS)
  unsuspend(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(strict) body: CmsCustomerActionDto,
    @CurrentCmsActor() actor: CmsActor,
  ) {
    return this.audit.audited(actor, 'customer.unsuspend', 'customer', (m) =>
      this.customers.act(id, 'unsuspend', body.reason, actor, m),
    );
  }

  @Post(':id/revoke-sessions')
  @HttpCode(200)
  @CmsRoles(...CMS_ADMINS)
  revokeSessions(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(strict) body: CmsCustomerActionDto,
    @CurrentCmsActor() actor: CmsActor,
  ) {
    return this.audit.audited(
      actor,
      'customer.revoke_sessions',
      'customer',
      (m) => this.customers.act(id, 'revoke_sessions', body.reason, actor, m),
      () => this.sessions.revokeAll(id, SessionRevokeReason.CMS_ADMIN),
    );
  }
}

@ApiTags('cms')
@Controller('cms/transactions')
@UseGuards(CmsAuthGuard)
export class CmsTransactionsController {
  constructor(
    private readonly records: MoneyRecordsService,
    private readonly audit: CmsAuditService,
  ) {}

  @Get()
  list(@Query(strict) query: CmsTransactionsQueryDto) {
    const filters = transactionFilters(query);
    const page = pageRequest(query);
    return page
      ? this.records.transactionsPage(filters, page)
      : this.records.transactions(filters, query.limit, query.cursor);
  }

  /** Up to EXPORT_ROW_CAP rows matching the filters, newest first. Audited with the filters and row count. */
  @Get('export')
  @CmsRoles(...CMS_ADMINS)
  @SkipSerialization()
  async export(
    @Query(strict) query: CmsTransactionsQueryDto,
    @CurrentCmsActor() actor: CmsActor,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const filters = transactionFilters(query);
    const page = await this.records.transactions(filters, EXPORT_ROW_CAP);
    await this.audit.record(actor, {
      action: 'export.transactions',
      entityType: 'export',
      after: { filters, rows: page.items.length, truncated: page.nextCursor !== null },
    });
    csvHeaders(reply, 'transactions', page.nextCursor !== null);
    return toCsv<TransactionRow>(page.items, TRANSACTION_COLUMNS);
  }

  @Get('topup/:id')
  topup(@Param('id', ParseUUIDPipe) id: string) {
    return this.records.topupDetail(id);
  }

  @Get('recharge/:id')
  recharge(@Param('id') id: string) {
    return this.records.rechargeDetail(id);
  }
}

@ApiTags('cms')
@Controller('cms/ledger')
@UseGuards(CmsAuthGuard)
export class CmsLedgerController {
  constructor(
    private readonly records: MoneyRecordsService,
    private readonly audit: CmsAuditService,
  ) {}

  @Get()
  list(@Query(strict) query: CmsLedgerQueryDto) {
    const filters = ledgerFilters(query);
    const page = pageRequest(query);
    return page ? this.records.ledgerPage(filters, page) : this.records.ledger(filters, query.limit, query.cursor);
  }

  @Get('export')
  @CmsRoles(...CMS_ADMINS)
  @SkipSerialization()
  async export(
    @Query(strict) query: CmsLedgerQueryDto,
    @CurrentCmsActor() actor: CmsActor,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const filters = ledgerFilters(query);
    const page = await this.records.ledger(filters, EXPORT_ROW_CAP);
    await this.audit.record(actor, {
      action: 'export.ledger',
      entityType: 'export',
      after: { filters, rows: page.items.length, truncated: page.nextCursor !== null },
    });
    csvHeaders(reply, 'ledger', page.nextCursor !== null);
    return toCsv<LedgerRow>(page.items, LEDGER_COLUMNS);
  }
}

function transactionFilters(q: CmsTransactionsQueryDto) {
  return {
    kind: q.kind,
    outcome: q.outcome,
    from: q.from,
    to: q.to,
    userId: q.userId,
    gateway: q.gateway,
    provider: q.provider,
    minRupees: q.minAmount,
    maxRupees: q.maxAmount,
    flaggedOnly: q.flaggedOnly,
  };
}

function ledgerFilters(q: CmsLedgerQueryDto) {
  return { from: q.from, to: q.to, userId: q.userId, walletId: q.walletId, type: q.type, reference: q.reference };
}

function csvHeaders(reply: FastifyReply, name: string, truncated: boolean) {
  const stamp = new Date().toISOString().slice(0, 10);
  reply.header('Content-Type', 'text/csv; charset=utf-8');
  reply.header('Content-Disposition', `attachment; filename="onepe-${name}-${stamp}.csv"`);
  // The admin app warns when the export hit the row cap.
  reply.header('X-Export-Truncated', String(truncated));
  reply.header('Cache-Control', 'no-store');
}

const TRANSACTION_COLUMNS: { header: string; value: (row: TransactionRow) => unknown }[] = [
  { header: 'Time (UTC)', value: (r) => r.createdAt },
  { header: 'Type', value: (r) => r.kind },
  { header: 'Id', value: (r) => r.id },
  { header: 'Customer id', value: (r) => r.userId },
  { header: 'Phone', value: (r) => r.phone },
  { header: 'Amount (₹)', value: (r) => paiseToRupeesText(r.amountPaise) },
  { header: 'Amount (paise)', value: (r) => r.amountPaise },
  { header: 'Status', value: (r) => r.status },
  { header: 'Outcome', value: (r) => r.outcome },
  { header: 'Gateway / provider', value: (r) => r.channel },
  { header: 'Our reference', value: (r) => r.reference },
  { header: 'Gateway / provider reference', value: (r) => r.externalReference },
  { header: 'Recharge number', value: (r) => r.target },
  { header: 'Operator', value: (r) => r.operator },
  { header: 'Review reason', value: (r) => r.reviewReason },
  { header: 'Failure reason', value: (r) => r.failureReason },
];

const LEDGER_COLUMNS: { header: string; value: (row: LedgerRow) => unknown }[] = [
  { header: 'Time (UTC)', value: (r) => r.createdAt },
  { header: 'Entry id', value: (r) => r.id },
  { header: 'Customer id', value: (r) => r.userId },
  { header: 'Phone', value: (r) => r.phone },
  { header: 'Wallet id', value: (r) => r.walletId },
  { header: 'Type', value: (r) => r.type },
  { header: 'Amount (₹)', value: (r) => paiseToRupeesText(r.amountPaise) },
  { header: 'Amount (paise)', value: (r) => r.amountPaise },
  { header: 'Balance after (₹)', value: (r) => paiseToRupeesText(r.balanceAfterPaise) },
  { header: 'Reference', value: (r) => r.referenceId },
  { header: 'Notes', value: (r) => r.notes },
];
