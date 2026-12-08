export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://kbzsucjbzahmzjuhusgy.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_-qAyTJHmQ0USdgIOKOfaqA_GKhOVg8A';
export const FUNCTIONS_URL = `${SUPABASE_URL}/functions/v1`;
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || '';
export const money = (kobo: number) => new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN',maximumFractionDigits:0}).format(Number(kobo||0)/100);
