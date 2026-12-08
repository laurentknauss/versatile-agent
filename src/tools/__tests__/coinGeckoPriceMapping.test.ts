import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockFetch = vi.hoisted(() => vi.fn());
vi.mock('node-fetch', () => ({ default: mockFetch }));

describe('coinGeckoPrice mapping', () => {
  beforeEach(() => {
    vi.resetModules();
    mockFetch.mockReset();
  });

  it('joins official names by ID for any returned coin', async () => {
    mockFetch.mockImplementation(async (url: string) => ({
      ok: true,
      json: async () =>
        url.includes('/coins/list')
          ? [
              { id: 'avalanche-2', name: 'Avalanche', symbol: 'avax' },
              { id: 'other-2', name: 'Other Token', symbol: 'oth' },
            ]
          : { 'avalanche-2': { usd: 5.66 }, 'other-2': { usd: 2 } },
    }));
    const { coinGeckoPriceTool } = await import('../geckoTool');
    const result = await coinGeckoPriceTool.invoke({ coinIds: 'avalanche-2,other-2' });
    expect(result).toMatchObject({
      prices: [
        { coinId: 'avalanche-2', name: 'Avalanche', symbol: 'AVAX', price_usd: 5.66 },
        { coinId: 'other-2', name: 'Other Token', symbol: 'OTH', price_usd: 2 },
      ],
    });
  });

  it('keeps price data when the mapping service is unavailable', async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (url.includes('/coins/list')) throw new Error('offline');
      return { ok: true, json: async () => ({ 'example-2': { usd: 1.23 } }) };
    });
    const { coinGeckoPriceTool } = await import('../geckoTool');
    const result = await coinGeckoPriceTool.invoke({ coinIds: 'example-2' });
    expect(result).toMatchObject({ prices: [{ coinId: 'example-2', price_usd: 1.23 }] });
    expect((result as { prices: Record<string, unknown>[] }).prices[0]).not.toHaveProperty('name');
  });
});
