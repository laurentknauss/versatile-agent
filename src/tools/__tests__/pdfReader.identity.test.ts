import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AIMessage } from '@langchain/core/messages';
import { ToolNode } from '@langchain/langgraph/prebuilt';
import { expect, it, vi } from 'vitest';
import { userUploadDir } from '../../auth/uploadDirectory';
import { readPdfTool } from '../pdfReader';

it('opens an uploaded document only in the verified account directory', async () => {
  const root = await mkdtemp(join(tmpdir(), 'clerk-doc-'));
  try {
    vi.stubEnv('PDF_UPLOAD_DIR', root);
    vi.stubEnv('MEMORY_IDENTITY_MODE', 'authenticated');
    const dir = userUploadDir(root, 'user_A');
    await mkdir(dir);
    await copyFile('src/tools/__tests__/fixtures/sample.pdf', join(dir, 'sample.pdf'));
    const node = new ToolNode([readPdfTool]);
    const messages = [
      new AIMessage({
        content: '',
        tool_calls: [{ id: 'pdf', name: 'readPdf', args: { documentId: 'sample.pdf' } }],
      }),
    ];
    const read = async (subject: string) =>
      JSON.parse(
        (await node.invoke({ messages }, { configurable: { langgraph_auth_user_id: subject } }))
          .messages[0].content as string
      );
    expect(await read('user_A')).toMatchObject({ success: true, totalPages: 2 });
    expect(await read('user_B')).toMatchObject({
      success: false,
      error: 'Document not found: sample.pdf',
    });
  } finally {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
});
