import { describe, it, expect } from 'vitest';
import { resolve } from 'node:path';
import { readPdfTool } from '../pdfReader';

/**
 * Fixture PDF reelle : 2 pages, sans accents (police base14).
 * L'outil ne lit QUE le dossier des documents importes : le test y branche le dossier des
 * fixtures, et ne transmet plus qu'un identifiant — jamais un chemin.
 */
const FIXTURES = resolve('src/tools/__tests__/fixtures');
const FIXTURE = 'sample.pdf';

// uploadDir() relit PDF_UPLOAD_DIR a chaque appel : le poser apres l'import suffit.
process.env.PDF_UPLOAD_DIR = FIXTURES;

type Result = {
  success: boolean;
  error?: string;
  text?: string;
  totalPages?: number;
  message?: string;
  matches?: { page: number; snippet: string }[];
};

const run = async (args: Record<string, unknown>): Promise<Result> =>
  JSON.parse(await readPdfTool.invoke(args as never));

describe('readPdf — extraction', () => {
  it('extrait le texte des deux pages avec un marqueur par page', async () => {
    const result = await run({ documentId: FIXTURE });

    expect(result.success).toBe(true);
    expect(result.totalPages).toBe(2);
    expect(result.text).toContain('--- page 1 ---');
    expect(result.text).toContain('ALPHA report');
    expect(result.text).toContain('--- page 2 ---');
    expect(result.text).toContain('BETA annex');
  });

  it('ne renvoie que les pages demandées', async () => {
    const result = await run({ documentId: FIXTURE, pages: [2] });

    expect(result.success).toBe(true);
    expect(result.text).toContain('BETA annex');
    expect(result.text).not.toContain('ALPHA report');
    expect(result.text).not.toContain('--- page 1 ---');
  });

  it('refuse une page hors du document', async () => {
    const result = await run({ documentId: FIXTURE, pages: [9] });

    expect(result.success).toBe(false);
    expect(result.error).toContain('the document has 2 page(s)');
  });
});

describe('readPdf — recherche par mot-clé', () => {
  it('renvoie des extraits avec leur numéro de page, insensible à la casse', async () => {
    const result = await run({ documentId: FIXTURE, query: 'alpha' });

    expect(result.success).toBe(true);
    expect(result.matches).toHaveLength(2);
    expect(result.matches?.map((match) => match.page)).toEqual([1, 2]);
    expect(result.matches?.[0].snippet).toContain('ALPHA report');
    expect(result.matches?.[1].snippet).toContain('lowercase alpha');
  });

  it('signale l’absence d’occurrence sans échouer', async () => {
    const result = await run({ documentId: FIXTURE, query: 'introuvable' });

    expect(result.success).toBe(true);
    expect(result.matches).toEqual([]);
    expect(result.message).toContain('No occurrence');
  });

  it('traite une parenthèse comme un littéral (pas d’expression régulière invalide)', async () => {
    const result = await run({ documentId: FIXTURE, query: '(' });

    expect(result.success).toBe(true);
    expect(result.matches).toEqual([]);
  });

  it('traite « a* » comme un littéral et se termine', async () => {
    const result = await run({ documentId: FIXTURE, query: 'a*' });

    expect(result.success).toBe(true);
    expect(result.matches).toEqual([]);
  });
});

describe('readPdf — garde-fous', () => {
  it('refuse un identifiant qui ressemble à un chemin', async () => {
    const result = await run({ documentId: '/etc/hostname' });

    expect(result.success).toBe(false);
    expect(result.error).toContain('Invalid document identifier');
  });

  it('refuse un identifiant qui remonte le dossier', async () => {
    const result = await run({ documentId: '../package.json' });

    expect(result.success).toBe(false);
    expect(result.error).toContain('Invalid document identifier');
  });

  it('refuse un document absent', async () => {
    const result = await run({ documentId: 'absent.pdf' });

    expect(result.success).toBe(false);
    expect(result.error).toContain('Document not found');
  });

  it('refuse un document qui n’est pas un PDF', async () => {
    // package.json vit à la racine du dépôt : on y branche le dossier d'uploads le temps du test.
    process.env.PDF_UPLOAD_DIR = process.cwd();
    try {
      const result = await run({ documentId: 'package.json' });

      expect(result.success).toBe(false);
      expect(result.error).toContain('not a PDF');
    } finally {
      process.env.PDF_UPLOAD_DIR = FIXTURES;
    }
  });
});

describe('readPdf — contrat de l’outil', () => {
  it('porte le nom attendu par le modèle', () => {
    expect(readPdfTool.name).toBe('readPdf');
  });

  it('rejette un identifiant vide et une page nulle', () => {
    expect(readPdfTool.schema.safeParse({ documentId: '' }).success).toBe(false);
    expect(readPdfTool.schema.safeParse({ documentId: FIXTURE, pages: [0] }).success).toBe(false);
  });
});
