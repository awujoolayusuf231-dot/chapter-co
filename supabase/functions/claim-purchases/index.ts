import { createClient } from 'npm:@supabase/supabase-js@2';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Content-Type': 'application/json' };
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
Deno.serve(async(req)=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:cors});
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 try{
  const auth=req.headers.get('Authorization')||'';if(!auth.startsWith('Bearer '))return reply({error:'Please sign in first.'},401);
  const keys=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}');const adminKey=keys.default||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');const url=Deno.env.get('SUPABASE_URL');if(!adminKey||!url)return reply({error:'Backend not configured.'},503);
  const admin=createClient(url,adminKey,{auth:{persistSession:false}});const token=auth.slice(7);const {data:{user},error}=await admin.auth.getUser(token);
  if(error||!user||!user.email_confirmed_at)return reply({error:'Confirm your email address before claiming purchases.'},403);
  const email=(user.email||'').toLowerCase();const {data:rows,error:updateError}=await admin.from('purchases').update({buyer_id:user.id,claimed_at:new Date().toISOString()}).eq('status','paid').is('buyer_id',null).ilike('buyer_email',email).select('id');
  if(updateError)return reply({error:'Could not claim purchases. Please retry.'},500);
  return reply({claimed:rows?.length||0,message:rows?.length?`${rows.length} purchase(s) added to your library.`:'No unclaimed purchases were found for this email.'});
 }catch(e){console.error('claim-purchases error',e);return reply({error:'Unexpected error.'},500)}
});
