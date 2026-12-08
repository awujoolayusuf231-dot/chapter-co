import { createClient } from 'npm:@supabase/supabase-js@2';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Content-Type':'application/json'};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
Deno.serve(async(req)=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:cors});if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 try{
  const paystackKey=Deno.env.get('PAYSTACK_SECRET_KEY');const keys=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}');const adminKey=keys.default||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');const url=Deno.env.get('SUPABASE_URL');
  if(!paystackKey||!adminKey||!url)return reply({error:'Payment service is not configured yet.'},503);
  const body=await req.json();const bookId=String(body.book_id||'');const email=String(body.email||'').trim().toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!/^[0-9a-f-]{36}$/i.test(bookId))return reply({error:'Enter a valid email and select a valid book.'},400);
  const admin=createClient(url,adminKey,{auth:{persistSession:false}});
  const {data:book,error:bookError}=await admin.from('books').select('id,title,price_kobo,currency,seller_id,status').eq('id',bookId).eq('status','published').maybeSingle();
  if(bookError||!book)return reply({error:'This book is not currently available.'},404);
  const amount=Number(book.price_kobo);if(!Number.isSafeInteger(amount)||amount<100)return reply({error:'This book has an invalid price.'},400);
  const platformFee=Math.floor(amount*0.10);const sellerNet=amount-platformFee;const reference='CC-'+crypto.randomUUID().replaceAll('-','').toUpperCase();
  const {data:purchase,error:insertError}=await admin.from('purchases').insert({book_id:book.id,buyer_email:email,amount_kobo:amount,currency:book.currency||'NGN',status:'pending',paystack_reference:reference,platform_fee_kobo:platformFee,seller_net_kobo:sellerNet,seller_settlement_mode:'manual'}).select('id').single();
  if(insertError||!purchase)return reply({error:'Could not create your order. Please try again.'},500);
  const {data:seller}=await admin.from('profiles').select('paystack_subaccount_code').eq('id',book.seller_id).maybeSingle();
  const settlementMode=seller?.paystack_subaccount_code?'paystack_subaccount':'manual';
  const {error:settlementError}=await admin.from('purchases').update({seller_settlement_mode:settlementMode}).eq('id',purchase.id);
  if(settlementError)return reply({error:'Could not prepare seller settlement.'},500);
  const origin=req.headers.get('origin');const callback=(origin||Deno.env.get('SITE_URL')||'https://chapterandco.vercel.app')+'/payment/success';
  const paystackBody:Record<string,unknown>={email,amount,currency:book.currency||'NGN',reference,callback_url:callback,metadata:{purchase_id:purchase.id,book_id:book.id,platform_fee_kobo:platformFee,seller_net_kobo:sellerNet}};
  if(seller?.paystack_subaccount_code){paystackBody.subaccount=seller.paystack_subaccount_code;paystackBody.transaction_charge=platformFee;paystackBody.bearer='account';}
  const init=await fetch('https://api.paystack.co/transaction/initialize',{method:'POST',headers:{Authorization:'Bearer '+paystackKey,'Content-Type':'application/json'},body:JSON.stringify(paystackBody)});
  const result=await init.json();if(!init.ok||!result.status||!result.data?.authorization_url){await admin.from('purchases').update({status:'failed'}).eq('id',purchase.id);return reply({error:result.message||'Paystack could not initialize this payment.'},502);}
  return reply({authorization_url:result.data.authorization_url,reference});
 }catch(e){console.error('initialize-payment error',e);return reply({error:'Unexpected payment error. Please try again.'},500)}
});
