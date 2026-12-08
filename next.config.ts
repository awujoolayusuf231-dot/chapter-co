import type { NextConfig } from 'next';
const nextConfig: NextConfig = { poweredByHeader: false, async redirects(){ return [
{source:'/account.html',destination:'/account',permanent:true},
{source:'/checkout.html',destination:'/checkout',permanent:true},
{source:'/payment-success.html',destination:'/payment/success',permanent:true},
{source:'/seller-dashboard.html',destination:'/seller',permanent:true},
{source:'/admin-dashboard.html',destination:'/admin',permanent:true},
{source:'/admin-settings.html',destination:'/admin/settings',permanent:true}
]; } };
export default nextConfig;
