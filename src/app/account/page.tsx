import type {Metadata} from 'next';
import {AccountPortal} from '@/components/portal';
import {SellerDashboardEntry} from '@/components/marketplace-dashboards';
import {PushNotificationSettings} from '@/components/push-notification-settings';
import {AccountProfileSettings} from '@/components/account-profile-settings';
import {AccountReviewCenter} from '@/components/account-review-center';

export const metadata:Metadata={title:'Your library'};

export default async function Account({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const params = await searchParams;
  const showReviews = params.tab === 'reviews' || (Array.isArray(params.tab) && params.tab.includes('reviews'));
  return <>{showReviews && <AccountReviewCenter/>}<SellerDashboardEntry/><AccountPortal/><AccountProfileSettings/><PushNotificationSettings/></>;
}
