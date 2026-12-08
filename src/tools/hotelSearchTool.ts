import { tool } from '@langchain/core/tools';
import fetch from 'node-fetch';
import { z } from 'zod';
import { googleHotelSearchResponseSchema, hotelSearchOutputSchema } from './hotelSearchSchema';

const GOOGLE_TEXT_SEARCH_URL = 'https://places.googleapis.com/v1/places:searchText';
const GOOGLE_PLACES_TIMEOUT_MS = 10_000;

const failure = (message: string) =>
  hotelSearchOutputSchema.parse({ type: 'hotel_search', status: 'error', message });

/**
 * Les checkpoints et les traces peuvent conserver les résultats d'outils.
 * Ne renvoyer que des place IDs : les autres données Google (notamment les
 * photos) devront être récupérées à l'affichage, conformément aux conditions
 * applicables. L'outil est activable explicitement en développement uniquement.
 */
export const hotelSearchTool = tool(
  async ({ city, country, limit }: { city: string; country?: string; limit?: number }) => {
    const apiKey = process.env.GOOGLE_MAPS_API_KEY?.trim();
    if (!apiKey) {
      return failure('Recherche d’hôtels indisponible : clé Google Places non configurée.');
    }

    const location = [city, country].filter(Boolean).join(', ');
    const pageSize = limit ?? 4;
    try {
      const response = await fetch(GOOGLE_TEXT_SEARCH_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'places.id',
        },
        body: JSON.stringify({
          textQuery: `hotels in ${location}`,
          includedType: 'hotel',
          strictTypeFiltering: true,
          pageSize,
        }),
        signal: AbortSignal.timeout(GOOGLE_PLACES_TIMEOUT_MS),
      });

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          return failure('Recherche d’hôtels indisponible : Google Places a refusé la requête.');
        }
        return failure('Recherche d’hôtels indisponible pour le moment.');
      }

      const parsed = googleHotelSearchResponseSchema.safeParse(await response.json());
      if (!parsed.success) {
        return failure('Recherche d’hôtels indisponible : réponse Google Places invalide.');
      }

      const placeIds = [...new Set((parsed.data.places ?? []).map((place) => place.id))].slice(
        0,
        pageSize
      );
      return hotelSearchOutputSchema.parse({ type: 'hotel_search', status: 'success', placeIds });
    } catch {
      // Ne jamais inclure l'erreur brute : elle peut contenir une URL ou une clé.
      return failure('Recherche d’hôtels indisponible pour le moment.');
    }
  },
  {
    name: 'hotelSearch',
    description:
      'Find Google Place IDs for hotels in a destination. For an overly vague request, ask once for relevant missing preferences: city, neighbourhood or landmark, hotel star classification and nightly budget with currency. Do not ask again for information already given, and proceed after the answer. Include a specified neighbourhood or landmark in city. Returns identifiers only, not names, photos, hotel star classification, nightly prices or availability; it cannot verify star or budget criteria.',
    schema: z.object({
      city: z.string().trim().min(1).max(120).describe('City or destination, including the neighbourhood or nearby landmark when specified, e.g. Paris near the Eiffel Tower'),
      country: z
        .string()
        .trim()
        .min(1)
        .max(120)
        .optional()
        .describe('Country to disambiguate the destination'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(6)
        .optional()
        .describe('Maximum number of hotels, from 1 to 6 (default: 4)'),
    }),
  }
);
