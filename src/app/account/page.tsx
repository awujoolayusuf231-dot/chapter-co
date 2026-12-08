import type {Metadata} from 'next';
import {AccountPortal} from '@/components/portal';
import {SellerDashboardEntry} from '@/components/marketplace-dashboards';

export const metadata:Metadata={title:'Your library'};

export default function Account(){return <><SellerDashboardEntry/><AccountPortal/></>}
