import { PlansSyncService } from '@modules/mobile-plans/plans-sync.service';
import { PlansService } from '@modules/mobile-plans/plans.service';
import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiOperation } from '@nestjs/swagger';
import { IsAuthenticated } from '@shared/decorators/is-authenticated.decorator';
import { AuthGuard } from '@shared/guards/auth.guard';

@Controller('plans')
@UseGuards(AuthGuard)
@IsAuthenticated(true)
export class PlansController {
  constructor(
    private readonly plansService: PlansService,
    private readonly planSyncService: PlansSyncService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Get plans for operator + circle' })
  getPlans(@Query('operatorId') operatorId: string, @Query('circleId') circleId: string) {
    return this.plansService.getPlans(operatorId, circleId);
  }

  @Get('categories')
  @ApiOperation({ summary: 'Get plans grouped by category (for UI tabs)' })
  getPlansByCategory(@Query('operatorId') operatorId: string, @Query('circleId') circleId: string) {
    return this.plansService.getPlansByCategory(operatorId, circleId);
  }

  //   @Post('sync')
  //   @ApiOperation({ summary: 'Trigger manual plan sync (admin)' })
  //   triggerSync() {
  //     this.planSyncService.syncAllPlans();
  //     return { message: 'Sync started' };
  //   }
}
