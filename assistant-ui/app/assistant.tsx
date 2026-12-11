'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import { useAuth, UserButton, RedirectToSignIn } from '@clerk/nextjs';
import type { ModelKey } from '../../src/modelKeys';
import { AssistantRuntimeProvider, AuiConfig, Tools } from '@assistant-ui/react';
import {
  unstable_createLangGraphStream,
  useLangGraphRuntime,
  type LangChainMessage,
} from '@assistant-ui/react-langgraph';
import { ChatThread } from '@/components/chat/chat-thread';
import { createClient } from '@/lib/chatApi';
import { createLangGraphThreadListAdapter } from '@/lib/langgraph-thread-list-adapter';
import { pdfAttachmentAdapter } from '@/lib/pdf-attachment-adapter';
import { withModelSelection } from '@/lib/model-stream';
import toolkit from './toolkit';

const ASSISTANT_ID = process.env['NEXT_PUBLIC_LANGGRAPH_ASSISTANT_ID']!;

export function Assistant() {
  const { isLoaded, isSignedIn, userId, sessionId } = useAuth();
  if (!isLoaded) return null;
  if (!isSignedIn) return <RedirectToSignIn />;
  return <AccountChat key={`${userId}:${sessionId}`} userId={userId} />;
}

function AccountChat({ userId }: { userId: string }) {
  const [selectedModel, setSelectedModel] = useState<ModelKey>('deepseek');
  const selectedModelRef = useRef<ModelKey>('deepseek');
  const onModelChange = useCallback((model: ModelKey) => {
    selectedModelRef.current = model;
    setSelectedModel(model);
  }, []);
  const client = useMemo(() => createClient(userId), [userId]);
  const stream = useMemo(
    () =>
      withModelSelection(
        unstable_createLangGraphStream({ client, assistantId: ASSISTANT_ID }),
        () => selectedModelRef.current
      ),
    [client]
  );
  const threadListAdapter = useMemo(() => createLangGraphThreadListAdapter(client), [client]);
  // Rendus d'outils : les appels `flightTracker`, `airportBoard` et `openWeatherMap`
  // sont dessinés par les composants du toolkit au lieu du repli brut (voir app/toolkit.tsx).
  const config = useMemo(() => AuiConfig({ tools: Tools({ toolkit }) }), []);

  const runtime = useLangGraphRuntime({
    unstable_allowCancellation: true,
    // Sans adaptateur, le bouton « + » du composer lève « Attachments are not
    // supported » (erreur silencieuse : aucun écouteur attachmentAddError).
    // Celui-ci accepte application/pdf et publie le chemin serveur du fichier,
    // que l'outil readPdf sait ouvrir.
    adapters: {
      attachments: pdfAttachmentAdapter,
    },
    stream,
    create: async () => {
      const { thread_id } = await client.threads.create();
      return { externalId: thread_id };
    },
    load: async (externalId) => {
      const state = await client.threads.getState<{
        messages: LangChainMessage[];
      }>(externalId);
      return {
        messages: state.values.messages,
      };
    },
    // Owns the sidebar thread list: list/create/delete/title all go through
    // the LangGraph client (the `create` and `delete` options above are
    // ignored while this adapter is set).
    unstable_threadListAdapter: threadListAdapter,
  });

  return (
    <AssistantRuntimeProvider runtime={runtime} config={config}>
      <div className="fixed top-2 right-3 z-30">
        <UserButton />
      </div>
      <ChatThread selectedModel={selectedModel} onModelChange={onModelChange} />
    </AssistantRuntimeProvider>
  );
}
