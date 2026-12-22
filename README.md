# Versatile Agent — guide de lecture

## 1. Du message à la réponse

Versatile Agent est un chat qui sait utiliser des outils. Si je demande « Quel temps fera-t-il demain à Paris ? », le modèle peut demander la météo ; c’est l’outil qui interroge le service de prévision. L’interface reçoit le résultat et affiche une carte. Voici qui fait quoi dans la démo locale :

```text
Ma question dans le navigateur                    Fichier à lire
  |
  +-- Le chat ouvre le fil et envoie le message   assistant-ui/app/assistant.tsx
  +-- Next.js vérifie la session Clerk            assistant-ui/lib/api-session.ts
  +-- Le proxy transmet le jeton à l’agent        assistant-ui/app/api/[..._path]/route.ts
  +-- Le serveur vérifie le jeton et les droits   src/auth/clerkToken.ts + agentAuth.ts¹
  +-- Le graphe appelle le modèle via LiteLLM     src/agentWithTools.ts
  |     Si besoin : outil météo, puis résultat    src/tools/weatherTool.ts
  +-- La réponse arrive au fil de sa génération   assistant-ui/app/assistant.tsx
        La carte météo est choisie par le toolkit assistant-ui/app/toolkit.tsx
```

¹ Les deux fichiers sont dans `src/auth/`. **Clerk dit qui parle ; nos règles décident à quelles conversations cette personne a accès.** Le modèle ne prend pas cette décision. Les trois choix de modèle (`deepseek`, `kimi`, `qwen`) sont définis dans `litellm/config.yaml`.

**Où vont mes données ?**

- **Un fil** contient les messages d’une conversation. L’Agent Server en conserve l’historique ; changer de fil ne supprime pas l’ancien.
- **Un souvenir** est un fait que l’agent peut rappeler dans un autre fil du même compte. Il est conservé dans MongoDB local, base `versatile_clerk_demo`. Le code qui choisit l’utilisateur est `src/memory/memoryIdentity.ts`.
- **Un PDF joint** est un fichier sur disque. Le chat garde son identifiant ; son texte est extrait seulement si l’outil `readPdf` est appelé.

**Lancer la démo.** Depuis la racine : `pnpm dev`, puis ouvrir `http://localhost:3001`. Cette commande lance le frontend et le serveur agent authentifié sur `127.0.0.1:8125`. Le profil utilisé est `local-clerk/langgraph.json`, **pas** le `langgraph.json` racine de `pnpm dev:backend`.

Sur une installation neuve : utiliser Node 24 et pnpm, lancer `pnpm install`, renseigner `.env` côté agent et `assistant-ui/.env.local` côté Clerk d’après leurs `.env.example`, et démarrer MongoDB local pour la mémoire. La démo n’utilise pas Atlas ; la connexion Clerk, les modèles, la modération et certains outils font toutefois des appels externes.

---

## 2. Qui peut lire mon PDF ?

**L’identifiant dit quel fichier chercher ; le compte vérifié dit dans quel dossier chercher.** Même si B connaît l’identifiant du PDF de A, le lecteur ne cherche pas dans le dossier de A.

```text
DÉPÔT : A joint un PDF
  Session de A vérifiée       assistant-ui/lib/api-session.ts
    -> Écriture chez A        assistant-ui/app/api/upload/route.ts
    -> Le chat reçoit un ID   assistant-ui/lib/pdf-attachment-adapter.ts

LECTURE : le modèle demande readPdf(ID)
  Identité fournie par le serveur  -> src/memory/memoryIdentity.ts
  Dossier du compte vérifié        -> src/auth/uploadDirectory.ts
  Ouverture et extraction du texte -> src/tools/pdfReader.ts
```

La même fonction `userUploadDir` choisit le dossier à l’écriture et à la lecture. **Ce n’est pas un RAG** : on ouvre un PDF désigné. On ne recherche pas les passages les plus pertinents dans un ensemble de documents indexés.

**Ce qui est vérifié au 11 décembre 2026**

| Vérification                                     | Résultat observé                                                                                                                                        |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sans connexion, sur le frontend local            | Le chat redirige vers la connexion ; la liste des conversations renvoie `401`.                                                                          |
| Deux identités simulées sur l’Agent Server local | Chacune peut lire son fil ; les opérations croisées testées sont refusées sur les routes classiques. Le canal d’événements alternatif n’est pas validé. |
| Même identifiant de PDF demandé par A et B       | Le lecteur trouve les deux pages pour A ; pour B, il répond « document introuvable ». Test : `src/tools/__tests__/pdfReader.identity.test.ts`.          |

**Ce qui reste à vérifier personnellement**

1. Ouvrir le chat dans **deux profils de navigateur indépendants** : A avec le compte Gmail de test, B avec le compte Proton de test. Vérifier le compte affiché avant de commencer.
2. Créer un fil distinct dans chaque profil. Vérifier la réponse en streaming et, après rechargement, que chacun ne voit que ses propres fils.
3. Faire retenir un mot témoin à A. Le demander dans un **nouveau fil** de A, puis poser la même question à B **sans lui donner le mot**. Inverser les rôles avec un autre mot.
4. Changer de compte dans un même navigateur, puis redémarrer les serveurs. Vérifier que fils et souvenirs persistent sans passer d’un compte à l’autre.

**Bilan :** l’authentification est branchée et les contrôles ci-dessus ont été testés localement. La validation de bout en bout avec deux vrais comptes dans le chat complet reste à faire.

