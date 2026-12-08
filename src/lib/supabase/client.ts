import { createBrowserClient } from '@supabase/ssr';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '@/lib/config';
export function createClient() {
  if (!SUPABASE_PUBLISHABLE_KEY) throw new Error('Supabase publishable key is missing. Add NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to .env.local.');
  return createBrowserClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
}
