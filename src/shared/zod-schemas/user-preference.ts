import { z } from 'zod';

const NotificationPreferencesSchema = z.object({
  channels: z.record(z.string(), z.boolean()),
  categories: z.record(z.string(), z.boolean()),
});

const UserContactSchema = z.object({
  name: z.string().optional(),
  phone: z.string().min(10).max(15),
  operator: z.string().optional(),
  circle: z.string().optional(),
  isDue: z.boolean().optional(),
  lastRechargedAt: z.date().or(z.string()).optional(),
  timestamp: z.number().optional(),
});


export const UserPreferenceUpdateSchema = z.object({
  preferredLanguage: z.string().length(2).optional(),
  preferredCurrency: z.string().length(3).optional(),
  theme: z.enum(['light', 'dark']).optional(),
  notificationPreferences: NotificationPreferencesSchema.optional(),
  savedContacts: z.array(UserContactSchema).optional(),
}).strict(); // .strict() rejects unknown fields

export type UserPreferenceUpdate = z.infer<typeof UserPreferenceUpdateSchema>;

export const AddContactSchema = z.object({
  name: z.string().optional(),
  phone: z.string().min(10).max(15),
  operator: z.string().optional(),
  circle: z.string().optional(),
});

export const UpdateContactSchema = z.object({
  name: z.string().optional(),
  operator: z.string().optional(),
  circle: z.string().optional(),
});