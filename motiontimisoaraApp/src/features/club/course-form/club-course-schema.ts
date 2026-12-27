import { z } from 'zod'

import { courseCapacitySchema } from '@/lib/course-capacity'
import { validateAgeRangeFields } from '@/lib/age-range/age-range'
import { coursePackagesSchema } from '@/lib/course-packages/course-packages'
import { courseProgramSchema, validateCourseProgramFields } from '@/lib/course-program/recurrence'
import {
  offerAmountSchema,
  offerCurrencyShape,
  validateOfferCurrency,
} from '@/lib/pricing/offer-currency'

export const schema = z
  .object({
    ...offerCurrencyShape,
    name: z.string().min(3, 'Minim 3 caractere'),
    sport_id: z.string().min(1, 'Alege un sport'),
    location_id: z.string().min(1, 'Alege o locație'),
    coach_id: z.string().min(1, 'Alege un antrenor'),
    level: z.string().optional(),
    age_from: z.string().optional(),
    age_to: z.string().optional(),
    capacity: courseCapacitySchema,
    price_per_session_lei: offerAmountSchema,
    description: z.string().trim().min(1, 'Descrierea este obligatorie.'),
    program: courseProgramSchema,
    packages: coursePackagesSchema,
  })
  .superRefine((value, ctx) => {
    validateOfferCurrency(value, ctx)
    validateAgeRangeFields(value, ctx)
    validateCourseProgramFields(value, ctx)
  })
export type Values = z.infer<typeof schema>
