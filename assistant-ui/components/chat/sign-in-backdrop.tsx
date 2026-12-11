'use client';

import { useState, type ReactNode } from 'react';
import {
  AssistantRuntimeProvider,
  useLocalRuntime,
  type ChatModelAdapter,
} from '@assistant-ui/react';
import type { ModelKey } from '../../../src/modelKeys';
import { ChatThread } from './chat-thread';

const offline: ChatModelAdapter = {
  async run() {
    throw new Error('Connexion requise.');
  },
};

/** A purely decorative chat: no LangGraph client, history or network adapter. */
export function SignInBackdrop({ children }: { children: ReactNode }) {
  const [model, setModel] = useState<ModelKey>('deepseek');
  const runtime = useLocalRuntime(offline);
  return (
    <main className="relative h-dvh overflow-hidden">
      <div className="h-full" aria-hidden="true" inert>
        <AssistantRuntimeProvider runtime={runtime}>
          <ChatThread selectedModel={model} onModelChange={setModel} />
        </AssistantRuntimeProvider>
      </div>
      <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/20 p-3 backdrop-blur-sm">
        <section aria-label="Connexion à Versatile Agent" className="my-auto w-full max-w-[400px]">
          {children}
        </section>
      </div>
    </main>
  );
}
