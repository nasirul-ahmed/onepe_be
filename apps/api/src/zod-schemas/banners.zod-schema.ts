import { BannerEventType, BannerPosition, BannerType } from '@shared/enums/banner.enum';
import { z } from 'zod';

export const bannerEventSchema = z.object({
  type: z.enum(BannerEventType),
  action: z.string().min(1),
  metadata: z.any().optional(),
});

const baseBannerSchema = z.object({
  name: z.string().min(1),

  type: z.nativeEnum(BannerType).optional(),
  position: z.nativeEnum(BannerPosition).optional(),

  imageUrl: z.string().url().optional(),
  videoUrl: z.string().url().optional(),

  header: z.string().optional(),
  body: z.string().optional(),
  middleText: z.string().optional(),

  ctaText: z.string().optional(),
  ctaUrl: z.string().url().optional(),

  backgroundColor: z.string().optional(),
  textColor: z.string().optional(),

  fontFamily: z.string().optional(),
  fontSize: z.string().optional(),
  fontWeight: z.string().optional(),

  borderRadius: z.string().optional(),
  borderColor: z.string().optional(),
  borderWidth: z.string().optional(),

  styles: z.record(z.string(), z.unknown()).optional(),
  events: z.array(bannerEventSchema).optional(),

  isActive: z.boolean().optional(),
  priority: z.number().min(0).optional(),

  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
});

export const createBannerSchema = baseBannerSchema
  .refine((data) => data.imageUrl || data.videoUrl, {
    message: 'Either imageUrl or videoUrl is required',
  })
  .refine((data) => !data.startDate || !data.endDate || data.startDate < data.endDate, {
    message: 'startDate must be before endDate',
  });

export const updateBannerSchema = baseBannerSchema.partial();

export type CreateBannerDto = z.infer<typeof createBannerSchema>;
export type UpdateBannerDto = z.infer<typeof updateBannerSchema>;
