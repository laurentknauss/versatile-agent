import { z } from 'zod';
import { apiSession } from '../../../lib/api-session';
import {
  hotelDetailsResponseSchema,
  hotelSearchRequestSchema,
  type HotelDetails,
} from '../../../lib/hotel-search';

// Prototype local uniquement. À remplacer par une authentification et une
// limitation de débit avant toute exposition : ces appels sont facturables.
const headers = { 'Cache-Control': 'no-store, private' };
const placeIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,512}$/);
const requestSchema = z.union([
  z.object({ placeIds: z.array(placeIdSchema).min(1).max(6) }),
  z.object({ query: hotelSearchRequestSchema }),
]);
const searchResponseSchema = z.object({
  places: z
    .array(z.object({ id: placeIdSchema }))
    .max(20)
    .optional(),
});
const authorSchema = z.object({
  displayName: z.string().min(1),
  uri: z.string().optional(),
  photoUri: z.string().optional(),
});
const placeSchema = z.object({
  id: z.string().min(1),
  displayName: z.object({ text: z.string().min(1) }),
  formattedAddress: z.string().optional(),
  rating: z.number().min(1).max(5).optional(),
  userRatingCount: z.number().int().nonnegative().optional(),
  googleMapsUri: z.string().optional(),
  attributions: z
    .array(z.object({ provider: z.string(), providerUri: z.string().optional() }))
    .optional(),
  photos: z
    .array(
      z.object({
        name: z.string(),
        googleMapsUri: z.string().optional(),
        authorAttributions: z.array(authorSchema).optional(),
      })
    )
    .optional(),
});
const photoResponseSchema = z.object({ photoUri: z.string() });

function safeHttps(input?: string): string | null {
  if (!input) return null;
  try {
    const url = new URL(input.startsWith('//') ? `https:${input}` : input);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}
function googleImageUrl(input?: string): string | null {
  const url = safeHttps(input);
  if (!url) return null;
  const host = new URL(url).hostname;
  return host === 'googleusercontent.com' || host.endsWith('.googleusercontent.com') ? url : null;
}

async function searchPlaces(
  query: z.infer<typeof hotelSearchRequestSchema>,
  key: string
): Promise<string[]> {
  const response = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': key,
      'X-Goog-FieldMask': 'places.id',
    },
    body: JSON.stringify({
      textQuery: `hotels in ${[query.city, query.country].filter(Boolean).join(', ')}`,
      includedType: 'hotel',
      strictTypeFiltering: true,
      pageSize: query.limit ?? 4,
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error('Hotel search failed');
  const parsed = searchResponseSchema.parse(await response.json());
  return [...new Set((parsed.places ?? []).map((place) => place.id))].slice(0, query.limit ?? 4);
}

async function details(id: string, key: string): Promise<HotelDetails | null> {
  try {
    const response = await fetch(
      `https://places.googleapis.com/v1/places/${encodeURIComponent(id)}?languageCode=fr`,
      {
        headers: {
          'X-Goog-Api-Key': key,
          'X-Goog-FieldMask':
            'id,displayName,formattedAddress,rating,userRatingCount,googleMapsUri,attributions,photos',
        },
        cache: 'no-store',
        signal: AbortSignal.timeout(10_000),
      }
    );
    if (!response.ok) return null;
    const parsed = placeSchema.safeParse(await response.json());
    if (!parsed.success || parsed.data.id !== id) return null;
    const place = parsed.data;
    let photo: HotelDetails['photo'] = null;
    // Ne pas afficher une photo sans lien vers la photo source sur Google Maps.
    const candidate = place.photos?.find((item) => {
      const prefix = `places/${id}/photos/`;
      return (
        item.name.startsWith(prefix) &&
        /^[A-Za-z0-9_-]+$/.test(item.name.slice(prefix.length)) &&
        safeHttps(item.googleMapsUri)
      );
    });
    if (candidate) {
      try {
        const source = safeHttps(candidate.googleMapsUri);
        const media = await fetch(
          `https://places.googleapis.com/v1/${candidate.name}/media?maxWidthPx=600&skipHttpRedirect=true`,
          {
            headers: { 'X-Goog-Api-Key': key },
            cache: 'no-store',
            signal: AbortSignal.timeout(10_000),
          }
        );
        if (media.ok && source) {
          const result = photoResponseSchema.safeParse(await media.json());
          const url = result.success ? googleImageUrl(result.data.photoUri) : null;
          if (url)
            photo = {
              url,
              mapsUrl: source,
              authors: (candidate.authorAttributions ?? []).map((author) => ({
                name: author.displayName,
                url: safeHttps(author.uri),
                avatar: googleImageUrl(author.photoUri),
              })),
            };
        }
      } catch {
        // Une photo indisponible ne doit pas faire disparaître l'établissement.
      }
    }
    return {
      id,
      name: place.displayName.text,
      address: place.formattedAddress ?? null,
      rating: place.rating ?? null,
      ratingCount: place.userRatingCount ?? null,
      mapsUrl: safeHttps(place.googleMapsUri),
      attributions: (place.attributions ?? []).map((a) => ({
        name: a.provider,
        url: safeHttps(a.providerUri),
      })),
      photo,
    };
  } catch {
    // Aucune erreur brute : elle pourrait contenir des données privées ou une clé.
    return null;
  }
}

export async function POST(request: Request) {
  if (process.env.NODE_ENV !== 'development' || process.env.HOTEL_SEARCH_LOCAL !== 'true') {
    return Response.json({ error: 'Prototype hôtels désactivé.' }, { status: 404, headers });
  }
  const session = await apiSession(request);
  if (session instanceof Response) return session;
  const origin = request.headers.get('origin');
  if (origin) {
    try {
      // Next peut reconstruire request.url avec « localhost » même lorsque le
      // navigateur utilise 127.0.0.1. Le Host reçu reflète l'origine demandée.
      const url = new URL(request.url);
      const host = request.headers.get('host');
      const expectedOrigin = host ? new URL(`${url.protocol}//${host}`).origin : url.origin;
      if (origin !== expectedOrigin) throw new Error('origin mismatch');
    } catch {
      return Response.json({ error: 'Origine non autorisée.' }, { status: 403, headers });
    }
  }
  const key = process.env.GOOGLE_MAPS_API_KEY?.trim();
  if (!key)
    return Response.json({ error: 'Clé Google Places non configurée.' }, { status: 503, headers });
  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return Response.json({ error: 'Requête invalide.' }, { status: 400, headers });
  }
  const parsed = requestSchema.safeParse(input);
  if (
    !parsed.success ||
    ('placeIds' in parsed.data &&
      new Set(parsed.data.placeIds).size !== parsed.data.placeIds.length)
  ) {
    return Response.json({ error: 'Recherche invalide.' }, { status: 400, headers });
  }
  let placeIds: string[];
  try {
    placeIds =
      'placeIds' in parsed.data ? parsed.data.placeIds : await searchPlaces(parsed.data.query, key);
  } catch {
    return Response.json(
      { error: 'Recherche Google Places indisponible.' },
      { status: 502, headers }
    );
  }
  const results = await Promise.all(placeIds.map((id) => details(id, key)));
  const hotels = results.filter((hotel): hotel is HotelDetails => hotel !== null);
  const payload = hotelDetailsResponseSchema.parse({
    hotels,
    unavailable: results.length - hotels.length,
  });
  return Response.json(payload, { headers });
}
