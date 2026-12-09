import type { Metadata } from 'next';
import { AccountBookLists } from '@/components/account-book-lists';

export const metadata: Metadata = { title: 'Recently viewed books' };

export default function RecentlyViewedPage() {
  return <AccountBookLists kind="recent" />;
}
