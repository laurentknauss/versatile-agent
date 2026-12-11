import { describe, expect, it } from 'vitest';

import { DEFAULT_LOCAL_URI, resolveMemoryUri } from '../memoryStore';

/**
 * Résolution de l'URI de la mémoire — la seule décision de câblage entre le
 * module et MongoDB. Aucune connexion n'est ouverte ici : on vérifie la
 * précédence, les chaînes vides et le garde-fou de production.
 */

const env = (values: Record<string, string | undefined>): NodeJS.ProcessEnv =>
  values as NodeJS.ProcessEnv;

describe('resolveMemoryUri', () => {
  it('préfère MONGODB_ATLAS_URI quand elle est définie', () => {
    const uri = resolveMemoryUri(
      env({
        MONGODB_ATLAS_URI: 'mongodb+srv://user:pw@testcluster.scfqs.mongodb.net/langgraph',
        MONGODB_LOCAL_URI: 'mongodb://127.0.0.1:27017/?directConnection=true',
      })
    );

    expect(uri).toContain('testcluster.scfqs.mongodb.net/langgraph');
    expect(uri).not.toContain('127.0.0.1');
  });

  it('ajoute les échéances absentes de l’URI', () => {
    const uri = resolveMemoryUri(
      env({ MONGODB_ATLAS_URI: 'mongodb+srv://user:pw@cluster.mongodb.net/langgraph' })
    );

    expect(uri).toMatch(/serverSelectionTimeoutMS=\d+/);
    expect(uri).toMatch(/connectTimeoutMS=\d+/);
    expect(uri).toMatch(/socketTimeoutMS=\d+/);
  });

  it('respecte une échéance déjà présente dans l’URI sans la dupliquer', () => {
    const uri = resolveMemoryUri(
      env({
        MONGODB_ATLAS_URI:
          'mongodb+srv://user:pw@cluster.mongodb.net/langgraph?serverSelectionTimeoutMS=1234',
      })
    );

    expect(uri.match(/serverSelectionTimeoutMS=/g)).toHaveLength(1);
    expect(uri).toContain('serverSelectionTimeoutMS=1234');
  });

  it('traite une variable vide comme absente (piège de `.env.example`)', () => {
    const uri = resolveMemoryUri(
      env({
        MONGODB_ATLAS_URI: '',
        MONGODB_LOCAL_URI: 'mongodb://127.0.0.1:27099/?directConnection=true',
      })
    );

    expect(uri).toContain('127.0.0.1:27099');
  });

  it('retombe sur le conteneur local par défaut en développement', () => {
    expect(resolveMemoryUri(env({}))).toContain(DEFAULT_LOCAL_URI.split('?')[0]);
  });

  it('refuse de démarrer en production sans URI Atlas', () => {
    expect(() => resolveMemoryUri(env({ NODE_ENV: 'production' }))).toThrow(
      /MONGODB_ATLAS_URI is required in production/
    );
  });

  it('accepte la production dès qu’une URI Atlas est fournie', () => {
    expect(() =>
      resolveMemoryUri(
        env({ NODE_ENV: 'production', MONGODB_ATLAS_URI: 'mongodb+srv://u:p@c.mongodb.net/db' })
      )
    ).not.toThrow();
  });
});
