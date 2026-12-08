import { z } from "zod";

// Même contrat que src/tools/hotelSearchSchema.ts ; aucune donnée Google
// autre que les identifiants n'est conservée dans le résultat de l'outil.
export const hotelSearchOutputSchema = z.discriminatedUnion("status", [
  z.object({
    type: z.literal("hotel_search"),
    status: z.literal("success"),
    placeIds: z.array(z.string().min(1).max(512)).max(6),
  }),
  z.object({
    type: z.literal("hotel_search"),
    status: z.literal("error"),
    message: z.string().min(1),
  }),
]);

const httpsUrl = z
  .string()
  .url()
  .refine((s) => {
    try {
      return new URL(s).protocol === "https:";
    } catch {
      return false;
    }
  });

export const hotelDetailsSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  address: z.string().nullable(),
  rating: z.number().min(1).max(5).nullable(),
  ratingCount: z.number().int().nonnegative().nullable(),
  mapsUrl: httpsUrl.nullable(),
  attributions: z.array(z.object({ name: z.string(), url: httpsUrl.nullable() })),
  photo: z
    .object({
      url: httpsUrl,
      mapsUrl: httpsUrl,
      authors: z.array(
        z.object({ name: z.string(), url: httpsUrl.nullable(), avatar: httpsUrl.nullable() }),
      ),
    })
    .nullable(),
});
export const hotelDetailsResponseSchema = z.object({
  hotels: z.array(hotelDetailsSchema).max(6),
  unavailable: z.number().int().nonnegative(),
});
export type HotelDetails = z.infer<typeof hotelDetailsSchema>;
