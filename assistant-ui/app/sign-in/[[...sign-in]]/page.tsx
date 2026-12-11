import { SignInBackdrop } from '@/components/chat/sign-in-backdrop';
import { SignIn } from '@clerk/nextjs';
import { Suspense } from 'react';

export default function SignInPage() {
  return (
    <SignInBackdrop>
      <Suspense>
        <SignIn />
      </Suspense>
    </SignInBackdrop>
  );
}
