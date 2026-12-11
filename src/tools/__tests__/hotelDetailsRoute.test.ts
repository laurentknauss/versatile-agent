import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../../../assistant-ui/app/api/hotels/route';
import { hotelSearchOutputSchema as backendSchema } from '../hotelSearchSchema';
import {
  hotelDetailsResponseSchema,
  hotelSearchOutputSchema as frontendSchema,
} from '../../../assistant-ui/lib/hotel-search';

// These tests cover the Places adapter once the API session guard has succeeded.
vi.mock('../../../assistant-ui/lib/api-session', () => ({
  apiSession: async () => ({ userId: 'user_test' }),
}));
const fetchMock = vi.fn();
const request = (body: unknown, origin = 'http://localhost:3001') =>
  new Request('http://localhost:3001/api/hotels', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify(body),
  });

describe('hotel detail prototype', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('HOTEL_SEARCH_LOCAL', 'true');
    vi.stubEnv('GOOGLE_MAPS_API_KEY', 'test-only-key');
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('keeps the frontend and backend structured output contracts in sync', () => {
    const samples = [
      { type: 'hotel_search', status: 'ready', query: { city: 'Paris', limit: 2 } },
      { type: 'hotel_search', status: 'ready', query: { city: '', limit: 7 } },
      { type: 'hotel_search', status: 'success', placeIds: ['ChIJ-test'] },
      { type: 'hotel_search', status: 'success', placeIds: [] },
      { type: 'hotel_search', status: 'error', message: 'Indisponible' },
      { type: 'hotel_search', status: 'success', placeIds: Array(7).fill('id') },
      { type: 'hotel_search', status: 'error', message: '' },
    ];
    for (const sample of samples)
      expect(frontendSchema.safeParse(sample).success).toBe(
        backendSchema.safeParse(sample).success
      );
  });

  it('refuses production and malformed requests without calling Google', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect((await POST(request({ placeIds: ['id'] }))).status).toBe(404);
    vi.stubEnv('NODE_ENV', 'development');
    expect((await POST(request({ placeIds: ['../oops'] }))).status).toBe(400);
    expect((await POST(request({ placeIds: ['id', 'id'] }))).status).toBe(400);
    expect((await POST(request({ placeIds: ['id'] }, 'https://evil.example'))).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('accepts the browser origin when Next normalizes localhost in request.url', async () => {
    const normalized = new Request('http://localhost:3002/api/hotels', {
      method: 'POST',
      headers: {
        Host: '127.0.0.1:3002',
        Origin: 'http://127.0.0.1:3002',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ placeIds: [] }),
    });
    expect((await POST(normalized)).status).toBe(400); // origin accepted; empty list rejected
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('searches on the local frontend and retrieves details without exposing the key', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ places: [{ id: 'hotel-1' }] }),
    });
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ id: 'hotel-1', displayName: { text: 'Hôtel test' } }),
    });
    const response = await POST(request({ query: { city: 'Paris', country: 'France', limit: 2 } }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      hotels: [{ id: 'hotel-1', name: 'Hôtel test' }],
    });
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('https://places.googleapis.com/v1/places:searchText');
    expect(options.headers['X-Goog-FieldMask']).toBe('places.id');
    expect(JSON.parse(options.body)).toMatchObject({
      textQuery: 'hotels in Paris, France',
      pageSize: 2,
    });
    expect(url).not.toContain('test-only-key');
  });

  it('returns an error when the local search fails without leaking the key', async () => {
    fetchMock.mockRejectedValueOnce(new Error('test-only-key'));
    const response = await POST(request({ query: { city: 'Paris' } }));
    expect(response.status).toBe(502);
    expect(JSON.stringify(await response.json())).not.toContain('test-only-key');
  });

  it('retrieves details and a photo without putting the key in URLs or responses', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        id: 'ChIJ-test',
        displayName: { text: 'Hôtel de test' },
        formattedAddress: 'Paris',
        rating: 4.5,
        googleMapsUri: 'https://maps.google.com/example',
        attributions: [{ provider: 'Source', providerUri: 'https://example.org' }],
        photos: [
          {
            name: 'places/ChIJ-test/photos/photo_token',
            googleMapsUri: 'https://maps.google.com/photo',
            authorAttributions: [
              {
                displayName: 'Photo author',
                uri: '//maps.google.com/author',
                photoUri: '//lh3.googleusercontent.com/avatar',
              },
            ],
          },
        ],
      }),
    });
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ photoUri: 'https://lh3.googleusercontent.com/photo' }),
    });
    const response = await POST(request({ placeIds: ['ChIJ-test'] }));
    const data = hotelDetailsResponseSchema.parse(await response.json());
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(data.hotels[0]).toMatchObject({
      name: 'Hôtel de test',
      photo: {
        url: 'https://lh3.googleusercontent.com/photo',
        mapsUrl: 'https://maps.google.com/photo',
        authors: [{ name: 'Photo author' }],
      },
    });
    expect(JSON.stringify(data)).not.toContain('test-only-key');
    for (const [url, options] of fetchMock.mock.calls) {
      expect(url).not.toContain('test-only-key');
      expect(options.headers['X-Goog-Api-Key']).toBe('test-only-key');
      expect(options.cache).toBe('no-store');
    }
  });

  it('keeps the hotel when its photo fails and never renders a photo without its source link', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        id: 'id',
        displayName: { text: 'Hôtel' },
        photos: [
          { name: 'places/id/photos/token', googleMapsUri: 'https://maps.google.com/photo' },
        ],
      }),
    });
    fetchMock.mockRejectedValueOnce(new Error('failure'));
    const response = await POST(request({ placeIds: ['id'] }));
    expect(await response.json()).toMatchObject({
      hotels: [{ name: 'Hôtel', photo: null }],
      unavailable: 0,
    });
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        id: 'id',
        displayName: { text: 'Hôtel' },
        photos: [{ name: 'places/id/photos/token' }],
      }),
    });
    const second = await POST(request({ placeIds: ['id'] }));
    expect(await second.json()).toMatchObject({ hotels: [{ photo: null }] });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
