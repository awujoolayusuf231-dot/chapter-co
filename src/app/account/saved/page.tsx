import type { Metadata } from 'next';
import { AccountBookLists } from '@/components/account-book-lists';

export const metadata: Metadata = { title: 'Saved books' };

export default function SavedBooksPage() {
  return <AccountBookLists kind="saved" />;
}
