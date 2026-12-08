import { asRecord, unwrapToolResult } from './tool-result';

export type CryptoPrice = {
  coinId: string;
  name: string;
  prices: Record<string, number>;
  change24hPercent: number | null;
  marketCap: number | null;
  volume24h: number | null;
};

export type CryptoPrices = { currencies: string[]; prices: CryptoPrice[] };

/** Normalise la réponse de coinGeckoPrice, y compris les résultats sérialisés par LangGraph. */
export function parseCryptoPrices(result: unknown): CryptoPrices | null {
  const record = asRecord(result) ?? asRecord(unwrapToolResult(result));
  if (!record || record['type'] !== 'crypto_prices' || !Array.isArray(record['prices'])) {
    return null;
  }

  const currencies =
    typeof record['vsCurrencies'] === 'string'
      ? [
          ...new Set(
            record['vsCurrencies']
              .split(',')
              .map((currency) => currency.trim().toLowerCase())
              .filter(Boolean)
          ),
        ]
      : [];
  const prices: CryptoPrice[] = [];
  for (const value of record['prices']) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) continue;
    const row = value as Record<string, unknown>;
    if (typeof row['coinId'] !== 'string' || !row['coinId'].trim()) continue;
    const coinPrices: Record<string, number> = {};
    for (const [key, price] of Object.entries(row)) {
      if (!key.startsWith('price_') || typeof price !== 'number' || !Number.isFinite(price))
        continue;
      const currency = key.slice('price_'.length).toLowerCase();
      if (!currency) continue;
      coinPrices[currency] = price;
      if (!currencies.includes(currency)) currencies.push(currency);
    }
    const change = row['change24hPercent'];
    const marketCap = row['marketCap'];
    const volume = row['volume24h'];
    const name = typeof row['name'] === 'string' ? row['name'].trim() : '';
    const symbol = typeof row['symbol'] === 'string' ? row['symbol'].trim().toUpperCase() : '';
    // Les anciens résultats fabriquaient un nom à partir de l'ID ; ne le présentons pas comme officiel.
    const synthesizedName = row['coinId'].replace(/-/g, ' ').toUpperCase();
    const trustedName = name && (symbol || name !== synthesizedName) ? name : '';
    prices.push({
      coinId: row['coinId'],
      name: trustedName
        ? symbol
          ? `${trustedName} (${symbol})`
          : trustedName
        : `ID CoinGecko : ${row['coinId']}`,
      prices: coinPrices,
      change24hPercent: typeof change === 'number' && Number.isFinite(change) ? change : null,
      marketCap: typeof marketCap === 'number' && Number.isFinite(marketCap) ? marketCap : null,
      volume24h: typeof volume === 'number' && Number.isFinite(volume) ? volume : null,
    });
  }
  return { currencies, prices };
}

export function formatCryptoPrice(price: number): string {
  return new Intl.NumberFormat(
    'fr-FR',
    Math.abs(price) > 0 && Math.abs(price) < 1
      ? { maximumSignificantDigits: 6 }
      : { maximumFractionDigits: 2 }
  ).format(price);
}
