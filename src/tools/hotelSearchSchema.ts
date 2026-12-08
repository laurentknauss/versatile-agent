import { z } from 'zod';

/** Seuls les identifiants Google peuvent être conservés dans les threads. */
const placeIdSchema = z.string().min(1).max(512);

export const hotelSearchOutputSchema = z.discriminatedUnion('status', [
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
