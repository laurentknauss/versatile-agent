import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { readPdfTool } from '../pdfReader';

/**
 * Intégration sur un vrai deck de société (26 slides, 12 Mo, PowerPoint).
 * L'actif vit dans `data/`, ignoré par git (`*.pdf`) : il n'est donc jamais
 * committé, et le test se saute proprement là où il est absent.
 * L'outil ne lit QUE son dossier d'uploads : le test y branche `data/`, et ne
 * transmet plus qu'un identifiant — jamais un chemin.
 */
const DATA_DIR = resolve('data');
const REAL = 'skeena-corporate-presentation-february-2026.pdf';

// uploadDir() relit PDF_UPLOAD_DIR a chaque appel : le poser apres l'import suffit.
process.env.PDF_UPLOAD_DIR = DATA_DIR;

type Result = {
  success: boolean;
  error?: string;
  totalPages?: number;
  text?: string;
  matches?: { page: number; snippet: string }[];
};

const run = async (args: Record<string, unknown>): Promise<Result> =>
  JSON.parse((await readPdfTool.invoke(args as never)) as string) as Result;

describe.skipIf(!existsSync(resolve(DATA_DIR, REAL)))(
  'readPdf — deck réel (Skeena, 26 slides)',
  () => {
    it('extrait le dossier complet, slide par slide', async () => {
      const result = await run({ documentId: REAL });

      expect(result.success).toBe(true);
      expect(result.totalPages).toBe(26);
      expect(result.text).toContain('TSX: SKE');
      expect(result.text).toContain('--- page 26 ---');
    }, 30_000);

    it('cible une slide précise', async () => {
      const result = await run({ documentId: REAL, pages: [2] });

      expect(result.success).toBe(true);
      expect(result.text).toContain('Forward Looking Statements');
      expect(result.text).not.toContain('--- page 1 ---');
    }, 30_000);

    it('retrouve un mot-clé avec des numéros de slide valides', async () => {
      const result = await run({ documentId: REAL, query: 'reserves' });

      expect(result.success).toBe(true);
      expect(result.matches?.length).toBeGreaterThan(0);
      expect(result.matches?.every((match) => match.page >= 1 && match.page <= 26)).toBe(true);
    }, 30_000);
  }
);
