import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hotelSearchTool } from '../hotelSearchTool';
import { hotelSearchOutputSchema } from '../hotelSearchSchema';

const mockFetch = vi.hoisted(() => vi.fn());
vi.mock('node-fetch', () => ({ default: mockFetch }));

const previousKey = process.env.GOOGLE_MAPS_API_KEY;

describe('hotelSearchTool', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    process.env.GOOGLE_MAPS_API_KEY = 'test-only-key';
  });

  afterEach(() => {
    if (previousKey === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
    else process.env.GOOGLE_MAPS_API_KEY = previousKey;
  });

  it('validates the destination and limits the number of results', () => {
    expect(hotelSearchTool.schema.safeParse({ city: '  ' }).success).toBe(false);
    expect(hotelSearchTool.schema.safeParse({ city: 'Paris', limit: 0 }).success).toBe(false);
    expect(hotelSearchTool.schema.safeParse({ city: 'Paris', limit: 7 }).success).toBe(false);
    expect(
      hotelSearchTool.schema.safeParse({ city: 'Paris', country: 'France', limit: 3 }).success
    ).toBe(true);
  });

  it('requests only IDs and returns no name, photo or key, even if Google sends extra fields', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        places: [
          { id: 'place-1', displayName: { text: 'Hôtel privé' }, photos: [{ name: 'photo-1' }] },
          { id: 'place-2' },
          { id: 'place-1' },
        ],
      }),
    });
    const result = await hotelSearchTool.invoke({ city: 'Paris', country: 'France', limit: 3 });
    expect(result).toEqual({
      type: 'hotel_search',
      status: 'success',
      placeIds: ['place-1', 'place-2'],
    });
    expect(hotelSearchOutputSchema.safeParse(result).success).toBe(true);
    expect(JSON.stringify(result)).not.toContain('test-only-key');
    const [url, options] = mockFetch.mock.calls[0];
    expect(url).toBe('https://places.googleapis.com/v1/places:searchText');
    expect(options.headers['X-Goog-FieldMask']).toBe('places.id');
    expect(options.headers['X-Goog-Api-Key']).toBe('test-only-key');
    expect(JSON.parse(options.body)).toEqual({
      textQuery: 'hotels in Paris, France',
      includedType: 'hotel',
      strictTypeFiltering: true,
      pageSize: 3,
    });
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });

  it('preserves the validated structured output when LangChain wraps it as a ToolMessage', async () => {
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({ places: [{ id: 'place-1' }] }) });
    const message = await hotelSearchTool.invoke({
      type: 'tool_call',
      id: 'call-1',
      name: 'hotelSearch',
      args: { city: 'Paris' },
    });
    expect(typeof message.content).toBe('string');
    expect(hotelSearchOutputSchema.parse(JSON.parse(message.content as string))).toEqual({
      type: 'hotel_search',
      status: 'success',
      placeIds: ['place-1'],
    });
  });

  it('returns an empty list when there are no places', async () => {
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({}) });
    expect(await hotelSearchTool.invoke({ city: 'Paris' })).toEqual({
      type: 'hotel_search',
      status: 'success',
      placeIds: [],
    });
  });

  it('does not call Google without a configured key', async () => {
    delete process.env.GOOGLE_MAPS_API_KEY;
    expect(await hotelSearchTool.invoke({ city: 'Paris' })).toMatchObject({
      status: 'error',
      message: expect.stringContaining('non configurée'),
    });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('reports authorization, invalid responses and network failures without leaking details', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 403 });
    expect(await hotelSearchTool.invoke({ city: 'Paris' })).toMatchObject({
      status: 'error',
      message: expect.stringContaining('refusé'),
    });
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ places: 'invalid' }) });
    expect(await hotelSearchTool.invoke({ city: 'Paris' })).toMatchObject({
      status: 'error',
      message: expect.stringContaining('invalide'),
    });
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ places: [{ displayName: 'missing ID' }] }),
    });
    expect(await hotelSearchTool.invoke({ city: 'Paris' })).toMatchObject({
      status: 'error',
      message: expect.stringContaining('invalide'),
    });
    mockFetch.mockRejectedValueOnce(new Error('test-only-key'));
    const result = await hotelSearchTool.invoke({ city: 'Paris' });
    expect(hotelSearchOutputSchema.safeParse(result).success).toBe(true);
    expect(JSON.stringify(result)).not.toContain('test-only-key');
  });

  it('never returns more than the requested limit', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ places: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] }),
    });
    expect(await hotelSearchTool.invoke({ city: 'Paris', limit: 2 })).toEqual({
      type: 'hotel_search',
      status: 'success',
      placeIds: ['a', 'b'],
    });
  });
});
