// import {
//   Body,
//   Controller,
//   Delete,
//   Get,
//   HttpCode,
//   HttpStatus,
//   Param,
//   Patch,
//   Post,
//   Query,
//   Request,
//   UseGuards,
// } from '@nestjs/common';
// import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
// import { JwtAuthGuard } from '@shared/guards/auth.guard';
// import { AuthenticatedRequest } from '@shared/interfaces/IAuthRequest';
// import { CreatePlanDto } from './dto/create-plan.dto';
// import { PlanQueryDto } from './dto/plan-query.dto';
// import { UpdatePlanDto } from './dto/update-plan.dto';
// import { PlansService } from './plans.service';
// import { Plan } from '../database/entities/plan.entity';
// import { Operator } from '../database/entities/operator.entity';
// import { Circle } from '../database/entities/circle.entity';

// @ApiTags('Plans')
// @Controller('plans')
// @UseGuards(JwtAuthGuard)
// export class PlansController {
//   constructor(private readonly plansService: PlansService) {}

//   @Post()
//   @ApiBearerAuth()
//   @ApiOperation({ summary: 'Create a new recharge plan' })
//   @ApiResponse({ status: 201, description: 'Plan created successfully', type: Plan })
//   async create(@Request() req: AuthenticatedRequest, @Body() createPlanDto: CreatePlanDto) {
//     return this.plansService.create(createPlanDto, req.authUser.id);
//   }

//   @Get()
//   @ApiOperation({ summary: 'Get all recharge plans with filtering' })
//   @ApiResponse({ status: 200, description: 'List of plans', type: [Plan] })
//   async findAll(@Query() query: PlanQueryDto) {
//     return this.plansService.findAll(query);
//   }

//   @Get(':id')
//   @ApiOperation({ summary: 'Get a specific plan by ID' })
//   @ApiResponse({ status: 200, description: 'Plan details', type: Plan })
//   async findOne(@Param('id') id: string) {
//     return this.plansService.findOne(id);
//   }

//   @Patch(':id')
//   @ApiBearerAuth()
//   @ApiOperation({ summary: 'Update a plan' })
//   @ApiResponse({ status: 200, description: 'Plan updated successfully', type: Plan })
//   async update(@Param('id') id: string, @Request() req: AuthenticatedRequest, @Body() updatePlanDto: UpdatePlanDto) {
//     return this.plansService.update(id, updatePlanDto, req.authUser.id);
//   }

//   @Delete(':id')
//   @ApiBearerAuth()
//   @ApiOperation({ summary: 'Delete a plan' })
//   @ApiResponse({ status: 200, description: 'Plan deleted successfully' })
//   async remove(@Param('id') id: string) {
//     return this.plansService.remove(id);
//   }

//   @Get('operators/all')
//   @ApiOperation({ summary: 'Get all telecom operators' })
//   @ApiResponse({ status: 200, description: 'List of operators', type: [Operator] })
//   async getOperators() {
//     return this.plansService.getOperators();
//   }

//   @Get('circles/all')
//   @ApiOperation({ summary: 'Get all geographic circles' })
//   @ApiResponse({ status: 200, description: 'List of circles', type: [Circle] })
//   async getCircles() {
//     return this.plansService.getCircles();
//   }

//   @Post(':id/track-impression')
//   @HttpCode(HttpStatus.OK)
//   @ApiOperation({ summary: 'Track plan impression (for popularity)' })
//   @ApiResponse({ status: 200, description: 'Impression tracked successfully' })
//   async trackImpression(@Param('id') id: string) {
//     await this.plansService.incrementPopularity(id);
//     return { message: 'Impression tracked successfully' };
//   }
// }
