import { createClient } from 'npm:@supabase/supabase-js@2';
const PROJECT_REF = 'kbzsucjbzahmzjuhusgy';
function corsHeaders(req: Request) {
  const origin = req.headers.get('origin') || '';
  const site = (Deno.env.get('SITE_URL') || 'https://chapternco.vercel.app').replace(/\/+$/, '');
  const allowed = origin === site || /^http:\/\/localhost(:\d+)?$/.test(origin) || /^http:\/\/127\.0\.0\.1(:\d+)?$/.test(origin);
  return { 'Access-Control-Allow-Origin': allowed ? origin : site, 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Vary': 'Origin', 'Content-Type': 'application/json' };
}
const reply = (req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: corsHeaders(req) });
async function adminContext(req: Request) {
  const auth = req.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) throw new Error('AUTH_REQUIRED');
  const url = Deno.env.get('SUPABASE_URL');
  const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
  const serviceKey = keys.default || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) throw new Error('SERVER_NOT_CONFIGURED');
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: { user }, error } = await admin.auth.getUser(auth.slice(7));
  if (error || !user || !user.email_confirmed_at) throw new Error('AUTH_REQUIRED');
  const { data: profile } = await admin.from('profiles').select('role').eq('id', user.id).maybeSingle();
  if (profile?.role !== 'admin') throw new Error('ADMIN_REQUIRED');
  return { admin, user };
}
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (!['GET', 'POST'].includes(req.method)) return reply(req, { error: 'Method not allowed.' }, 405);
  try {
    const { admin, user } = await adminContext(req);
    if (req.method === 'GET') {
      const { data: rows } = await admin.from('platform_settings').select('key,value').in('key', ['paystack_public_key', 'paystack_mode']);
      const settings = Object.fromEntries((rows || []).map((r: any) => [r.key, r.value]));
      const publicKey = String(settings.paystack_public_key || '');
      const secretReady = Boolean(Deno.env.get('PAYSTACK_SECRET_KEY'));
      return reply(req, { configured: secretReady && Boolean(publicKey), secret_configured: secretReady, public_key: publicKey, mode: settings.paystack_mode || 'not_configured' });
    }
    const body = await req.json();
    const publicKey = String(body.public_key || '').trim();
    const secretKey = String(body.secret_key || '').trim();
    const mode = String(body.mode || '').trim();
    if (!['test', 'live'].includes(mode)) return reply(req, { error: 'Choose test or live mode.' }, 400);
    const prefix = mode === 'test' ? 'test' : 'live';
    if (!publicKey.startsWith(`pk_${prefix}_`) || !secretKey.startsWith(`sk_${prefix}_`)) return reply(req, { error: `Your public and secret keys must both be ${mode} keys.` }, 400);
    if (publicKey.length < 20 || secretKey.length < 20) return reply(req, { error: 'The Paystack keys appear incomplete.' }, 400);
    const managementToken = Deno.env.get('PROJECT_MANAGEMENT_TOKEN');
    if (!managementToken) return reply(req, { error: 'Admin key management is not initialized. Add PROJECT_MANAGEMENT_TOKEN in Supabase Edge Function Secrets first.' }, 503);
    const validation = await fetch('https://api.paystack.co/balance', { headers: { Authorization: `Bearer ${secretKey}` } });
    const validationBody = await validation.json().catch(() => ({}));
    if (!validation.ok || validationBody?.status !== true) return reply(req, { error: 'Paystack did not accept this secret key. Check the key and selected mode.' }, 400);
    const secretResponse = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/secrets`, {
      method: 'POST', headers: { Authorization: `Bearer ${managementToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify([{ name: 'PAYSTACK_SECRET_KEY', value: secretKey }]),
    });
    if (!secretResponse.ok) {
      const detail = await secretResponse.text(); console.error('Supabase secret update failed', secretResponse.status, detail.slice(0, 500));
      return reply(req, { error: secretResponse.status === 403 ? 'The Supabase management token lacks the Edge Function secrets write permission.' : 'Supabase could not update the payment secret. Check the management token and try again.' }, 502);
    }
    const now = new Date().toISOString();
    const { error: settingsError } = await admin.from('platform_settings').upsert([
      { key: 'paystack_public_key', value: JSON.stringify(publicKey), updated_at: now },
      { key: 'paystack_mode', value: JSON.stringify(mode), updated_at: now },
    ], { onConflict: 'key' });
    if (settingsError) { console.error('Public Paystack metadata save failed', settingsError); return reply(req, { error: 'The secret was updated, but the public settings could not be saved. Refresh and retry the public-key save.' }, 500); }
    await admin.from('platform_settings').upsert({ key: 'payment_settings_last_updated', value: JSON.stringify({ by: user.id, at: now, mode }), updated_at: now }, { onConflict: 'key' });
    return reply(req, { success: true, configured: true, mode, public_key: publicKey, secret_configured: true, message: 'Paystack settings saved securely. Supabase Edge Functions will read the updated secret without redeployment.' });
  } catch (error) {
    const code = error instanceof Error ? error.message : 'UNKNOWN';
    if (code === 'AUTH_REQUIRED') return reply(req, { error: 'Please sign in with a confirmed admin account.' }, 401);
    if (code === 'ADMIN_REQUIRED') return reply(req, { error: 'This account does not have Chapter & Co. admin access.' }, 403);
    console.error('manage-payment-settings error', error); return reply(req, { error: 'Payment settings could not be loaded. Please try again.' }, 500);
  }
});
