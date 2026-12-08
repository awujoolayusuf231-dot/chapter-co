import { createClient } from 'npm:@supabase/supabase-js@2';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Content-Type': 'application/json' };
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
Deno.serve(async(req)=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:cors});
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 try{
  const auth=req.headers.get('Authorization')||'';if(!auth.startsWith('Bearer '))return reply({error:'Sign in to download your book.'},401);
  const keys=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}');const adminKey=keys.default||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');const url=Deno.env.get('SUPABASE_URL');if(!adminKey||!url)return reply({error:'Backend not configured.'},503);
  const admin=createClient(url,adminKey,{auth:{persistSession:false}});const {data:{user},error:authError}=await admin.auth.getUser(auth.slice(7));if(authError||!user||!user.email_confirmed_at)return reply({error:'Verify your email before downloading.'},403);
  const {purchase_id}=await req.json();if(typeof purchase_id!=='string')return reply({error:'Invalid purchase.'},400);
  const {data:purchase,error}=await admin.from('purchases').select('id,book_id,status,buyer_id').eq('id',purchase_id).eq('buyer_id',user.id).eq('status','paid').maybeSingle();if(error||!purchase)return reply({error:'No paid purchase found for this account.'},404);
  const {data:book}=await admin.from('books').select('ebook_path,format,title').eq('id',purchase.book_id).maybeSingle();if(!book?.ebook_path)return reply({error:'The ebook file is not available yet.'},404);
  const {data:link,error:linkError}=await admin.storage.from('ebooks-private').createSignedUrl(book.ebook_path,60,{download:`${String(book.title||'book').replace(/[^a-z0-9-_ ]/gi,'').trim()}.${book.format}`});if(linkError||!link?.signedUrl)return reply({error:'Could not create a secure download.'},500);
  await admin.from('download_events').insert({purchase_id:purchase.id,buyer_id:user.id});
  return reply({url:link.signedUrl,expires_in:60});
 }catch(e){console.error('create-download-link error',e);return reply({error:'Unexpected download error.'},500)}
});
