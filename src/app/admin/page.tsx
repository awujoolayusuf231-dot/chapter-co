import type {Metadata} from 'next';
import {AdminDashboard} from '@/components/marketplace-dashboards';
import {AdminMarketplaceReviews} from '@/components/admin-marketplace-reviews';

export const metadata:Metadata={title:'Admin dashboard'};

export default function Admin(){return <><AdminDashboard/><AdminMarketplaceReviews/></>}
