import { Circle } from '@modules/database/entities/circle.entity';
import { Operator } from '@modules/database/entities/operator.entity';
import { Plan } from '@modules/database/entities/plan.entity';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ErrorCodes } from '@shared/constants/error-codes';
import { ErrorMessages } from '@shared/constants/error-messages';
import { Between, Like, Repository } from 'typeorm';
import { CacheService } from '../cache/cache.service';
import { MonitoringService } from '../monitoring';
import { CreatePlanDto } from './dto/create-plan.dto';
import { PlanQueryDto } from './dto/plan-query.dto';

@Injectable()
export class PlansService {
  private readonly CACHE_TTL = 3600; // 1 hour

  constructor(
    private readonly cacheService: CacheService,
    private readonly monitoringService: MonitoringService,
    @InjectRepository(Plan) private readonly planRepository: Repository<Plan>,
    @InjectRepository(Operator) private readonly operatorRepository: Repository<Operator>,
    @InjectRepository(Circle) private readonly circleRepository: Repository<Circle>,
  ) {}

  async create(createPlanDto: CreatePlanDto, userId: string): Promise<Plan> {
    try {
      const operator = await this.operatorRepository.findOne({ where: { id: createPlanDto.operatorId } });
      if (!operator) {
        throw new NotFoundException(ErrorMessages[ErrorCodes.OPERATOR_NOT_FOUND]);
      }

      const circle = await this.circleRepository.findOne({ where: { id: createPlanDto.circleId } });
      if (!circle) {
        throw new NotFoundException(ErrorMessages[ErrorCodes.CIRCLE_NOT_FOUND]);
      }

      const plan = this.planRepository.create({
        ...createPlanDto,
        operator,
        circle,
        createdBy: userId,
      });

      const savedPlan = await this.planRepository.save(plan);

      // Invalidate cache
      await this.cacheService.deleteByPattern('plans:*');

      this.monitoringService.info('Plan created successfully', {
        context: 'PlansService',
        data: { planId: savedPlan.id, createdBy: userId },
      });

      return savedPlan;
    } catch (error: any) {
      this.monitoringService.error('Failed to create plan', {
        context: 'PlansService',
        error: error.message,
      });
      throw error;
    }
  }

  async findAll(query: PlanQueryDto) {
    const cacheKey = `plans:${JSON.stringify(query)}`;

    // Try to get from cache first
    const cached = await this.cacheService.getCache<Plan[]>(cacheKey);
    if (cached) {
      return cached;
    }

    const { page, limit, ...filters } = query;
    const skip = (page - 1) * limit;

    const where: any = {};

    if (filters.operatorId) {
      where.operator = { id: filters.operatorId };
    }

    if (filters.circleId) {
      where.circle = { id: filters.circleId };
    }

    if (filters.type) {
      where.type = filters.type;
    }

    if (filters.category) {
      where.category = filters.category;
    }

    if (filters.minAmount !== undefined && filters.maxAmount !== undefined) {
      where.amount = Between(filters.minAmount, filters.maxAmount);
    } else if (filters.minAmount !== undefined) {
      where.amount = Between(filters.minAmount, 10000); // Reasonable upper limit
    } else if (filters.maxAmount !== undefined) {
      where.amount = Between(0, filters.maxAmount);
    }

    if (filters.search) {
      where.description = Like(`%${filters.search}%`);
    }

    where.isActive = true;

    const [plans, total] = await this.planRepository.findAndCount({
      where,
      relations: ['operator', 'circle'],
      order: { popularity: 'DESC', amount: 'ASC' },
      skip,
      take: limit,
    });

    const result = {
      plans,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      },
    };

    // Cache the result
    await this.cacheService.setCache({ key: cacheKey, data: result, expire: this.CACHE_TTL });

    return result;
  }

  async findOne(id: string): Promise<Plan> {
    const cacheKey = `plan:${id}`;

    const cached = await this.cacheService.getCache<Plan>(cacheKey);
    if (cached) {
      return cached;
    }

    const plan = await this.planRepository.findOne({
      where: { id },
      relations: ['operator', 'circle'],
    });

    if (!plan) {
      throw new NotFoundException(ErrorMessages[ErrorCodes.PLAN_NOT_FOUND]);
    }

    await this.cacheService.setCache({ key: cacheKey, data: plan, expire: this.CACHE_TTL });

    return plan;
  }

  async update(id: string, updatePlanDto: any, userId: string): Promise<Plan> {
    const plan = await this.findOne(id);

    Object.assign(plan, {
      ...updatePlanDto,
      updatedBy: userId,
    });

    const updatedPlan = await this.planRepository.save(plan);

    // Invalidate cache
    await this.cacheService.delCache(`plan:${id}`);
    await this.cacheService.deleteByPattern('plans:*');

    this.monitoringService.info('Plan updated successfully', {
      context: 'PlansService',
      data: { planId: id },
    });

    return updatedPlan;
  }

  async remove(id: string): Promise<void> {
    const result = await this.planRepository.delete(id);

    if (result.affected === 0) {
      throw new NotFoundException(ErrorMessages[ErrorCodes.PLAN_NOT_FOUND]);
    }

    // Invalidate cache
    await this.cacheService.delCache(`plan:${id}`);
    await this.cacheService.deleteByPattern('plans:*');

    this.monitoringService.info('Plan deleted successfully', {
      context: 'PlansService',
      data: { planId: id },
    });
  }

  async getOperators(): Promise<Operator[]> {
    const cacheKey = 'operators:all';

    const cached = await this.cacheService.getCache<Operator[]>(cacheKey);
    if (cached) {
      return cached;
    }

    const operators = await this.operatorRepository.find({
      where: { isActive: true },
      order: { name: 'ASC' },
    });

    await this.cacheService.setCache({ key: cacheKey, data: operators, expire: 86400 }); // 24 hours

    return operators;
  }

  async getCircles(): Promise<Circle[]> {
    const cacheKey = 'circles:all';

    const cached = await this.cacheService.getCache<Circle[]>(cacheKey);
    if (cached) {
      return cached;
    }

    const circles = await this.circleRepository.find({
      where: { isActive: true },
      order: { name: 'ASC' },
    });

    await this.cacheService.setCache({ key: cacheKey, data: circles, expire: 86400 }); // 24 hours

    return circles;
  }

  async incrementPopularity(id: string): Promise<void> {
    await this.planRepository.increment({ id }, 'popularity', 1);

    // Invalidate cache for this plan and listings
    await this.cacheService.delCache(`plan:${id}`);
    await this.cacheService.deleteByPattern('plans:*');
  }
}
