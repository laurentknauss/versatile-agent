# Versatile Agent — LangGraph + assistant-ui

[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript)](https://www.typescriptlang.org/)
[![LangGraph](https://img.shields.io/badge/LangGraph-1.4-blue)](https://langchain-ai.github.io/langgraphjs/)
[![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js)](https://nextjs.org/)
[![assistant-ui](https://img.shields.io/badge/assistant--ui-latest-purple)](https://assistant-ui.com/)
[![Generative UI](https://img.shields.io/badge/generative--UI-4%20rendus-8b5cf6)](assistant-ui/app/toolkit.tsx)
[![createAgent v1](https://img.shields.io/badge/LangGraph-v1%20createAgent-brightgreen)](https://github.com/laurentknauss/versatile-agent/tree/main)
[![pnpm](https://img.shields.io/badge/pnpm-12.3-F69220?logo=pnpm)](https://pnpm.io/)
[![Tests](https://img.shields.io/badge/tests-176%20passing-success)](src/tools/__tests__)
[![License](https://img.shields.io/badge/license-MIT-green)](package.json)

> **En clair : vous discutez avec un agent qui répond en français en allant chercher l'information là où elle se trouve — météo, crypto, cinéma, vols, recherche web, votre compte Stripe, vos PDF importés — et qui se souvient de vous d'une conversation à l'autre. Certains outils dessinent leur propre carte dans le fil plutôt que d'afficher du texte brut.**
>
> Sous le capot : monorepo frontend + backend — agent LangGraph v1 (`createAgent`, 18 outils) et interface de chat ChatGPT-like (assistant-ui + Next.js 16) : streaming, historique des conversations, 176 tests Vitest, pnpm.

_Generative UI — un rendu dédié par outil (démo vidéo, 25 s) :_

https://github.com/user-attachments/assets/95eb4911-32a4-4da4-8d0b-dcd5f52c09fc

_Fiche cinéma, suivi de vol en direct, carte météo._

| Côté            | Contenu                                                                                                                                                                                        |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **⚙️ Backend**  | Agent LangGraph v1 dans `src/` + `langgraph.json` — `createAgent`, DeepSeek Flash, **18 outils**, mémoire long terme en MongoDB (module du repo), pas de `StateGraph` manuel                   |
| **🖥️ Frontend** | Landing page **ChatGPT-like** dans `assistant-ui/` — Next.js 16, **Generative UI** (une carte par outil rendu), sidebar d'historique (lister / renommer / supprimer), streaming SSE, proxy API |

---

## 🌿 Branches — quelle version lire ?

| Branche                    | Version LangGraph                                                                                     | Statut                                        |
| -------------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| **`main`** (cette branche) | **v1 — `createAgent()`** : boucle ReAct intégrée, middleware, mémoire long terme en MongoDB           | **Production** — le code à lire et à exécuter |
| **`dev`**                  | **v0 — `StateGraph` manuel** : nœuds `agent`/`tools`, `shouldContinue`, export `graph`, `MemorySaver` | Archive obsolète, trace de la migration       |

La migration s'est faite dans ce sens : **la v1 est passée en production sur `main`**, la v0 reste sur `dev`.

---

## ✨ Fonctionnalités

| Capacité                  | Détail                                                                                                                                                                                                                             |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **🧠 Agent IA**           | DeepSeek Flash (`deepseek-flash`) via `ChatDeepSeek`, cycle ReAct outillé par `createAgent()`                                                                                                                                      |
| **🌤️ Météo**              | Prévisions enrichies (vent, humidité, pluie, ressenti, probabilité de précipitations) via OpenWeatherMap                                                                                                                           |
| **🪙 Crypto**             | Prix et market data via CoinGecko (multi-devises, filtres catégorie / IDs, multi-timeframe, pagination)                                                                                                                            |
| **🎬 Cinéma**             | Recherche dans la base TMDB — titre, date de sortie, note, résumé localisé, URL d'affiche                                                                                                                                          |
| **🔍 Recherche web**      | Recherche web via Tavily                                                                                                                                                                                                           |
| **💳 Stripe**             | Compte, solde, clients, paiements (API Stripe)                                                                                                                                                                                     |
| **📄 Documents**          | Lecture des PDF **importés dans la conversation** (bouton « + » du composeur) : texte intégral ou pages choisies, recherche d'un mot-clé avec son contexte                                                                         |
| **🧮 Utilitaires**        | Heure locale courante, nombre aléatoire dans un intervalle                                                                                                                                                                         |
| **🧠 Mémoire long terme** | `saveMemory` / `recallMemories` / `deleteMemory` dans la collection Mongo `memories` (module du projet), rappel automatique avant chaque réponse                                                                                   |
| **⏱️ Résilience réseau**  | Échéance sur **chaque** appel sortant : 15 s par requête HTTP, 10 s × 1 retry pour Stripe, 5 s / 20 s pour MongoDB                                                                                                                 |
| **💬 Chat UI**            | Interface assistant-ui (Next.js 16), appels d'outils masqués puis remplacés par la carte de l'outil rendu                                                                                                                          |
| **📜 Threads**            | Historique persistant des conversations (sidebar : lister, renommer, supprimer)                                                                                                                                                    |
| **🎙️ Dictée vocale**      | Micro du composer (`WebSpeechDictationAdapter`) : la voix est transcrite dans le champ de saisie, en français                                                                                                                      |
| **✈️ Aviation**           | Vol en temps réel (`flightTracker`), départs/arrivées d'un aéroport (`airportBoard`), résolution de codes (`aviationLookup`) via AirLabs                                                                                           |
| **🎨 Generative UI**      | 4 outils rendus affichent une carte dédiée — aéroport (FIDS), météo (ciel piloté par la donnée), vol (radar), cinéma (fiche séance) — et le prompt système interdit au modèle de recopier les valeurs déjà affichées par une carte |

### 🎙️ Dictée vocale — deux contraintes

Le micro du composer s'appuie sur la **Web Speech API** du navigateur (`WebSpeechDictationAdapter`) :

1. **Contexte sécurisé obligatoire** — l'API n'est exposée que sur `https://` ou `localhost`. Servie en HTTP
   sur un domaine, l'application affiche toujours le micro mais la reconnaissance reste muette.
2. **Chrome / Edge** — Firefox n'implémente pas `SpeechRecognition` : le micro y reste sans effet.
   Sur Chrome, la transcription passe par le service de reconnaissance de Google, donc l'audio quitte la machine.

---

## 🏗️ Architecture

```
versatile-agent/
├── src/
│   ├── agentWithTools.ts     ← Agent LangGraph v1 (createAgent + tools + modération)
│   ├── memory/               ← Mémoire long terme (memoryStore.ts : collection Mongo du projet)
│   └── tools/                ← Boîte à outils modulaire
│       ├── tools.ts          ← Agrégateur : ALL_TOOLS_LIST (les 18 outils exposés)
│       ├── weatherTool.ts    ← OpenWeatherMap
│       ├── geckoTool.ts      ← CoinGecko (coinGeckoPrice, coinGeckoMarket)
│       ├── movieTool.ts      ← TMDB (tmdbSearch)
│       ├── tavilyTool.ts     ← Recherche web
│       ├── stripeTool.ts     ← Stripe (4 outils)
│       ├── pdfReader.ts      ← Lecture PDF
│       ├── memoryTools.ts    ← Mémoire long terme (saveMemory, recallMemories)
│       ├── currentTimeTool.ts
│       ├── randomNumberTool.ts ← Nombre aléatoire dans un intervalle
│       ├── __tests__/        ← Tests Vitest des outils (fixtures/)
│       └── types/            ← Types par outil (gecko, weather, movie, stripe, pdf, common)
├── assistant-ui/             ← Frontend Next.js 16 + assistant-ui
│   ├── app/
│   │   ├── page.tsx          ← Page principale (chat)
│   │   ├── toolkit.tsx       ← Generative UI : nom d'outil → composant de rendu
│   │   └── api/[..._path]/   ← Proxy API vers LangGraph
│   ├── components/assistant-ui/elements/
│   │   ├── airport-board.aui.tsx   ← Tableau d'aéroport (FIDS)
│   │   ├── weather-card.aui.tsx    ← Météo (ciel piloté par la donnée)
│   │   ├── flight-tracker.aui.tsx  ← Suivi de vol (carte + anneau de progression)
│   │   ├── movie-card.aui.tsx      ← Cinéma TMDB (affiche + fiche séance)
│   │   ├── border-beam.tsx         ← Comète de bordure (portage Magic UI sans dépendance)
│   │   └── tool-fallback.aui.tsx   ← Rendu générique des outils non rendus
│   └── lib/tool-result.ts    ← Déballage des résultats d'outils (objet ou message d'échec)
├── okf/                      ← Documentation locale (Open Knowledge Format)
├── .env.example              ← Variables d'environnement (template)
├── langgraph.json            ← Config LangGraph CLI
├── vitest.config.ts          ← Config Vitest
└── pnpm-workspace.yaml       ← Monorepo pnpm
```

### Flux de messages

```
Utilisateur → assistant-ui (Next.js 16) → proxy API → LangGraph · createAgent · deepseek-flash
                                                            │
                                                      ┌─────┴─────┐
                                                      │   Agent   │  cycle ReAct
                                                      └─────┬─────┘
                                                            │ tool_calls
      ┌──────────────┬──────────────┬──────────────┬─────────┴────────┬──────────────┐
      ▼              ▼              ▼              ▼                  ▼              ▼
  openWeatherMap  coinGecko×2    tmdbSearch    tavilySearch      stripe×4        readPdf
      │
      └──► Mongo `memories` : saveMemory / recallMemories / deleteMemory  →  réponse streaming → Chat UI
```

### Sorties structurées

Chaque outil renvoie des **données structurées** plutôt qu'un texte déjà mis en forme : le modèle
interprète les valeurs directement, sans avoir à les découper, ce qui réduit les erreurs de lecture.
Deux exceptions assumées : `stripeTool` renvoie un rapport texte prêt à lire, et `pdfReader` un objet
`{ success, totalPages, text, matches }`. Quand un outil rencontre un problème métier (ville inconnue,
titre introuvable, clé invalide), il renvoie une **phrase courte** au modèle au lieu de lever une
exception — le tour d'agent continue.

**Exemple — `weatherTool` :**

```typescript
{
  location: { city: "Paris", country: "FR" },
  forecastDaysRequested: 3,
  forecastDaysReturned: 2,
  forecastStarting: "tomorrow",  // J+1 : le jour courant est ignoré
  forecast: [
    {
      date: "2026-06-02",
      temperature: { averageCelsius: 22, minCelsius: 20, maxCelsius: 24, feelsLikeCelsius: 21 },
      weather: "pluie légère",
      wind: { speedKmh: 18, directionDegrees: 220, direction: "↗️ SW" },
      humidityPercent: 72,
      rainMm: 1.2,
      precipitationProbabilityPercent: 60,
    },
  ],
}
```

Les autres outils renvoient la même forme : un objet nommé par son type (`crypto_prices`,
`movie_search`…), prêt à interpréter — jamais une chaîne de caractères à découper.

---

## 🎨 Generative UI — une carte par outil

Un appel d'outil n'affiche pas de JSON : le résultat est **typé par le nom de l'outil** puis confié à
un composant React qui en fait une carte. Le graphe exécute l'outil, le navigateur ne fait que le
rendre.

```
tool_call "airportBoard" ──► graphe LangGraph (src/tools/*) ──► payload JSON
                                    │
          app/toolkit.tsx ──────────┘  airportBoard → render: <AirportBoardTable args result />
                                    │
                                    ▼
                          carte rendue dans le fil de discussion
```

`defineToolkit()` (`assistant-ui/app/toolkit.tsx`) associe chaque nom d'outil à son rendu, et
`externalTool()` déclare que l'exécution reste côté graphe : aucun schéma publié, aucun exécuteur
dans le bundle client. Les outils sans rendu dédié retombent sur `tool-fallback.aui.tsx` — la carte
n'apparaît pas, la réponse de l'agent reste.

| Outil            | Carte                     | Ce qui pilote le rendu                                                                                                                                                                                                                                                    |
| ---------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `airportBoard`   | Tableau d'aéroport (FIDS) | Noir ardoise et rail ambre, heures en `font-mono`, états en pastilles (posé / parti, retardé, annulé), codeshares fusionnés sur la ligne du vol réellement opéré                                                                                                          |
| `openWeatherMap` | Météo multi-jours         | **Le ciel suit la donnée** : le dégradé de la condition la plus marquante des jours affichés passe sous un voile ardoise très sombre qui tranche avec le fond bleu de la page — rais de lumière sur ciel dégagé, rideau de pluie, flocons ou flash d'orage selon la météo |
| `flightTracker`  | Suivi de vol              | Tracé pointillé parcouru par un point lumineux animé, **anneau de progression** du trajet (82 % sur la capture), tuiles de télémétrie (position, altitude, vitesse, cap) et fiche appareil (immatriculation, code hex, dernier signal ADS-B)                              |
| `tmdbSearch`     | Fiche séance cinéma       | Affiche TMDB, année en très gros et « sorti il y a N ans », anneau de note coloré par le score, accent **par époque** (classique / argentique / moderne / numérique), vignettes des autres résultats                                                                      |

### Démo

La démo vidéo est **en haut de ce README** : elle enchaîne trois cartes rendues en situation
(cinéma, vol, météo). Le tableau d'aéroport s'obtient depuis la
pastille « Agent vols en direct » de la landing page.

### Requêtes de démonstration

| Question                                                                 | Outil            | Carte             |
| ------------------------------------------------------------------------ | ---------------- | ----------------- |
| _« Quand le Fabuleux Destin d'Amélie Poulain est-il sorti au cinéma ? »_ | `tmdbSearch`     | Fiche séance      |
| _« Où se trouve le vol U24573 en ce moment ? »_                          | `flightTracker`  | Suivi de vol      |
| _« Quel temps fera-t-il à Paris sur les 3 prochains jours ? »_           | `openWeatherMap` | Météo multi-jours |

### Animations : portées, pas importées

La comète qui parcourt le cadre (`BorderBeam`), les rais de lumière et le balayage du radar sont
**écrits dans le dépôt** (`assistant-ui/components/assistant-ui/elements/border-beam.tsx`, keyframes
dans `app/globals.css`) plutôt qu'importés de Magic UI : les composants d'origine exigent `motion`, et
le projet suit déjà ce patron avec son propre `shine-border.tsx`. Aucune dépendance ajoutée, donc
aucun poids supplémentaire dans le bundle client.

---

## 🚀 Quick Start

### Prérequis

- **Node.js ≥ 20**
- **pnpm 12.3** — `corepack enable` suffit (version épinglée dans `package.json › packageManager`)
- Des **clés API** (voir `.env.example` et le tableau ci-dessous)

### Installation

```bash
git clone https://github.com/laurentknauss/versatile-agent.git
cd versatile-agent

pnpm install
cp .env.example .env      # puis renseigner les clés
```

### Lancement

```bash
pnpm dev              # backend + frontend en parallèle
pnpm dev:backend      # LangGraph seul  → http://localhost:2024 (API + Studio)
pnpm dev:frontend     # Next.js seul    → http://localhost:3000 (Chat UI)
```

---

## 🔑 Variables d'environnement

**Obligatoires**

| Variable                 | Rôle                                                                                          |
| ------------------------ | --------------------------------------------------------------------------------------------- |
| `DEEPSEEK_API_KEY`       | Modèle de l'agent (`deepseek-flash` via `ChatDeepSeek`) — sans elle, pas de LLM               |
| `TAVILY_API_KEY`         | Recherche web — **lue au chargement du module** : son absence empêche le démarrage de l'agent |
| `OPENWEATHERMAP_API_KEY` | Prévisions météo                                                                              |
| `COINGECKO_API_KEY`      | Prix / market data crypto (clé démo préfixée `CG-`, détectée automatiquement)                 |
| `TMDB_API_KEY`           | Recherche cinéma (clé v3 32 hex, ou token v4 `eyJ…` accepté aussi)                            |
| `STRIPE_SECRET_KEY`      | Outils Stripe                                                                                 |

**Mémoire long terme**

| Variable            | Rôle                                                                            |
| ------------------- | ------------------------------------------------------------------------------- |
| `MONGODB_LOCAL_URI` | Dev — défaut `mongodb://127.0.0.1:27017/?directConnection=true`                 |
| `MONGODB_ATLAS_URI` | Prod — cluster Atlas **remote** (bloc à réactiver dans `src/agentWithTools.ts`) |

**Optionnelles — réglages fins**

| Variable                                                        | Défaut         | Effet                                                                    |
| --------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------ |
| `*_FETCH_TIMEOUT_MS`                                            | `15000`        | Échéance par requête : `COINGECKO_`, `TMDB_`, `OPENWEATHERMAP_`          |
| `STRIPE_TIMEOUT_MS`                                             | `10000`        | Échéance par tentative Stripe (défaut SDK : 80 000)                      |
| `STRIPE_MAX_RETRIES`                                            | `1`            | Retries réseau Stripe (défaut SDK : 2)                                   |
| `MONGODB_TIMEOUT_MS`                                            | `5000`         | `serverSelectionTimeoutMS` / `connectTimeoutMS` (défaut driver : 30 000) |
| `MONGODB_SOCKET_TIMEOUT_MS`                                     | `20000`        | `socketTimeoutMS` (défaut driver : 0 = jamais)                           |
| `PDF_UPLOAD_DIR`                                                | `data/uploads` | Dossier des documents importés — le seul que `readPdf` sait lire         |
| `PDF_MAX_BYTES`                                                 | `26214400`     | Taille maximale d'un PDF accepté                                         |
| `PDF_MAX_CHARS`                                                 | `40000`        | Caractères rendus au modèle                                              |
| `LANGSMITH_TRACING` / `LANGSMITH_API_KEY` / `LANGSMITH_PROJECT` | —              | Tracing LangSmith                                                        |

---

## ⏱️ Bornes réseau

Aucun appel sortant ne part sans échéance : une socket muette bloquerait le tour d'agent
indéfiniment, sans message, sans erreur et sans log. Chaque outil HTTP applique donc un délai
maximal (15 s par défaut, réglable par variable d'environnement) et, le délai dépassé, renvoie une
phrase claire au modèle au lieu d'une erreur d'abandon illisible.

| Appelant                | Client                  | Échéance                                     |
| ----------------------- | ----------------------- | -------------------------------------------- |
| `geckoTool` (2 appels)  | `node-fetch`            | 15 s — `COINGECKO_FETCH_TIMEOUT_MS`          |
| `movieTool` (1 appel)   | `node-fetch`            | 15 s — `TMDB_FETCH_TIMEOUT_MS`               |
| `weatherTool` (1 appel) | `node-fetch`            | 15 s — `OPENWEATHERMAP_FETCH_TIMEOUT_MS`     |
| `stripeTool` (4 outils) | SDK Stripe              | 10 s × 1 retry — `STRIPE_*`                  |
| `memoryStore` (mémoire) | driver MongoDB          | 5 s selection/connect, 20 s socket           |
| `agentWithTools` (LLM)  | SDK `openai` (DeepSeek) | 10 min (défaut du SDK, non surchargé)        |
| `tavilyTool`            | `fetch` interne du SDK  | — (le SDK n'expose aucun réglage d'échéance) |

Le driver MongoDB refuse un doublon d'option dans la chaîne de connexion : `applyMongoTimeouts()`
(`src/agentWithTools.ts`) n'ajoute que les options absentes, pour qu'une valeur explicite dans
`MONGODB_LOCAL_URI` reste prioritaire.

---

## 🛠️ Outils disponibles

18 outils sont exposés au graphe (`ALL_TOOLS_LIST` dans `src/tools/tools.ts`) :

| Outil                                                                                       | Description                                                                                                                    | Source                     |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------- |
| `tavilySearch`                                                                              | Recherche web                                                                                                                  | Tavily API                 |
| `openWeatherMap`                                                                            | Prévisions enrichies (vent, humidité, pluie, ressenti, probabilité)                                                            | OpenWeatherMap             |
| `coinGeckoPrice`                                                                            | Prix crypto structurés (multi-devises, market cap, volume, variation 24 h)                                                     | CoinGecko                  |
| `coinGeckoMarket`                                                                           | Market data (cap, volume, rang, filtres catégorie / IDs, pagination)                                                           | CoinGecko                  |
| `tmdbSearch`                                                                                | Recherche de films : date de sortie, note, résumé localisé, affiche                                                            | TMDB                       |
| `flightTracker`                                                                             | Suivi d'un vol en temps réel par n° IATA : statut, horaires, retard, terminal, porte, position live, appareil                  | AirLabs                    |
| `airportBoard`                                                                              | Départs ou arrivées d'un aéroport : mouvements, codeshares fusionnés, heure locale                                             | AirLabs                    |
| `aviationLookup`                                                                            | Résout un nom de ville ou de compagnie en codes IATA / ICAO avant les deux autres                                              | AirLabs                    |
| `stripeAccountInfo` / `stripeCustomersList` / `stripeCreateCustomer` / `stripeRecentEvents` | Compte, solde, clients, paiements                                                                                              | Stripe API                 |
| `readPdf`                                                                                   | Texte des PDF importés dans la conversation (identifiant de document, jamais un chemin), pages choisies, recherche par mot-clé | `unpdf`                    |
| `saveMemory` / `recallMemories` / `deleteMemory`                                            | Mémoire long terme par utilisateur (rappel automatique avant chaque réponse)                                                   | MongoDB (module du projet) |
| `currentTime`                                                                               | Heure locale `HH:MM:SS`                                                                                                        | Interne                    |
| `randomNumber`                                                                              | Nombre aléatoire dans un intervalle                                                                                            | Interne                    |

### 💬 Exemples de requêtes

**CoinGecko**

| Catégorie          | Requête                                                                        | Outil                                                      |
| ------------------ | ------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| **Prix simple**    | _"What's the price of bitcoin in USD?"_                                        | `coinGeckoPrice`                                           |
| **Multi-coins**    | _"Give me prices for bitcoin, ethereum, solana, chainlink and cardano in EUR"_ | `coinGeckoPrice`                                           |
| **Multi-devises**  | _"Compare bitcoin price in USD, EUR and GBP"_                                  | `coinGeckoPrice`                                           |
| **Prix + var.**    | _"What's the price of avalanche token and its 24h change?"_                    | `coinGeckoPrice`                                           |
| **Top market cap** | _"What are the top 10 cryptocurrencies by market cap?"_                        | `coinGeckoMarket`                                          |
| **Top 50**         | _"Show me the top 50 cryptos in EUR"_                                          | `coinGeckoMarket`                                          |
| **Par catégorie**  | _"What are the top 20 DeFi tokens?"_                                           | `coinGeckoMarket` (category: `decentralized-finance-defi`) |
| **Tokens gaming**  | _"List the top gaming tokens by market cap"_                                   | `coinGeckoMarket` (category: `gaming`)                     |
| **Tokens NFT**     | _"Top 5 NFT tokens ranked by market cap"_                                      | `coinGeckoMarket` (category: `non-fungible-tokens-nft`)    |
| **Combiné**        | _"Top 10 cryptos and the price of bitcoin in EUR and USD"_                     | les deux                                                   |

**Météo**

| Requête                                                                             | Outil            | Données utilisées                            |
| ----------------------------------------------------------------------------------- | ---------------- | -------------------------------------------- |
| _"What's the weather in Paris?"_                                                    | `openWeatherMap` | Température, vent, humidité, pluie, ressenti |
| _"Forecast for Tokyo next 5 days"_                                                  | `openWeatherMap` | J+1, prévisions complètes                    |
| _"Y a-t-il des risques de précipitations à Marseille dans les 3 prochains jours ?"_ | `openWeatherMap` | Pluviométrie mm, probabilité %               |
| _"Météo détaillée à Montréal sur 4 jours"_                                          | `openWeatherMap` | Vent, humidité, ressenti, pluie              |

**Cinéma, recherche web et utilitaires**

| Requête                                       | Outil          |
| --------------------------------------------- | -------------- |
| _"Le réalisateur de Blade Runner 2049 ?"_     | `tmdbSearch`   |
| _"Quand sort Dune : Deuxième partie ?"_       | `tmdbSearch`   |
| _"Search for latest AI news"_                 | `tavilySearch` |
| _"What time is it?"_                          | `currentTime`  |
| _"Give me a random number between 1 and 100"_ | `randomNumber` |

---

## 🧠 Mémoire long terme (MongoDB)

Les outils `saveMemory` / `recallMemories` / `deleteMemory` écrivent dans la collection `memories` via le
module du projet `src/memory/memoryStore.ts` — **pas** un `store` LangGraph : le serveur `langgraph dev` écraserait
celui-ci à l'exécution. Un bloc de rappel est automatiquement ajouté au prompt avant chaque réponse. Par défaut,
la démo utilise la mémoire commune `default`. Un mode authentifié est en cours d'intégration, mais son activation
exige que le serveur impose lui-même l'authentification : **l'isolation de bout en bout n'est pas encore validée**.

**Développement — MongoDB local (Docker, données persistantes) :**

```bash
docker run -d --name mongo-local -p 27017:27017 \
  -v mongo-local-data:/data/db --restart unless-stopped mongo:7
```

La base `langgraph`, la collection `memories` et ses index sont créés automatiquement au premier accès.

**Production — un cluster MongoDB Atlas _remote_ est obligatoire** : le graphe ne doit pas dépendre
d'une base qui n'existe que sur la machine de dev. Renseigner `MONGODB_ATLAS_URI`, puis réactiver le
bloc Atlas (commenté) dans `src/memory/memoryStore.ts` : `MONGODB_ATLAS_URI` est prioritaire dès qu'il est défini.

Test manuel : « Retiens que je m'appelle Laurent » (→ 1 document dans `memories`), puis **dans un nouveau
thread** « Comment je m'appelle ? » → la réponse sort du rappel automatique, **sans appel d'outil** ; supprimer
`.langgraph_api/` entre les deux le prouve (le souvenir vient de Mongo, pas du serveur de dev).

---

## 🔐 Authentification Clerk — état et tests de sécurité

**Deux configurations à distinguer.** La démo locale Clerk (`pnpm dev`) utilise [`local-clerk/langgraph.json`](local-clerk/langgraph.json), qui active l’authentification sur le vrai graphe. Le [`langgraph.json`](langgraph.json) racine ne l’active pas. Les résultats ci-dessous concernent des tests locaux : ni audit externe, ni validation du déploiement distant, ni test complet avec deux vrais comptes dans le navigateur.

### Point de reprise — validation avec deux comptes (11 décembre 2026)

**Serveur et frontend branchés ; validation navigateur A/B non terminée.** Le doublon `expected` dans [`api-session.ts`](assistant-ui/lib/api-session.ts) empêchait Next.js de compiler la route après la saisie du code Gmail. Après correction : TypeScript frontend OK, [6 tests de routes](assistant-ui/lib/chat-routes.test.ts) réussis et `POST /api/threads/search` sans session → `401` sur Next.js local. Cela ne confirme pas encore une session Gmail ou Proton fonctionnelle dans le chat.

Pour reprendre : lancer `pnpm dev` depuis la racine, ouvrir `http://localhost:3000` dans **deux profils de navigateur indépendants** et vérifier le compte affiché dans chacun (A = Gmail de test, B = Proton de test). Le proxy cible l’agent **local** sur `127.0.0.1:8125` ; la mémoire de cette démo utilise MongoDB local, base `versatile_clerk_demo`, pas Atlas.

- [ ] **Conversations** : A et B créent chacun un fil au titre distinct, reçoivent une réponse en streaming et ne voient que leurs propres fils après rechargement.
- [ ] **Mémoire** : A enregistre un mot témoin et le retrouve dans un nouveau fil ; B ne le retrouve pas. Refaire en sens inverse avec un autre mot, sans le révéler à l’autre compte dans la question.
- [ ] **Changement de compte et redémarrage** : dans le même navigateur, passer de A à B sans conserver le fil de A à l’écran. Redémarrer les serveurs et vérifier que chaque compte retrouve uniquement ses fils et souvenirs.

Ne cocher que les observations réalisées. Ne consigner ni adresses complètes, ni codes de connexion, ni jetons. L’objectif est une preuve pour **cette démo locale**, pas une certification de production.

### Contrôle d’accès aux documents PDF : du dépôt à la lecture

**Question CTO : “How do you ensure document-level access control and prevent unauthorized information retrieval?”**

**Si la question porte sur un RAG :** notre réponse concerne uniquement le lecteur PDF, pas un moteur de recherche documentaire. `readPdf` ouvre un fichier dont l’identifiant est déjà connu. Même sa recherche par mot-clé reste à l’intérieur de ce fichier : elle ne sélectionne pas de passages parmi un corpus de documents.

> We don’t currently have a RAG retrieval pipeline. Our local demo reads a specific uploaded PDF by ID; it does not search an indexed corpus for relevant passages. The access control we have tested applies to that PDF reader, not to RAG retrieval.
>
> In the local Clerk demo, uploaded PDFs are private to the account that uploaded them. On upload, the server chooses the storage directory from the verified Clerk session. On retrieval, the PDF tool derives that directory again from the identity verified by the Agent Server. Knowing a document ID is not enough to read another account’s file. In an automated tool test, A could read a two-page PDF; B requested the same ID and received “Document not found.” The full browser flow with two real accounts has not yet been verified.

**Ce qu’il faudrait pour un futur RAG — non implémenté :** à l’indexation, rattacher chaque passage à son document source et à ses droits d’accès. À chaque requête, utiliser l’identité vérifiée et les droits à jour pour restreindre la recherche aux passages autorisés, avant qu’ils ne soient transmis au modèle. Le test décisif serait une question dont la meilleure réponse se trouve dans un document interdit à B : aucun passage de ce document ne devrait apparaître dans les résultats de B ni dans le contexte envoyé au modèle, y compris après révocation d’un accès.

**La règle à retenir pour le lecteur PDF actuel :** l’identifiant indique **quel fichier** chercher ; l’identité vérifiée détermine **dans quel dossier** le chercher. Le modèle peut demander `readPdf(documentId)`, mais il ne choisit ni le compte ni le dossier. Le contrôle intervient **avant l’extraction du texte**, pas dans le prompt ni dans l’affichage du résultat.

```text
1. DÉPÔT — A joint un PDF au chat
   Navigateur ── fichier + session ──► Next.js : POST /api/upload
                                        ├─ Sans session valide → 401, aucun fichier écrit
                                        └─ Session de A → écrit dans uploads/<dossier A>/<id>
                                                          renvoie l’id, jamais le chemin

2. LECTURE — un utilisateur demande un résumé du document <id>
   Chat ──► proxy Next.js ── jeton de la session Clerk ──► Agent Server local
                                                           │ vérifie le jeton
                                                           ▼
                                               Identité transmise au graphe
                                                           │
                                               readPdf(<id>) : où chercher ?
                                                ├─ A → uploads/<dossier A>/<id> → texte du PDF
                                                └─ B → uploads/<dossier B>/<id> → introuvable¹
```

¹ Dans cet exemple, seul A a déposé le PDF. Même si B avait un fichier de même identifiant **dans son propre dossier**, l’outil ouvrirait celui de B, pas celui de A. Le dossier est dérivé de l’identité par SHA-256 : ce hachage fournit un nom de répertoire stable ; ce n’est ni un chiffrement ni une preuve d’identité.

**Où lire le code, dans l’ordre du schéma :**

| Étape                      | Fichier et point d’entrée                                                                                                                                                   | Ce qu’il faut regarder                                                                                                                                                                            |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Joindre                 | [`PdfAttachmentAdapter.send`](assistant-ui/lib/pdf-attachment-adapter.ts#L36)                                                                                               | Envoie le fichier à `/api/upload`, puis insère l’identifiant retourné dans le message.                                                                                                            |
| 2. Ranger                  | [`apiSession`](assistant-ui/lib/api-session.ts#L9) → [`POST` upload](assistant-ui/app/api/upload/route.ts#L30) → [`userUploadDir`](src/auth/uploadDirectory.ts#L5)          | La route exige une session avant de lire le formulaire. C’est `session.userId` qui choisit le dossier d’écriture, pas une valeur du formulaire.                                                   |
| 3. Authentifier la lecture | [Proxy du chat](assistant-ui/app/api/%5B..._path%5D/route.ts#L17) → [vérification du jeton](src/auth/clerkToken.ts#L122) → [identité du serveur](src/auth/agentAuth.ts#L29) | Next obtient le jeton de la session. L’Agent Server le vérifie et utilise son sujet (`sub`) comme identité.                                                                                       |
| 4. Lire                    | [`resolveMemoryUserId`](src/memory/memoryIdentity.ts#L10) → [`readPdfContent`](src/tools/pdfReader.ts#L217) → [`loadDocument`](src/tools/pdfReader.ts#L90)                  | En mode authentifié, l’outil utilise `langgraph_auth_user_id` fourni par le serveur et la **même** fonction de dossier qu’à l’écriture. L’identifiant doit être un nom de fichier, pas un chemin. |

**Preuve reproductible.** Le [test d’isolation du lecteur PDF](src/tools/__tests__/pdfReader.identity.test.ts) place `sample.pdf` uniquement dans le dossier temporaire de A. Il appelle le vrai outil via LangGraph deux fois, avec le même identifiant et deux identités de test : **A → succès, 2 pages ; B → `Document not found: sample.pdf`**. C’est une réponse de l’outil, pas un statut HTTP. Depuis la racine, sans compte Clerk ni MongoDB :

```bash
RUN_AGENT_AUTH_INTEGRATION=1 pnpm exec vitest run src/tools/__tests__/pdfReader.identity.test.ts --reporter=verbose
```

**Limites à citer au CTO :** ce test vérifie la décision de lecture sur disque ; il ne simule ni la connexion dans le navigateur ni le dépôt via HTTP. La règle est _privé par compte_, pas _privé par conversation_ : il n’y a pas de liste de partage par document ou par rôle. Elle dépend à la fois de l’authentification de l’Agent Server et du [mode `authenticated` du profil local](scripts/clerk-demo-env.mjs#L34). Elle ne décrit pas le lecteur historique en mode partagé ni une recherche dans un index vectoriel.

### Étape 1 — Authentification activée sur le serveur de test (11 décembre 2026)

**Résultat : sans connexion, impossible de créer une conversation sur le serveur de test.** Lors d'un essai témoin sans `auth.path`, la même création anonyme a réussi (`200`). Avec `auth.path`, elle a été refusée (`401`). Ce changement a été vérifié sur un serveur local temporaire, pas sur le chat de l'application.

Le fichier [`langgraphAuth.integration.test.ts`](src/auth/langgraphAuth.integration.test.ts) contient **4 tests, tous réussis** :

| Question                                                | Résultat observé                                                                                                                                                                 |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Que se passe-t-il si les paramètres Clerk manquent ?    | Le module d'authentification refuse de se charger.                                                                                                                               |
| Un visiteur anonyme peut-il accéder aux conversations ? | Créer, chercher, compter et lire l'état renvoient `401`. La route d'information du serveur (`/info`) reste publique.                                                             |
| Un jeton invalide donne-t-il accès au chat ?            | La création de conversation est refusée (`401`) pour les six jetons invalides testés, dont un jeton expiré.                                                                      |
| Quelle identité reçoit l'agent ?                        | A crée sa conversation et le graphe répond avec l'identité vérifiée de A. B ne voit que sa propre conversation dans la liste et ne peut ni lire ni supprimer celle de A (`404`). |

**Reproduire depuis la racine** (sans clé réelle ni chargement du `.env` du projet) :

```bash
RUN_AGENT_AUTH_INTEGRATION=1 pnpm exec vitest run src/auth/langgraphAuth.integration.test.ts --reporter=verbose
```

La commande démarre puis arrête son propre Agent Server. Sa configuration temporaire charge le module du projet `src/auth/langgraphAuth.ts` via `auth.path` ; les clés de signature et les deux utilisateurs sont simulés. Le graphe répond sans modèle et sans MongoDB. Ce résultat valide **le branchement côté serveur**, pas encore la connexion dans le navigateur, le graphe complet ni l'isolation des souvenirs. Le `langgraph.json` habituel n'est pas modifié.

### Vérifications précédentes de la politique d'accès — 11 décembre 2026

**18 tests réussis** : 11 tests d'intégration et 7 tests unitaires. L'idée en une phrase : _on vérifie que notre
politique d'accès fait bien ce qu'on croit qu'elle fait, sur un vrai serveur d'agent démarré sur la machine, avec
des jetons de test au format Clerk._

Concrètement, le test démarre un véritable Agent Server LangGraph **1.8.1** sur une interface locale, avec un
graphe minimal et deux identités fictives « A » et « B » (des jetons JWT signés par une clé éphémère, un service
de clés publiques simulé). Aucune clé Clerk réelle, aucun modèle, aucune base MongoDB : le test ne touche ni aux
données du projet ni à l'extérieur, tout vit dans un dossier temporaire effacé à la fin. La configuration de test
désactive l'accès Studio spécial (`disable_studio_auth: true`), car la CLI locale accepte sinon un en-tête Studio
sans jeton.

**Ce que chaque test vérifie, en clair :**

| #   | Test (fichier `agentAuth.integration.test.ts`)                                      | Ce qu'il prouve, en français                                                                                                                                                                                                          | Résultat |
| --- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| 1   | « refuse les jetons absents, invalides, expirés ou falsifiés »                      | Sans jeton, ou avec un jeton bidouillé (signature modifiée, expiré, mauvais émetteur, mauvaise origine, sujet vide), l'API refuse tout avec 401 — y compris avec l'en-tête Studio forgé                                               | ✅       |
| 2   | « crée un thread par identité… »                                                    | A crée une conversation, B en crée une ; le propriétaire que le client prétendait (`owner: "l'autre"`) est remplacé par l'identité réellement vérifiée                                                                                | ✅       |
| 3   | « filtre la recherche et le comptage… »                                             | La liste des conversations de A ne contient que celles de A (idem B), et demander l'autre par son identifiant ne renvoie rien                                                                                                         | ✅       |
| 4   | « autorise les runs et la lecture de ses propres conversations »                    | Chacun peut discuter avec son agent et relire sa conversation ; le message du graphe montre bien **son** identité, pas celle qu'un client malveillant aurait glissée dans la requête                                                  | ✅       |
| 5   | « diffuse les réponses en streaming pour le propriétaire »                          | Le streaming temps réel (SSE) marche pour le propriétaire et ne contient que ses données                                                                                                                                              | ✅       |
| 6   | « refuse les lectures, modifications, copies et runs croisés »                      | Le cœur du test : A ne peut **ni lire, ni modifier, ni supprimer, ni copier, ni lancer un run, ni suivre le flux** d'une conversation de B — et l'inverse aussi (18 opérations testées dans chaque sens)                              | ✅       |
| 7   | « ne laisse pas récupérer un run avec une conversation ou une identité différente » | Connaître l'identifiant d'un run d'autrui ne suffit pas à le lire ni à s'y abonner                                                                                                                                                    | ✅       |
| 8   | « ne divulgue pas le flux sans thread pendant un run actif »                        | Cas particulier trouvé dans le serveur : un chemin de streaming sans thread répond « 200 » avec un flux vide au lieu d'un 404 ; le test vérifie qu'aucune donnée ne fuit, même pendant un run en cours                                | ✅       |
| 9   | « applique la même politique d'accès sur le canal de protocole »                    | La commande de lecture d'état de B est refusée (`403` ou `404`). Le test ne trouve pas le texte témoin de A dans le flux observé, mais passe aussi en cas de délai dépassé : cela ne prouve pas que le canal d'événements est bloqué. | ✅       |
| 10  | « ne change pas de conversation via un checkpoint falsifié »                        | Un identifiant de thread falsifié glissé dans un checkpoint ne change pas la conversation lue                                                                                                                                         | ✅       |
| 11  | « empêche le remplacement du propriétaire et les créations implicites »             | Reprise d'un thread existant en le réclamant, runs sans conversation, création implicite de thread : refusés                                                                                                                          | ✅       |

S'y ajoutent 7 **tests unitaires** rapides (sans serveur) : le vérificateur de jetons Clerk (`clerkToken.test.ts`)
et la politique d'autorisation isolée (`agentAuth.test.ts`).

**La mémoire suit la même logique** (fichiers `memoryIdentity.test.ts`, `memoryTools.test.ts`,
`longTermMemoryMiddleware.test.ts`) : en mode démo local, tout le monde partage la mémoire commune et toute
identité fournie par le client est ignorée ; en mode authentifié, seuls les souvenirs de l'identité vérifiée par
le serveur sont lus, écrits ou supprimés — un `userId` falsifié n'atteint jamais le stockage, et une identité
absente ou malformée fait échouer l'opération sans toucher à la base. Ce mode **n'est pas activé par défaut** :
il ne serait sûr qu'une fois le serveur réellement protégé par l'authentification.

**Particularité observée** : sur le chemin SSE `/runs/{id}/stream` sans identifiant de thread, la version locale du
serveur peut répondre `200` avec un flux **vide** plutôt qu'un `403/404` pour un run d'autrui. Le test vérifie
l'absence de contenu, y compris pendant un run actif ; ce n'est pas un test de charge ni une preuve couvrant toutes
les versions du serveur.

Pour reproduire les tests ciblés :

```bash
RUN_AGENT_AUTH_INTEGRATION=1 pnpm exec vitest run \
  src/auth/agentAuth.integration.test.ts src/auth/agentAuth.test.ts src/auth/clerkToken.test.ts
```

L'isolation du canal d'événements alternatif reste non démontrée (limite du test n° 9). Restent aussi à vérifier : l'intégration réelle avec
Clerk et le frontend, le proxy, les routes annexes, l'activation du mode mémoire authentifié avec le serveur
protégé, les anciennes données et la persistance après redémarrage. Un essai distinct avec deux comptes Clerk
réels a déjà confirmé en local que le compte A ne pouvait pas lire un thread de B ; voir
[`AUTHENTIFICATION-CLERK-LANGSMITH.md`](AUTHENTIFICATION-CLERK-LANGSMITH.md).

---

## 🧪 Scripts

| Commande                                 | Description                                        |
| ---------------------------------------- | -------------------------------------------------- |
| `pnpm dev`                               | Backend + frontend en parallèle                    |
| `pnpm dev:backend` / `pnpm dev:frontend` | Un seul côté                                       |
| `pnpm start`                             | Backend seul (`langgraphjs dev`)                   |
| `pnpm build`                             | Typecheck + build production du frontend (Next 16) |
| `pnpm typecheck`                         | Vérification TypeScript                            |
| `pnpm lint`                              | ESLint                                             |
| `pnpm format`                            | Prettier                                           |
| `pnpm lint:fix`                          | ESLint avec auto-fix                               |
| `pnpm test`                              | Tests Vitest (176 tests, 11 fichiers)              |
| `pnpm test:watch`                        | Tests en mode watch                                |

Les tests d'intégration réseaux (ex. `pdfReader.real.test.ts`) se **sautent proprement** quand leur
fixture est absente : la suite est verte sur une machine nue, sans clé API ni fichier local.

---

## 🖥️ LangSmith Studio

Le backend expose un **Studio visuel** à `http://localhost:2024` :

- Inspecter le graphe en temps réel
- Tester des messages manuellement
- Suivre les runs, traces et tool calls
- Déboguer le flux ReAct nœud par nœud

---

## 📚 Documentation locale

Le dossier `okf/` contient la documentation auto-suffisante (format _Open Knowledge Format_) :

- [Index](okf/index.md) · [Spécification](okf/SPEC.md)
- [Architecture](okf/concepts/architecture.md) · [Branches](okf/concepts/branches.md) · [Mémoire](okf/concepts/memory.md) · [Migration v0 → v1](okf/concepts/migration.md) · [Tests](okf/concepts/testing.md)
- [Graphe LangGraph](okf/components/graph.md) · [Runtime](okf/components/runtime.md)
- [Proxy API](okf/api/proxy.md) · [Studio](okf/api/studio.md)
- [Variables d'environnement](okf/environment/env.md) · [Dépendances](okf/environment/dependencies.md)

---

## 📦 Stack technique

| Technologie               | Version |
| ------------------------- | ------- |
| Node.js                   | ≥ 20    |
| TypeScript                | 7.0.2   |
| LangGraph                 | 1.4.13  |
| langchain (`createAgent`) | 1.5.11  |
| @langchain/deepseek       | 1.1.13  |
| @langchain/core           | 1.2.11  |
| Vitest                    | 4.1.11  |
| Next.js                   | 16.3.3  |
| React                     | 19.2.8  |
| assistant-ui              | latest  |
| MongoDB                   | 7       |
| Stripe SDK                | 18.4    |
| Zod                       | 3.25    |
| pnpm                      | 12.3.4  |
| ESLint                    | 9       |
| Prettier                  | 3       |
| Husky                     | 9       |

---

## 🤝 Contribution

1. Fork le projet
2. Crée une branche (`git checkout -b feature/ma-feature`)
3. Commit (`git commit -m 'feat: ajout de ma feature'`)
4. Push (`git push origin feature/ma-feature`)
5. Ouvre une Pull Request

Les hooks Husky vérifient au commit (lint-staged : ESLint + Prettier + `tsc`) et au push
(ESLint, typecheck, build, audit).

---

## 📄 Licence

MIT — voir [`LICENSE`](LICENSE) ; le champ `license` de [`package.json`](package.json) porte la même valeur.

---

## 🔎 Mots-clés

Agent IA en TypeScript, LangGraph v1 et `createAgent`, LangChain.js, chatbot ChatGPT-like, interface de chat
en streaming, assistant-ui, Next.js 16, React, mémoire long terme d'un agent (MongoDB, sans `store` LangGraph),
outillage d'agent (météo, crypto, cinéma, recherche web, Stripe, lecture de PDF), modération des entrées,
monorepo pnpm, tests Vitest, DeepSeek, OpenAI.

`#LangChain` `#LangGraph` `#LangGraphJS` `#LangChainJS` `#TypeScript` `#NextJS` `#React` `#AIAgents` `#LLM` `#Chatbot` `#AIChat` `#ChatGPT` `#Streaming` `#AssistantUI` `#MongoDB` `#DeepSeek` `#OpenAI` `#Monorepo` `#pnpm` `#Vitest` `#AgentMemory` `#Moderation`
