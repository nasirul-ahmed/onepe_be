import { AvailableBannerComponents, BannerPosition } from '@shared/enums/banner.enum';
import { z } from 'zod';

/**
 * Events
 */
export const bannerEventSchema = z.object({
  type: z.string().min(1), // you can switch to enum later
  action: z.string().min(1),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

/**
 * Data (core SDUI contract)
 */
export const bannerDataSchema = z.object({
  props: z.unknown(), // validated per component later
  styles: z.record(z.string(), z.string()).optional(),
  events: z.array(bannerEventSchema).optional(),
});

/**
 * BASE SCHEMA (used for create/update)
 */
const baseBannerSchema = z.object({
  name: z.string().min(1),
  component: z.enum(AvailableBannerComponents),

  version: z.number().min(1).optional(),

  position: z.enum(BannerPosition).optional(),

  isActive: z.boolean().optional(),

  priority: z.number().min(0).optional(),

  data: bannerDataSchema,
});

export const createBannerSchema = baseBannerSchema.superRefine((data, ctx) => {
  // Example: enforce props presence
  if (!data.data?.props) {
    ctx.addIssue({
      code: 'custom',
      message: 'props is required inside data',
      path: ['data', 'props'],
    });
  }

  // can later plug component-specific validation here
});

export const updateBannerSchema = baseBannerSchema.partial();

export const getBannersQuerySchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(10),

  isActive: z
    .union([z.literal('true'), z.literal('false')])
    .transform((v) => v === 'true')
    .optional(),

  position: z.enum(BannerPosition).optional(),
});
