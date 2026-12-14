import type { Metadata } from 'next';
import { CartCheckoutPortal, CheckoutPortal } from '@/components/checkout-portal';

export const metadata: Metadata = { title: 'Secure checkout' };

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ book?: string; cart?: string }>;
}) {
  const params = await searchParams;
  if (params.cart === '1') return <CartCheckoutPortal />;
  if (!params.book) return <p className="notice">Select a book before starting checkout.</p>;
  return <CheckoutPortal bookId={params.book} />;
}
