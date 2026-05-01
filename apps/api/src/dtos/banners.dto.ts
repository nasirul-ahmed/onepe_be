import { createBannerSchema, updateBannerSchema } from '@shared/zod-schemas/banners.schema';
import z from 'zod';

export type CreateBannerDto = z.infer<typeof createBannerSchema>;
export type UpdateBannerDto = z.infer<typeof updateBannerSchema>;
