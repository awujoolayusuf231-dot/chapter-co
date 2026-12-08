import type {Metadata} from 'next';
import {SellerDashboard} from '@/components/marketplace-dashboards';

export const metadata:Metadata={title:'Seller dashboard'};

export default function Seller(){return <SellerDashboard/>}
