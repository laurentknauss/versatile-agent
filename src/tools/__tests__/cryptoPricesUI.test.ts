import { describe, expect, it } from 'vitest';
import { formatCryptoPrice, parseCryptoPrices } from '../../../assistant-ui/lib/crypto-prices';

describe('crypto price table data', () => {
  const data = {
    type: 'crypto_prices',
    vsCurrencies: 'usd',
    prices: [
      {
        coinId: 'bitcoin',
        name: 'Bitcoin',
        symbol: 'btc',
        price_usd: 65000.5,
        change24hPercent: 0,
        marketCap: 1000,
        volume24h: 0,
      },
      {
        coinId: 'ethereum',
        name: 'Ethereum',
        symbol: 'eth',
        price_usd: 2500,
        change24hPercent: -1.2,
      },
    ],
  };

  it('parses a serialized ToolMessage and preserves zero changes', () => {
    const parsed = parseCryptoPrices({ content: JSON.stringify(data) });
    expect(parsed?.currencies).toEqual(['usd']);
    expect(parsed?.prices[0]).toEqual({
      coinId: 'bitcoin',
      name: 'Bitcoin (BTC)',
      prices: { usd: 65000.5 },
      change24hPercent: 0,
      marketCap: 1000,
      volume24h: 0,
    });
  });

  it('parses JSON wrapped in text content blocks', () => {
    expect(
      parseCryptoPrices({ content: [{ type: 'text', text: JSON.stringify(data) }] })?.prices
    ).toHaveLength(2);
  });

  it('preserves the requested currencies even if a price is absent', () => {
    const parsed = parseCryptoPrices({ ...data, vsCurrencies: 'usd,eur' });
    expect(parsed?.currencies).toEqual(['usd', 'eur']);
    expect(parsed?.prices[0]?.prices['eur']).toBeUndefined();
  });

  it('handles empty, malformed and error results', () => {
    expect(parseCryptoPrices({ ...data, prices: [] })?.prices).toEqual([]);
    expect(
      parseCryptoPrices({ ...data, prices: [null, {}, { coinId: 'x', price_usd: NaN }] })?.prices
    ).toEqual([
      {
        coinId: 'x',
        name: 'ID CoinGecko : x',
        prices: {},
        change24hPercent: null,
        marketCap: null,
        volume24h: null,
      },
    ]);
    expect(parseCryptoPrices('Erreur CoinGecko')).toBeNull();
    expect(parseCryptoPrices({ type: 'other', prices: [] })).toBeNull();
  });

  it('displays CoinGecko names and symbols without deriving names from IDs', () => {
    const parsed = parseCryptoPrices({
      ...data,
      prices: [
        {
          coinId: 'avalanche-2',
          name: 'Avalanche',
          symbol: 'avax',
          price_usd: 5.66,
          marketCap: 2530355645,
        },
        { coinId: 'another-2', name: 'Another Token', symbol: 'abc', price_usd: 10 },
        { coinId: 'unknown-2', name: 'UNKNOWN 2', price_usd: 1 },
      ],
    });
    expect(parsed?.prices[0]).toMatchObject({
      coinId: 'avalanche-2',
      name: 'Avalanche (AVAX)',
      prices: { usd: 5.66 },
      marketCap: 2530355645,
    });
    expect(parsed?.prices[1]?.name).toBe('Another Token (ABC)');
    expect(parsed?.prices[2]?.name).toBe('ID CoinGecko : unknown-2');
  });

  it('does not round very small prices to zero', () => {
    expect(formatCryptoPrice(0.000000123456)).not.toBe('0');
    expect(formatCryptoPrice(0)).toBe('0');
  });
});
