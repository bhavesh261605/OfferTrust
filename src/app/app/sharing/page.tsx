import type { Metadata } from 'next';
import { requirePageSession } from '@/server/auth';
import { CandidateSharing } from './candidate-sharing';
import { HrSharing } from './hr-sharing';

export const metadata: Metadata = { title: 'Sharing & consent' };

export default async function SharingPage() {
  const session = await requirePageSession(['candidate', 'hr']);
  return session.profile.role === 'candidate' ? <CandidateSharing session={session} /> : <HrSharing session={session} />;
}
