import { createAppServiceSchema, createMultipleAppServicesSchema } from '@shared/zod-schemas/app-services';
import z from 'zod';

export type CreateAppServiceDto = z.infer<typeof createAppServiceSchema>;
export type CreateMultipleAppServicesDto = z.infer<typeof createMultipleAppServicesSchema>;
