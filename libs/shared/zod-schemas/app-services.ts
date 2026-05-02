import { AppServiceType } from '@modules/database/entities/app-service';
import { z } from 'zod';

export const createAppServiceSchema = z.object({
  name: z.string().min(2),
  slug: z
    .string()
    .min(2)
    .regex(/^[a-z0-9-]+$/),

  type: z.enum(AppServiceType), // TODO: need better approach
  category: z.string().min(2),

  icon: z.string().optional(),

  isPopular: z.boolean().default(false),
  priority: z.number().int().min(0).default(0),

  route: z.string().min(2),

  discountPercentage: z.number().min(0).max(100).nullable().optional(),
  discountLabel: z.string().nullable().optional(),

  keywords: z.array(z.string()).optional(),

  displayOrder: z.number().int().min(0).default(0),

  isActive: z.boolean().default(true),
});

export const createMultipleAppServicesSchema = z.array(createAppServiceSchema).superRefine((items, ctx) => {
  const slugs = new Set<string>();

  items.forEach((item, index) => {
    if (slugs.has(item.slug)) {
      ctx.addIssue({
        code: 'custom',
        message: `Duplicate slug in request: ${item.slug}`,
        path: [index, 'slug'],
      });
    }
    slugs.add(item.slug);
  });
});
