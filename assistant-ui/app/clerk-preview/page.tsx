'use client';

import { SignIn, UserButton, useAuth } from '@clerk/nextjs';
import { SignInBackdrop } from '@/components/chat/sign-in-backdrop';

export default function ClerkPreviewPage() {
  const { isLoaded, isSignedIn } = useAuth();
  return (
    <SignInBackdrop>
      {!isLoaded ? (
        <p>Chargement de la connexion…</p>
      ) : isSignedIn ? (
        <div className="rounded-xl bg-white p-6 text-neutral-800 shadow-xl">
          <div className="flex items-center justify-between gap-4">
            <h1>Compte connecté</h1>
            <UserButton />
          </div>
          <a className="underline" href="/">
            Ouvrir le chat
          </a>
        </div>
      ) : (
        <SignIn routing="hash" />
      )}
      <p className="mt-2 text-center text-xs text-white drop-shadow-md">
        Aperçu local · aucune conversation réelle chargée
      </p>
    </SignInBackdrop>
  );
}
