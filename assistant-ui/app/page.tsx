import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import { Assistant } from './assistant';

export default async function Home() {
  if (!(await auth()).isAuthenticated) redirect('/sign-in');
  return (
    <main className="h-dvh">
      <Assistant />
    </main>
  );
}
