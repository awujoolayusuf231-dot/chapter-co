import type {Metadata} from 'next';
import {AdminDashboard} from '@/components/marketplace-dashboards';

export const metadata:Metadata={title:'Admin dashboard'};

export default function Admin(){return <AdminDashboard/>}
