# Authentification et isolation des utilisateurs

> **État : architecture proposée, non implémentée et non validée de bout en bout.** Ce document sera mis à jour au fil de l'intégration. Le serveur actuellement déployé et les données existantes n'ont pas été modifiés pour cette intégration.

## Résumé pour un CTO

> L'identité serait gérée par Clerk ; le frontend Next.js vérifierait la session, puis transmettrait un jeton à LangSmith Agent Server. Celui-ci vérifierait l'identité et contrôlerait la propriété des conversations. La mémoire dans MongoDB serait filtrée séparément à partir de cette identité vérifiée. L'isolation resterait à prouver par des tests croisés entre deux comptes.

Clerk répond à la question **« qui est l'utilisateur ? »**. Les règles d'autorisation répondent à **« à quelles données a-t-il accès ? »**. Une interface qui masque les conversations des autres ne suffit pas : le serveur doit aussi refuser leur accès direct.

## Architecture cible

```text
Utilisateur A ou B
        │ connexion
        ▼
Clerk : identité et session
        │
        ▼
Frontend Next.js + Assistant UI
  ├─ vérifie la session sur les routes serveur
  ├─ limite les routes accessibles et leur fréquence
  └─ transmet au serveur agent un jeton adapté et vérifiable
        │
        ▼
LangSmith Agent Server
  ├─ vérifie le jeton et en déduit l'identité
  ├─ applique des règles d'accès aux conversations et aux runs
  └─ transmet l'identité authentifiée au graphe
        │
        ▼
Agent LangGraph
  └─ utilise l'identité vérifiée pour toutes les opérations mémoire
        │
        ▼
MongoDB Atlas : souvenirs séparés par utilisateur
```

**À préciser et tester avant déploiement :** type de jeton Clerk, validation de sa signature et des claims applicables (notamment émetteur, expiration et audience ou partie autorisée), transmission au runtime TypeScript, règles par opération et compatibilité avec LangSmith Studio. Un identifiant envoyé librement par le navigateur n'est pas une preuve d'identité.

## Situation actuelle vérifiée

- Le frontend utilise un proxy Next.js, `assistant-ui/app/api/[..._path]/route.ts`, qui transmet une clé LangSmith partagée et n'authentifie pas encore les utilisateurs. Il expose actuellement des en-têtes CORS permissifs.
- La mémoire est une collection MongoDB possédée par le projet, et non le store LangGraph. `src/tools/memoryTools.ts` et le middleware dans `src/agentWithTools.ts` utilisent actuellement `configurable.userId`, avec un repli sur `default` : **ce n'est pas une isolation fiable face à un client non fiable**.
- L'Agent Server déployé a répondu à `GET /info` avec la version **0.19.3**. Le changelog LangSmith situe un correctif de sécurité pour les mutations des handlers d'autorisation JS/TS en **0.15.0rc7** ; 0.19.3 lui est postérieure. Cela ne démontre pas à lui seul que notre future configuration est sûre.
- Une paire de clés **de test** de l'application Clerk existante a été vérifiée : clé secrète acceptée, JWKS accessible et clés de signature concordantes. Avec l'accord de Laurent, la CLI Clerk les a ajoutées au `.env.local` du frontend. Un essai réel avec Clerk a été effectué sur un Agent Server **local isolé**, décrit ci-dessous ; aucun test équivalent n'a encore été réalisé sur le serveur distant.
- Vérification **locale**, sur le paquet `@langchain/langgraph-api` installé en version 1.8.1 : la fonction de préparation d'un run écrase `configurable.langgraph_auth_user` et `langgraph_auth_user_id` avec l'identité issue de l'authentification, mais laisse un éventuel `configurable.userId` inchangé. Un test local a confirmé ce comportement ; il ne prouve pas à lui seul celui de la révision distante ni l'isolation de bout en bout.

## Essai local isolé — 9 décembre 2026

Dans `/tmp/versatile-clerk-check`, un frontend de test utilise Clerk et transmet son jeton à un Agent Server LangGraph local (`127.0.0.1:8124`) configuré avec une authentification et un graphe minimaux. L'essai n'utilise ni MongoDB ni le serveur distant.

- Une création de thread anonyme reçoit **401**. Des jetons synthétiques modifiés, expirés ou d'émetteur incorrect sont refusés par le vérificateur local ; cela ne constitue pas une campagne de sécurité exhaustive.
- Les deux comptes de l'instance de développement se sont connectés par **code email** ; chacun a créé un thread et exécuté le graphe local (**200**). L'identité `langgraph_auth_user_id` vue par le graphe correspondait à l'utilisateur connecté, malgré une valeur falsifiée dans la requête. Le propriétaire falsifié dans la création a été remplacé par l'identité authentifiée.
- Le compte A a tenté de lire le thread créé par B : **404**, confirmé dans les journaux locaux. L'essai inverse A → B, la recherche, les modifications, suppressions, copies et runs croisés restent à réaliser avec les comptes réels.
- Le graphe d'essai ne lit pas `configurable.userId` et ne fait aucun accès mémoire MongoDB : ce test ne prouve pas l'isolation mémoire ni la sécurité du vrai graphe. Les appels à la révision distante, le streaming et la persistance après redémarrage restent à vérifier.

## Interface de connexion envisagée

