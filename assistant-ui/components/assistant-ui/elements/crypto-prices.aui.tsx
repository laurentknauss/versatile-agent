'use client';

import { CoinsIcon } from 'lucide-react';
import type { FC } from 'react';

import { formatCryptoPrice, parseCryptoPrices } from '@/lib/crypto-prices';
import { asMessage } from '@/lib/tool-result';

/** Prix ponctuels fournis par l'outil coinGeckoPrice, sans historique. */
export const CryptoPricesTable: FC<{ result: unknown }> = ({ result }) => {
  const data = parseCryptoPrices(result);
  const multipleCurrencies = (data?.currencies.length ?? 0) > 1;
  const showMarketCap =
    !multipleCurrencies && (data?.prices.some((coin) => coin.marketCap !== null) ?? false);
  const showVolume =
    !multipleCurrencies && (data?.prices.some((coin) => coin.volume24h !== null) ?? false);

  return (
    <section
      className="my-2 overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 text-slate-100 shadow-lg shadow-slate-950/40"
      aria-label="Cours des cryptomonnaies"
    >
      <div className="flex items-center gap-2 border-b border-slate-800 px-4 py-3">
        <CoinsIcon aria-hidden className="size-4 text-amber-400" />
        <h3 className="text-sm font-semibold tracking-wide text-amber-300 uppercase">
          Cours des cryptomonnaies
        </h3>
        <span className="ml-auto text-xs text-slate-400">CoinGecko</span>
      </div>
      {!data ? (
        <p className="px-4 py-3 text-sm text-slate-400">
          {asMessage(result) ??
            (result == null ? 'Chargement des cours…' : 'Données de cours indisponibles.')}
        </p>
      ) : data.prices.length === 0 ? (
        <p className="px-4 py-3 text-sm text-slate-400">
          Aucun cours disponible pour cette demande.
        </p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[19rem] border-collapse text-left text-sm">
              <thead>
                <tr className="text-[10px] tracking-[0.14em] text-amber-200/60 uppercase">
                  <th scope="col" className="px-4 py-2.5 font-medium">
                    Crypto
                  </th>
                  {data.currencies.map((currency) => (
                    <th
                      key={currency}
                      scope="col"
                      className="px-4 py-2.5 text-right font-medium whitespace-nowrap"
                    >
                      Prix · {currency.toUpperCase()}
                    </th>
                  ))}
                  {!multipleCurrencies && (
                    <th
                      scope="col"
                      className="px-4 py-2.5 text-right font-medium whitespace-nowrap"
                    >
                      Variation 24 h
                    </th>
                  )}
                  {showMarketCap && (
                    <th
                      scope="col"
                      className="px-4 py-2.5 text-right font-medium whitespace-nowrap"
                    >
                      Capitalisation · {data.currencies[0]?.toUpperCase()}
                    </th>
                  )}
                  {showVolume && (
                    <th
                      scope="col"
                      className="px-4 py-2.5 text-right font-medium whitespace-nowrap"
                    >
                      Volume 24 h · {data.currencies[0]?.toUpperCase()}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {data.prices.map((coin) => (
                  <tr
                    key={coin.coinId}
                    className="border-t border-slate-800/70 odd:bg-slate-900/40"
                  >
                    <th scope="row" className="px-4 py-3 font-medium text-slate-100">
                      {coin.name}
                    </th>
                    {data.currencies.map((currency) => (
                      <td
                        key={currency}
                        className="px-4 py-3 text-right font-mono whitespace-nowrap tabular-nums"
                      >
                        {coin.prices[currency] == null
                          ? '—'
                          : formatCryptoPrice(coin.prices[currency])}
                      </td>
                    ))}
                    {!multipleCurrencies && (
                      <td
                        className={`px-4 py-3 text-right font-mono whitespace-nowrap tabular-nums ${coin.change24hPercent == null ? 'text-slate-500' : coin.change24hPercent > 0 ? 'text-emerald-400' : coin.change24hPercent < 0 ? 'text-rose-400' : 'text-slate-300'}`}
                      >
                        {coin.change24hPercent == null
                          ? '—'
                          : `${coin.change24hPercent > 0 ? '+' : ''}${formatCryptoPrice(coin.change24hPercent)} %`}
                      </td>
                    )}
                    {showMarketCap && (
                      <td className="px-4 py-3 text-right font-mono whitespace-nowrap tabular-nums">
                        {coin.marketCap === null ? '—' : formatCryptoPrice(coin.marketCap)}
                      </td>
                    )}
                    {showVolume && (
                      <td className="px-4 py-3 text-right font-mono whitespace-nowrap tabular-nums">
                        {coin.volume24h === null ? '—' : formatCryptoPrice(coin.volume24h)}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {multipleCurrencies && (
            <p className="border-t border-slate-800 px-4 py-2 text-xs text-slate-400">
              Variation, capitalisation et volume non affichés : leur devise n’est pas précisée dans
              le résultat.
            </p>
          )}
        </>
      )}
    </section>
  );
};
