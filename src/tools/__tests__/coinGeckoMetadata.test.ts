import { afterEach, describe, expect, it, vi } from 'vitest';
import { CoinGeckoMetadataCache } from '../coinGeckoMetadata';

afterEach(() => vi.useRealTimers());

describe('CoinGecko ID mapping', () => {
  it('maps arbitrary IDs to CoinGecko names and symbols, sharing concurrent requests', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue([
        { id: 'avalanche-2', name: 'Avalanche', symbol: 'avax' },
        { id: 'some-other-2', name: 'Other Coin', symbol: 'other' },
        { id: 'incomplete', name: 'Incomplete', symbol: '' },
        null,
      ]);
    const cache = new CoinGeckoMetadataCache(fetcher);
    const [a, b] = await Promise.all([cache.get(), cache.get()]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(a.get('avalanche-2')).toEqual({ name: 'Avalanche', symbol: 'avax' });
    expect(b.get('some-other-2')).toEqual({ name: 'Other Coin', symbol: 'other' });
    expect(a.has('incomplete')).toBe(false);
    await cache.get();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('returns no fabricated names and retries after a failed or invalid response', async () => {
    vi.useFakeTimers();
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([{ id: 'avalanche-2', name: 'Avalanche', symbol: 'avax' }]);
    const cache = new CoinGeckoMetadataCache(fetcher, 1000, 500);
    expect((await cache.get()).size).toBe(0);
    expect((await cache.get()).size).toBe(0);
    expect(fetcher).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(501);
    expect((await cache.get()).get('avalanche-2')?.name).toBe('Avalanche');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('retains the last valid mapping if a refresh fails', async () => {
    vi.useFakeTimers();
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce([{ id: 'bitcoin', name: 'Bitcoin', symbol: 'btc' }])
      .mockResolvedValueOnce({ error: 'invalid' });
    const cache = new CoinGeckoMetadataCache(fetcher, 1000, 500);
    expect((await cache.get()).get('bitcoin')?.name).toBe('Bitcoin');
    vi.advanceTimersByTime(1001);
    expect((await cache.get()).get('bitcoin')?.name).toBe('Bitcoin');
  });
});