---

## 3. Les outils qui consultent le monde extérieur

Le catalogue est dans `src/tools/tools.ts` : **18 outils de base**, plus **1 outil hôtels optionnel**. Leurs noms ci-dessous sont ceux que voit le modèle. Les fichiers d’implémentation indiqués sont dans `src/tools/`.

**Météo — OpenWeatherMap** (`weatherTool.ts`)

- `openWeatherMap` : à partir d’une ville et, si nécessaire, d’un pays, renvoie les prévisions sur 1 à 5 jours **à partir de demain**. Exemple : « Va-t-il pleuvoir à Lyon ces trois prochains jours ? »

**Aviation — AirLabs : identifier, consulter un tableau ou suivre un vol**

- `aviationLookup` (`aviationLookupTool.ts`) : retrouve les codes d’un lieu ou d’une compagnie à partir de son nom. Utile quand on connaît « Tenerife » mais pas le code de l’aéroport.
- `airportBoard` (`airportBoardTool.ts`) : part du **code d’un aéroport** et liste ses départs ou ses arrivées. Exemple : « Quels vols arrivent à CDG ? »
- `flightTracker` (`flightTool.ts`) : part du **numéro d’un vol précis** et renvoie son statut et sa position si disponibles. Exemple : « Où en est le vol U24573 ? »

**Crypto — CoinGecko** (`geckoTool.ts`)

- `coinGeckoPrice` : donne le prix de cryptos nommées dans une ou plusieurs devises, avec notamment la variation sur 24 h. Exemple : « Compare le bitcoin et l’ether en euros. »
- `coinGeckoMarket` : parcourt le **marché** plutôt qu’un cours isolé : classement, capitalisation, volumes ou catégorie. Exemple : « Quelles sont les dix plus grosses cryptos par capitalisation ? »

**Cinéma et recherche web : deux sources différentes**

- `tmdbSearch` (`movieTool.ts`) : cherche un titre dans le catalogue TMDB et renvoie date de sortie, note, résumé et affiche. Exemple : « Retrouve la fiche de Blade Runner. »
- `tavilySearch` (`tavilyTool.ts`) : cherche sur le Web et retourne jusqu’à trois résultats. À utiliser pour une question d’actualité, pas pour fouiller les PDF joints au chat.

**Hôtels — prototype local, en plus des 18 outils**

- `hotelSearch` (`hotelSearchTool.ts`) prépare les critères. Si `HOTEL_SEARCH_LOCAL=true` et que le frontend local est configuré, c’est la route Next.js qui interroge Google Places. L’outil ne réserve rien et ne vérifie ni prix par nuit, ni disponibilité, ni classement en étoiles.

```text
Hôtels : demande → hotelSearch prépare la recherche
                 → assistant-ui/app/api/hotels/route.ts consulte Google Places
                 → l’interface affiche les fiches reçues
```

---

## 4. Les outils qui lisent, écrivent ou calculent

**Stripe — quatre opérations, dont une seule écrit** (`stripeTool.ts`)

- `stripeAccountInfo` : lit les informations et le solde du compte Stripe configuré.
- `stripeCustomersList` : liste les fiches clients existantes ; ne crée pas de client.
- `stripeRecentEvents` : consulte l’activité récente du compte. Un événement est une notification Stripe, pas nécessairement un paiement.
- `stripeCreateCustomer` : **crée** une fiche à partir d’une adresse e-mail, avec un nom ou une description facultatifs. Créer un client ne le débite pas.

Les quatre outils figurent dans le code, mais **la démo Clerk n’utilise pas de clé Stripe opérationnelle**. Se connecter au chat ne donne pas accès à un compte Stripe personnel.

**Mémoire — trois opérations qui survivent au changement de fil** (`memoryTools.ts`)

- `saveMemory` : enregistre un fait durable pour le compte connecté. Exemple : « Retiens que je préfère le train. »
- `recallMemories` : retrouve des souvenirs, notamment par sujet ou par mots-clés. Les souvenirs récents peuvent aussi être rappelés automatiquement par `src/memory/longTermMemoryMiddleware.ts`, sans appel explicite à l’outil.
- `deleteMemory` : oublie un souvenir précis ou un sujet entier. Cela supprime la mémoire enregistrée, **pas** les anciens messages qui en parlent.

**Lecture de document** (`pdfReader.ts`)

- `readPdf` : ouvre le PDF joint désigné par son identifiant. Peut lire le texte de certaines pages ou retrouver un mot avec son contexte. Exemple : « Dans mon rapport, retrouve les passages qui mentionnent le cuivre. » Le contrôle d’accès est détaillé en page 2.

**Utilitaires — pas de service externe**

- `currentTime` (`currentTimeTool.ts`) : donne l’heure **du serveur** au format heures:minutes:secondes ; ce n’est pas une recherche de fuseau horaire.
- `randomNumberTool` (`randomNumberTool.ts`) : tire un nombre entre deux bornes. Exemple : « Tire un entier entre 1 et 6. »

**Où se fait le travail ?** Le modèle choisit un outil ; le graphe exécute son code. La présentation est distincte : `assistant-ui/app/toolkit.tsx` associe certains résultats à des cartes (météo, aviation, cinéma, prix crypto, hôtels). **L’absence de carte ne signifie pas que l’outil est absent** : l’agent peut aussi répondre en texte.

---

## 5. Version hébergée — 22 décembre 2026

L’agent est en production avec authentification **Clerk**.
