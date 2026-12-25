import { z } from 'zod'

export const courseCapacitySchema = z
  .string()
  .refine((value) => Number(value) >= 0, 'Capacitatea nu poate fi negativă.')
  .optional()
