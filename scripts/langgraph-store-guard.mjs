#!/usr/bin/env node
/**
 * Garde-fou des fichiers de persistance du serveur `langgraph dev`.
 *
 * POURQUOI CE SCRIPT
 * ------------------
 * `langgraph dev` persiste les threads dans `.langgraph_api/*.json` via
 * `FileSystemPersistence` (`@langchain/langgraph-api/dist/storage/persist.mjs`) :
 *
 *     try   { this.data = await deserialize(await fs.readFile(this.filepath, "utf-8")); }
 *     catch { this.data = this.defaultSchema(); }        // ← silencieux
 *     …
 *     await fs.writeFile(this.filepath, serialize(this.data), "utf-8");   // ← non atomique
 *
 * Deux défauts en découlent, mesurés sur ce dépôt le 2026-12-03 :
 *
 *  1. **Écriture non atomique** — l'écriture est déclenchée 3 s après la dernière
 *     mutation (`schedulePersist`). Un arrêt (Ctrl+C, redémarrage `--reload`, OOM)
 *     pendant l'écriture laisse un fichier tronqué : constaté à 524 288 octets
 *     exactement (512 Kio), JSON invalide, 37 blobs sérialisés dont 18 décodables.
 *  2. **Relecture silencieuse** — au démarrage suivant, `deserialize` échoue, le
 *     `catch` remplace l'état par un schéma vide et le serveur repart comme si le
 *     thread n'avait jamais existé : **aucun log, aucune erreur**. La première
 *     écriture suivante écrase définitivement le contenu d'origine.
 *
 * Ce script ne peut pas rendre l'écriture atomique (le code est dans
 * `node_modules`), mais il supprime la **perte silencieuse** :
 *
 *  - fichier valide   → copie de secours `<fichier>.bak` (état connu bon) ;
 *  - fichier corrompu → mis en quarantaine `<fichier>.corrupt-<horodatage>`, puis
 *    restauré depuis `.bak` s'il existe, sinon laissé absent pour que le serveur
 *    en recrée un vide — avec un avertissement explicite.
 *
 * PIÈGE À NE PAS OUBLIER : sous `langgraph dev`, un checkpointer fourni au graphe
 * (`createAgent({ checkpointer })`) est **écrasé** par celui du serveur, exactement
 * comme le `store` (`dist/graph/load.mjs:53-58` — `compiled.checkpointer = options?.checkpointer
 * ?? undefined` puis `else { compiled.checkpointer = checkpointer }`). On ne peut donc
 * pas brancher un `MongoDBSaver` pour échapper au fichier : seul `createEmbedServer`
 * le permettrait (cf. `dealing-with-long-term-memory.md` §4).
 *
 * Usage : `node scripts/langgraph-store-guard.mjs` (branché sur `predev` / `prestart`).
 * Sortie : code 0 dans tous les cas — un garde-fou ne doit jamais bloquer le dev.
 */

import { copyFile, readdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const STORE_DIR = path.resolve(process.cwd(), '.langgraph_api');
const ts = () => new Date().toISOString().replace(/[:.]/g, '').replace('T', '-').slice(0, 19);

const log = (kind, message) => {
  const prefix = kind === 'warn' ? '⚠️ ' : kind === 'ok' ? '✅ ' : 'ℹ️ ';
  console.log(`${prefix}[store-guard] ${message}`);
};

const isValidJson = async (file) => {
  try {
    JSON.parse(await readFile(file, 'utf8'));
    return true;
  } catch {
    return false;
  }
};

if (!existsSync(STORE_DIR)) {
  log('info', `${path.relative(process.cwd(), STORE_DIR)} absent — rien à vérifier.`);
  process.exit(0);
}

const files = (await readdir(STORE_DIR)).filter(
  (name) => name.endsWith('.json') && !name.includes('.corrupt-') && !name.endsWith('.bak')
);

if (files.length === 0) {
  log('info', 'aucun fichier de persistance à vérifier.');
  process.exit(0);
}

let restored = 0;
let quarantined = 0;

for (const name of files) {
  const file = path.join(STORE_DIR, name);
  const backup = `${file}.bak`;
  const size = (await stat(file)).size;

  if (await isValidJson(file)) {
    await copyFile(file, backup);
    log(
      'ok',
      `${name} valide (${size.toLocaleString('fr-FR')} octets) — sauvegarde ${path.basename(backup)}.`
    );
    continue;
  }

  const quarantinedAt = `${file}.corrupt-${ts()}`;
  await rename(file, quarantinedAt);
  quarantined++;

  if (existsSync(backup) && (await isValidJson(backup))) {
    await copyFile(backup, file);
    restored++;
    log('warn', `${name} était CORROMPU (${size.toLocaleString('fr-FR')} octets, JSON invalide).`);
    log('warn', `  → mis en quarantaine : ${path.basename(quarantinedAt)}`);
    log(
      'warn',
      `  → restauré depuis ${path.basename(backup)} (les dernières mutations sont perdues).`
    );
  } else {
    log(
      'warn',
      `${name} était CORROMPU (${size.toLocaleString('fr-FR')} octets, JSON invalide) et aucun ${path.basename(backup)} valide n'existe.`
    );
    log('warn', `  → mis en quarantaine : ${path.basename(quarantinedAt)}`);
    log('warn', '  → le serveur va recréer un état VIDE : les threads de ce fichier sont perdus.');
  }
}

// Un fichier de quarantaine n'a pas à rester indéfiniment : on ne garde que les 5 plus récents.
const quarantines = (await readdir(STORE_DIR)).filter((n) => n.includes('.corrupt-')).sort();
for (const old of quarantines.slice(0, Math.max(0, quarantines.length - 5))) {
  await rm(path.join(STORE_DIR, old), { force: true });
  log('info', `quarantaine ancienne supprimée : ${old}`);
}

if (quarantined === 0) {
  log('ok', 'aucune corruption détectée.');
} else {
  log('warn', `bilan : ${quarantined} fichier(s) corrompu(s), ${restored} restauré(s).`);
}
