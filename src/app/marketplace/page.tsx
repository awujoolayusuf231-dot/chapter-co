import type { Metadata } from 'next';
import { Marketplace } from '@/components/marketplace';

export const metadata: Metadata = {
  title: 'Marketplace',
  description: 'Explore published ebooks from independent authors at Chapter & Co.',
};

export default async function MarketplacePage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string | string[] }>;
}) {
  const params = await searchParams;
  const initialCategory = Array.isArray(params.category) ? params.category[0] : params.category;
  return <Marketplace initialCategory={initialCategory} />;
}
