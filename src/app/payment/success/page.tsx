import { PaymentSuccessTracker } from '@/components/payment-success-tracker';

export default async function PaymentSuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ reference?: string | string[] }>;
}) {
  const params = await searchParams;
  const reference = typeof params.reference === 'string' ? params.reference : '';
  return <PaymentSuccessTracker reference={reference} />;
}
