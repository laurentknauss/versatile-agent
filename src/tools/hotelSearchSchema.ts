import { z } from 'zod';

/** Seuls les identifiants Google peuvent être conservés dans les threads. */
const placeIdSchema = z.string().min(1).max(512);

export const hotelSearchRequestSchema = z.object({
  city: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .describe('Destination city and any requested neighbourhood or landmark'),
  country: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .optional()
    .describe('Country to disambiguate the destination'),
  limit: z.number().int().min(1).max(6).optional().describe('Number of hotels, between 1 and 6'),
});

export const hotelSearchOutputSchema = z.discriminatedUnion('status', [
  z.object({
    type: z.literal('hotel_search'),
    status: z.literal('ready'),
    query: hotelSearchRequestSchema,
  }),
  z.object({
    type: z.literal('hotel_search'),
    status: z.literal('success'),
    placeIds: z.array(placeIdSchema).max(6),
  }),
  z.object({
    type: z.literal('hotel_search'),
    status: z.literal('error'),
    message: z.string().min(1),
  }),
]);

export type HotelSearchOutput = z.infer<typeof hotelSearchOutputSchema>;

/** Champs effectivement demandés à Google ; les champs supplémentaires sont supprimés. */
export const googleHotelSearchResponseSchema = z.object({
  places: z
    .array(z.object({ id: placeIdSchema }))
    .max(20)
    .optional(),
});
