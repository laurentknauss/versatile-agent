import { z } from 'zod';

const metadataSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  symbol: z.string().min(1),
});

type CoinMetadata = { name: string; symbol: string };
type FetchMetadata = () => Promise<unknown>;

/** Cache process-local : une seule requête partagée, et aucun nom inventé en cas d'échec. */
export class CoinGeckoMetadataCache {
  private values = new Map<string, CoinMetadata>();
  private expiresAt = 0;
  private retryAt = 0;
  private inFlight: Promise<void> | null = null;

  constructor(
    private readonly fetchMetadata: FetchMetadata,
    private readonly ttlMs = 12 * 60 * 60 * 1000,
    private readonly retryDelayMs = 60 * 1000
  ) {}

  async get(): Promise<ReadonlyMap<string, CoinMetadata>> {
    const now = Date.now();
    if (now < this.expiresAt || now < this.retryAt) return this.values;

    this.inFlight ??= (async () => {
      try {
        const response = await this.fetchMetadata();
        if (!Array.isArray(response)) throw new Error('Invalid coin list');
        const values = new Map<string, CoinMetadata>();
        for (const item of response) {
          const result = metadataSchema.safeParse(item);
          if (result.success) {
            const { id, name, symbol } = result.data;
            values.set(id, { name, symbol });
          }
        }
        if (values.size === 0) throw new Error('Empty coin list');
        this.values = values;
        this.expiresAt = Date.now() + this.ttlMs;
        this.retryAt = 0;
      } catch {
        // Les cours restent utilisables si le catalogue est indisponible.
        this.retryAt = Date.now() + this.retryDelayMs;
      }
    })().finally(() => {
      this.inFlight = null;
    });

    await this.inFlight;
    return this.values;
  }
}
