import { CmsActor, CmsAuditService } from '@modules/cms/cms-audit.service';
import { CmsAuthGuard } from '@modules/cms/cms-auth.guard';
import { CMS_ADMINS, CmsRoles, CurrentCmsActor } from '@modules/cms/cms.decorators';
import {
  GATEWAY_CONFIG_SCHEMA_INFO,
  PaymentGatewayAdminService,
} from '@modules/payments/payment-gateway-admin.service';
import { PaymentGatewaySettingsService } from '@modules/payments/payment-gateway-settings.service';
import { RechargeProviderAdminService } from '@modules/provider/recharge-provider-admin.service';
import { RechargeProviderSettingsService } from '@modules/provider/recharge-provider-settings.service';
import { Body, Controller, Get, HttpCode, Param, ParseEnumPipe, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PaymentGateway } from '@shared/enums/payment.enum';
import { createValidationPipe } from '@shared/pipes/validation.pipe';
import { EntityManager } from 'typeorm';
import {
  PaymentGatewayConfigDto,
  UpdatePaymentGatewayDto,
  UpdateRechargeProviderDto,
} from '../../dtos/cms/cms-payment-config.dto';

/** Unknown fields are refused, not stripped: a typo in a switch must not silently do nothing. */
const strict = createValidationPipe({ whitelist: true, forbidNonWhitelisted: true });
const gatewayParam = new ParseEnumPipe(PaymentGateway);

/**
 * Phase C: payment gateways and recharge providers, edited from the CMS. Every CMS role can look; super admins and
 * admins can change. Secrets are never stored or returned: they stay in env. Each change is audited in the same
 * transaction and this instance reloads its settings after the commit (others within 15 s).
 */
@ApiTags('cms')
@Controller('cms/payment-gateways')
@UseGuards(CmsAuthGuard)
export class CmsPaymentGatewaysController {
  constructor(
    private readonly admin: PaymentGatewayAdminService,
    private readonly settings: PaymentGatewaySettingsService,
    private readonly audit: CmsAuditService,
  ) {}

  @Get()
  list() {
    return { items: this.admin.list(), schema: GATEWAY_CONFIG_SCHEMA_INFO };
  }

  @Patch(':name')
  @CmsRoles(...CMS_ADMINS)
  update(
    @Param('name', gatewayParam) name: PaymentGateway,
    @Body(strict) body: UpdatePaymentGatewayDto,
    @CurrentCmsActor() actor: CmsActor,
  ) {
    return this.audited(actor, 'payment_gateway.update', name, (m) => this.admin.update(name, body, m));
  }

  @Post(':name/make-default')
  @HttpCode(200)
  @CmsRoles(...CMS_ADMINS)
  makeDefault(@Param('name', gatewayParam) name: PaymentGateway, @CurrentCmsActor() actor: CmsActor) {
    return this.audited(actor, 'payment_gateway.set_default', name, (m) => this.admin.setDefault(name, m));
  }

  @Post(':name/config/validate')
  @HttpCode(200)
  @CmsRoles(...CMS_ADMINS)
  validateConfig(@Param('name', gatewayParam) name: PaymentGateway, @Body() body: PaymentGatewayConfigDto) {
    return this.admin.validateConfig(name, body.config);
  }

  @Put(':name/config')
  @CmsRoles(...CMS_ADMINS)
  saveConfig(
    @Param('name', gatewayParam) name: PaymentGateway,
    @Body() body: PaymentGatewayConfigDto,
    @CurrentCmsActor() actor: CmsActor,
  ) {
    return this.audited(actor, 'payment_gateway.config_update', name, (m) =>
      this.admin.saveConfig(name, body.config, m),
    );
  }

  private async audited(
    actor: CmsActor,
    action: string,
    name: PaymentGateway,
    work: (m: EntityManager) => Promise<{ before: unknown; after: unknown }>,
  ) {
    await this.audit.audited(
      actor,
      action,
      'payment_gateway',
      async (m) => {
        const { before, after } = await work(m);
        return { result: null, entityId: name, before, after };
      },
      () => this.settings.refresh(),
    );
    return { items: this.admin.list() };
  }
}

@ApiTags('cms')
@Controller('cms/recharge-providers')
@UseGuards(CmsAuthGuard)
export class CmsRechargeProvidersController {
  constructor(
    private readonly admin: RechargeProviderAdminService,
    private readonly settings: RechargeProviderSettingsService,
    private readonly audit: CmsAuditService,
  ) {}

  @Get()
  async list() {
    return { items: await this.admin.list() };
  }

  @Patch(':code')
  @CmsRoles(...CMS_ADMINS)
  async update(
    @Param('code') code: string,
    @Body(strict) body: UpdateRechargeProviderDto,
    @CurrentCmsActor() actor: CmsActor,
  ) {
    await this.audit.audited(
      actor,
      'recharge_provider.update',
      'recharge_provider',
      async (m) => {
        const { before, after } = await this.admin.update(code, body, m);
        return { result: null, entityId: code, before, after };
      },
      () => this.settings.refresh(),
    );
    return { items: await this.admin.list() };
  }
}
