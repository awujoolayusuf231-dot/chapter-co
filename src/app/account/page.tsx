import type {Metadata} from 'next';
import {AccountPortal} from '@/components/portal';
import {SellerDashboardEntry} from '@/components/marketplace-dashboards';
import {PushNotificationSettings} from '@/components/push-notification-settings';
import {AccountProfileSettings} from '@/components/account-profile-settings';

export const metadata:Metadata={title:'Your library'};

export default function Account(){return <><SellerDashboardEntry/><AccountPortal/><AccountProfileSettings/><PushNotificationSettings/></>}