Un premier aperçu graphique local reproduit la charte du frontend derrière un bloc Clerk intitulé « Sign in to Versatile Agent », avec un voile léger et sans conversations réelles. C'est une **maquette isolée**, pas l'interface Assistant UI branchée à l'agent. Sur mobile, le bloc masque une plus grande partie du fond.

Un second aperçu utilisant les composants réels du projet a été ajouté dans `assistant-ui/app/clerk-preview/page.tsx` : runtime local hors ligne, chat non interactif, fenêtre Clerk et bouton de déconnexion. TypeScript passe ; l'écran déconnecté et le rendu ordinateur/mobile ont été vérifiés dans le navigateur, sans appel aux routes `/api`. La connexion depuis cet aperçu n'a pas encore été vérifiée. La page d'accueil et les API ne sont pas encore protégées par cette maquette.

En local, le serveur Next redémarré avec `--hostname localhost --port 3001` sert l'aperçu ; avec `--hostname 127.0.0.1`, le proxy Clerk a bouclé et répondu 500 dans notre essai. Ce constat reste à investiguer avant de modifier les scripts du projet.

La documentation Assistant UI décrit l'intégration avec Clerk mais ne présente pas de formulaire de connexion dédié. Son composant `AssistantModal` est une fenêtre de **chat**, pas un formulaire d'authentification. L'intégration utilisera les composants Clerk préconstruits pour la connexion et la déconnexion, sans remplacer Assistant UI ni ajouter Assistant Cloud. L'interface de l'agent restera visible derrière le bloc avant connexion, mais non interactive ; aucune conversation réelle ne devra être chargée. Au changement d'utilisateur, l'interface doit recharger la liste et ne conserver aucun état d'un autre utilisateur.

Les champs et méthodes proposés dépendent des réglages de l'instance Clerk et du compte. La connexion par **code email** a été utilisée pour les deux comptes ; le parcours par mot de passe n'a pas été testé. L'apparence est personnalisable.

Cette interface ne suffit pas à protéger les données : les contrôles côté serveur et l'isolation des conversations et de la mémoire restent nécessaires. Voir [l'intégration Assistant UI / Clerk](https://www.assistant-ui.com/docs/integrations/auth/clerk) et [SignInButton](https://clerk.com/docs/reference/components/unstyled/sign-in-button).

## Règles de sécurité à implémenter

1. **Frontend** : refuser les requêtes anonymes sur les routes concernées, y compris le proxy et les routes annexes pertinentes (upload et hôtels). Appliquer une politique d'origine et de limitation de débit adaptée.
2. **Jeton** : vérifier côté serveur sa signature et les claims requis ; refuser un jeton absent, expiré ou invalide. Ne pas journaliser les secrets ni les jetons.
3. **Conversations** : associer le propriétaire à la création et vérifier les autorisations à la lecture, recherche, modification, suppression, création et suivi de run. Contrôler aussi les chemins de copie et de création implicite ; refuser par défaut les opérations non prévues.
4. **Mémoire** : utiliser uniquement l'identité authentifiée sur chaque lecture, écriture et suppression MongoDB. Les règles d'accès au store LangGraph ne protègent **pas** automatiquement cette collection externe. En mode authentifié, l'absence d'identité doit être refusée, pas remplacée silencieusement par `default`.
5. **Secrets** : les clés privées restent côté serveur et ne figurent ni dans le code, ni dans les images Docker, ni dans les traces.
6. **Anciens objets** : les threads sans propriétaire et les souvenirs `default` ne doivent pas être attribués automatiquement. Leur migration demande une décision explicite et une sauvegarde.
7. **Accès administrateur et Studio** : définir et tester séparément les exceptions, sans créer de voie de contournement pour les utilisateurs de l'application.

## Tests d'acceptation à réaliser

Deux comptes de test distincts : A avec une adresse Gmail et B avec une adresse Proton Mail. Ne pas conserver leurs mots de passe ni leurs jetons dans ce document.

- [ ] Une requête anonyme est refusée ; jetons invalides et expirés refusés.
- [ ] A et B se connectent, créent chacun une conversation et obtiennent une réponse en streaming.
- [ ] A ne voit pas les conversations de B et ne peut pas les lire, modifier, copier, supprimer ni y lancer ou suivre un run en connaissant leur identifiant ; vérifier aussi dans l'autre sens.
- [ ] Un `userId`, un propriétaire ou une configuration falsifiés dans une requête ne changent pas l'identité appliquée.
- [ ] A enregistre un souvenir, le retrouve dans une nouvelle conversation et B ne peut ni le lire ni le supprimer ; tester aussi dans l'autre sens.
- [ ] Répéter après un redémarrage réel et contrôler les traces sans exposer de jetons.
- [ ] Vérifier les routes annexes, les protections d'origine et les limites de débit.
- [ ] Vérifier l'accès Studio et la stratégie pour les anciennes données avant toute migration.

## Sources

- [Assistant UI : intégration Clerk](https://www.assistant-ui.com/docs/integrations/auth/clerk)
- [Assistant UI : runtime LangGraph et proxy](https://www.assistant-ui.com/docs/runtimes/langgraph/overview#production-proxy-backend)
- [LangSmith : authentification et contrôle d'accès](https://docs.langchain.com/langsmith/auth)
- [LangSmith : conversations privées](https://docs.langchain.com/langsmith/resource-auth)
- [LangSmith : changelog Agent Server](https://docs.langchain.com/langsmith/agent-server-changelog)
- [Clerk : vérification des jetons](https://clerk.com/docs/reference/backend/verify-token)
