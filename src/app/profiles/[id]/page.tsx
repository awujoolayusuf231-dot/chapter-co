import type { Metadata } from 'next';
import { PublicUserReviews } from '@/components/public-user-reviews';

export const metadata: Metadata = {
  title: 'Member reviews | Chapter & Co.',
  description: 'Approved community reviews on Chapter & Co.',
};

export default async function PublicProfileReviews({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <main className="public-profile-page">
      <PublicUserReviews key={id} revieweeId={id} heading="Member reviews" />
    </main>
  );
}
