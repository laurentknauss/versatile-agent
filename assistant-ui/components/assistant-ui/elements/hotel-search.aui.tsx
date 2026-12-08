'use client';

import { HotelIcon, MapPinIcon, StarIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  hotelDetailsResponseSchema,
  hotelSearchOutputSchema,
  type HotelDetails,
} from '@/lib/hotel-search';
import { asRecord } from '@/lib/tool-result';

type ViewState = { hotels: HotelDetails[]; unavailable: number } | { error: string } | null;

export function HotelSearchCards({ result }: { result: unknown }) {
  const parsed = hotelSearchOutputSchema.safeParse(asRecord(result));
  const output = parsed.success ? parsed.data : null;
  // Les recherches et les anciens IDs sont dans le thread ; les détails restent locaux.
  const payload =
    output?.status === 'ready'
      ? JSON.stringify({ query: output.query })
      : output?.status === 'success' && output.placeIds.length > 0
        ? JSON.stringify({ placeIds: output.placeIds })
        : '';
  const [loaded, setLoaded] = useState<{ payload: string; view: ViewState }>({
    payload: '',
    view: null,
  });
  const view = loaded.payload === payload ? loaded.view : null;

  useEffect(() => {
    if (!payload) return;
    const controller = new AbortController();
    // Le délai évite la double requête de l'effet StrictMode en développement.
    const timer = setTimeout(async () => {
      try {
        const response = await fetch('/api/hotels', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('unavailable');
        const result = hotelDetailsResponseSchema.safeParse(await response.json());
        if (!result.success) throw new Error('invalid');
        if (!controller.signal.aborted) setLoaded({ payload, view: result.data });
      } catch {
        if (!controller.signal.aborted)
          setLoaded({ payload, view: { error: 'Impossible de charger les détails des hôtels.' } });
      }
    }, 100);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [payload]);

  return (
    <section
      className="my-2 overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 text-slate-100"
      aria-label="Hôtels"
    >
      <div className="flex items-center gap-2 border-b border-slate-800 px-4 py-3">
        <HotelIcon aria-hidden className="size-4 text-amber-400" />
        <h3 className="text-sm font-semibold uppercase tracking-wide text-amber-300">Hôtels</h3>
      </div>
      {!output ? (
        <p className="p-4 text-sm text-slate-400">
          {result == null ? 'Recherche en cours…' : 'Résultat indisponible.'}
        </p>
      ) : output.status === 'error' ? (
        <p className="p-4 text-sm text-slate-400">{output.message}</p>
      ) : output.status === 'success' && output.placeIds.length === 0 ? (
        <p className="p-4 text-sm text-slate-400">Aucun hôtel trouvé.</p>
      ) : !view ? (
        <p className="p-4 text-sm text-slate-400">Chargement des hôtels…</p>
      ) : 'error' in view ? (
        <p className="p-4 text-sm text-slate-400">{view.error}</p>
      ) : (
        <div className="grid gap-3 p-4 sm:grid-cols-2">
          {view.hotels.length === 0 && view.unavailable === 0 && (
            <p className="text-sm text-slate-400">Aucun hôtel trouvé.</p>
          )}
          {view.hotels.map((hotel) => (
            <article
              key={hotel.id}
              className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900"
            >
              {hotel.photo && (
                <figure>
                  {/* URL éphémère Google, sans clé ; aucune optimisation/cache Next. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={hotel.photo.url}
                    alt={`Photo de ${hotel.name}`}
                    className="h-36 w-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                  <figcaption className="space-y-1 px-3 pt-2 text-xs text-slate-400">
                    {hotel.photo.authors.map((author, i) => (
                      <div key={`${author.name}-${i}`} className="flex items-center gap-1">
                        {author.avatar && (
                          <img
                            src={author.avatar}
                            alt=""
                            className="size-5 rounded-full"
                            referrerPolicy="no-referrer"
                          />
                        )}
                        {author.url ? (
                          <a
                            href={author.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline"
                          >
                            {author.name}
                          </a>
                        ) : (
                          author.name
                        )}
                      </div>
                    ))}
                    <a
                      href={hotel.photo.mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline"
                    >
                      Voir la photo sur Google Maps
                    </a>
                  </figcaption>
                </figure>
              )}
              <div className="space-y-2 p-3">
                <h4 className="font-semibold">{hotel.name}</h4>
                {hotel.address && (
                  <p className="flex gap-1 text-sm text-slate-400">
                    <MapPinIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
                    {hotel.address}
                  </p>
                )}
                {hotel.rating !== null && (
                  <p className="flex items-center gap-1 text-sm">
                    <StarIcon aria-hidden className="size-4 text-amber-400" />
                    {hotel.rating}/5
                    {hotel.ratingCount !== null && (
                      <span className="text-slate-400">({hotel.ratingCount} avis)</span>
                    )}
                  </p>
                )}
                {hotel.mapsUrl && (
                  <a
                    href={hotel.mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm text-sky-300 underline"
                  >
                    Voir l’établissement sur Google Maps
                  </a>
                )}
                {hotel.attributions.map((attribution, i) => (
                  <p key={`${attribution.name}-${i}`} className="text-xs text-slate-400">
                    {attribution.url ? (
                      <a
                        href={attribution.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline"
                      >
                        {attribution.name}
                      </a>
                    ) : (
                      attribution.name
                    )}
                  </p>
                ))}
              </div>
            </article>
          ))}
          {view.unavailable > 0 && (
            <p className="text-sm text-slate-400">Certains détails ne sont pas disponibles.</p>
          )}
        </div>
      )}
      <div className="px-[10px] pt-[10px] pb-[5px]">
        {/* Logo officiel Google Maps, conservé sans modification. */}
        <img
          src="/attribution/google-maps-white.svg"
          alt="Google Maps"
          className="h-[18px] w-auto"
        />
      </div>
    </section>
  );
}
