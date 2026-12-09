'use client';
import {useEffect,useState} from 'react';
import type {FormEvent,ReactNode} from 'react';
import Link from 'next/link';
import {createClient} from '@/lib/supabase/client';
import {FUNCTIONS_URL,SUPABASE_PUBLISHABLE_KEY,money} from '@/lib/config';
type User={id:string;email?:string};
async function edge(name:string,body:Record<string,unknown>,token?:string){const r=await fetch(`${FUNCTIONS_URL}/${name}`,{method:'POST',headers:{'Content-Type':'application/json','apikey':SUPABASE_PUBLISHABLE_KEY,...(token?{Authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body)});const j=await r.json();if(!r.ok)throw new Error(j.error||'Request failed');return j}
function useSession(){const [user,setUser]=useState<User|null>(null);const [token,setToken]=useState('');const [ready,setReady]=useState(false);useEffect(()=>{let active=true;let subscription:any;try{const client=createClient();const {data}=client.auth.onAuthStateChange((_e:string,s:any)=>{if(active){setUser(s?.user||null);setToken(s?.access_token||'')}});subscription=data.subscription;(async()=>{try{const code=new URLSearchParams(location.search).get('code');if(code){const {error}=await client.auth.exchangeCodeForSession(code);if(error)throw error;}const {data,error}=await client.auth.getSession();if(error)throw error;if(active){setUser(data.session?.user||null);setToken(data.session?.access_token||'')}}catch(error){console.error('Supabase session initialisation failed:',error);if(active){setUser(null);setToken('')}}finally{if(active)setReady(true)}})();return()=>{active=false;subscription?.unsubscribe()}}catch(error){console.error('Supabase client initialisation failed:',error);setReady(true);return()=>{active=false;subscription?.unsubscribe()}}},[]);return {user,token,ready}}
type LibraryPurchase = {
  id: string;
  amount_kobo: number;
  paid_at: string | null;
  books: { title: string; author_name: string; format: string | null }[] | { title: string; author_name: string; format: string | null } | null;
};

function accountReturnPath() {
  const next = new URLSearchParams(window.location.search).get('next');
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '';
}

export function AccountPortal() {
  const { user, ready } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  const [resendVisible, setResendVisible] = useState(false);
  const [library, setLibrary] = useState<LibraryPurchase[]>([]);
  const [busy, setBusy] = useState(false);
  const sb = () => createClient();

  useEffect(() => {
    if (!user) return;
    let active = true;
    void (async () => {
      try {
        const client = sb();
        const { data: { session }, error: sessionError } = await client.auth.getSession();
        if (sessionError) throw sessionError;
        if (session?.access_token) await edge('claim-purchases', {}, session.access_token);
        const { data, error: purchasesError } = await client
          .from('purchases')
          .select('id,amount_kobo,paid_at,books(title,author_name,format)')
          .eq('buyer_id', user.id)
          .eq('status', 'paid')
          .order('paid_at', { ascending: false });
        if (purchasesError) throw purchasesError;
        if (active) setLibrary((data || []) as LibraryPurchase[]);
      } catch (cause) {
        if (!active) return;
        setMessage(cause instanceof Error ? cause.message : 'Could not load your library.');
        setError(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [user]);

  async function authenticate(mode: 'login' | 'signup') {
    setBusy(true);
    setMessage('');
    setError(false);
    setResendVisible(false);
    try {
      const client = sb();
      if (mode === 'signup') {
        const { error: signUpError } = await client.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: `${location.origin}/account?confirmed=1` },
        });
        if (signUpError) throw signUpError;
        setMessage('Account created. Check your email and confirm your address before signing in.');
      } else {
        const { data, error: signInError } = await client.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInError) throw signInError;
        if (!data.user.email_confirmed_at) {
          await client.auth.signOut();
          setResendVisible(true);
          throw new Error('Please confirm your email before signing in.');
        }
        const returnPath = accountReturnPath();
        if (returnPath) location.assign(returnPath);
        setMessage('Signed in. Your library is loading…');
      }
    } catch (cause) {
      setError(true);
      setMessage(cause instanceof Error ? cause.message : 'Could not sign in.');
      if (cause instanceof Error && cause.message.toLowerCase().includes('confirm')) {
        setResendVisible(true);
      }
    } finally {
      setBusy(false);
    }
  }

  async function resendConfirmation() {
    setBusy(true);
    setError(false);
    setMessage('');
    try {
      const { error: resendError } = await sb().auth.resend({
        type: 'signup',
        email: email.trim(),
        options: { emailRedirectTo: `${location.origin}/account?confirmed=1` },
      });
      if (resendError) throw resendError;
      setMessage('A new confirmation email has been sent if the address is registered.');
    } catch (cause) {
      setError(true);
      setMessage(cause instanceof Error ? cause.message : 'Could not resend the confirmation email.');
    } finally {
      setBusy(false);
    }
  }

  async function download(id: string) {
    try {
      const { data: { session }, error: sessionError } = await sb().auth.getSession();
      if (sessionError) throw sessionError;
      const result = await edge('create-download-link', { purchase_id: id }, session?.access_token);
      location.assign(result.url);
    } catch (cause) {
      setError(true);
      setMessage(cause instanceof Error ? cause.message : 'Could not create a secure download.');
    }
  }

  async function signOut() {
    const { error: signOutError } = await sb().auth.signOut();
    if (signOutError) {
      setError(true);
      setMessage(signOutError.message);
    }
  }

  if (!ready) return <div className="portal"><p className="notice">Checking your account…</p></div>;

  return (
    <div className="portal narrow">
      <span className="eyebrow">YOUR READING SPACE</span>
      {!user ? (
        <section className="portal-card">
          <h1>Welcome to your library.</h1>
          <p>Use the same email address you entered at checkout. Confirm your email to connect your purchases to your bookshelf.</p>
          <label>
            Email address
            <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="email" />
          </label>
          <label>
            Password
            <span className="password-input-wrap">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                minLength={8}
                required
                autoComplete="current-password"
              />
              <button type="button" className="password-visibility" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((value) => !value)}>
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </span>
          </label>
          <div className="button-row">
            <button className="button dark" disabled={busy} onClick={() => void authenticate('login')}>Sign in</button>
            <button className="button outline" disabled={busy} onClick={() => void authenticate('signup')}>Create account</button>
          </div>
          <p className="small-note"><Link href="/account/reset-password">Forgot your password?</Link></p>
          {resendVisible && (
            <button className="button outline" type="button" disabled={busy || !email.trim()} onClick={() => void resendConfirmation()}>
              Resend confirmation email
            </button>
          )}
          {message && <p className={error ? 'form-error' : 'notice'} role={error ? 'alert' : 'status'}>{message}</p>}
          <p className="small-note">New buyers: create an account with the email used at checkout. Email confirmation is required.</p>
        </section>
      ) : (
        <>
          <div className="portal-heading">
            <div><h1>Your bookshelf.</h1><p>Signed in as {user.email}</p></div>
            <button className="button outline" onClick={() => void signOut()}>Sign out</button>
          </div>
          <div className="account-shortcuts">
            <Link href="#profile">Profile settings</Link>
            <Link href={`/profiles/${encodeURIComponent(user.id)}`}>My public reviews</Link>
            <Link href="/account?tab=reviews">Write reviews</Link>
            <Link href="/account/saved">Saved books</Link>
            <Link href="/account/recent">Recently viewed</Link>
          </div>
          {message && <p className={error ? 'form-error' : 'notice'} role={error ? 'alert' : 'status'}>{message}</p>}
          <div className="library-grid">
            {library.length ? library.map((purchase) => (
              <article className="library-card" key={purchase.id}>
                <span className="eyebrow">PURCHASED BOOK</span>
                <h3>{(Array.isArray(purchase.books) ? purchase.books[0]?.title : purchase.books?.title) || 'Your book'}</h3>
                <p>by {(Array.isArray(purchase.books) ? purchase.books[0]?.author_name : purchase.books?.author_name) || 'Independent author'} · {((Array.isArray(purchase.books) ? purchase.books[0]?.format : purchase.books?.format) || 'ebook').toUpperCase()}</p>
                <p>Paid {money(purchase.amount_kobo)}</p>
                <button className="button dark" onClick={() => void download(purchase.id)}>Download book ↓</button>
              </article>
            )) : (
              <div className="empty-state">Your bookshelf is waiting. Buy a book and claim it with this email to see it here. <Link href="/marketplace">Explore the marketplace ↗</Link></div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
export function CheckoutPortal(){const [book,setBook]=useState<any>(null);const [email,setEmail]=useState('');const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);useEffect(()=>{const id=new URLSearchParams(location.search).get('book');if(!id)return;createClient().from('books').select('id,title,author_name,price_kobo,front_cover_path').eq('id',id).eq('status','published').maybeSingle().then(({data})=>setBook(data))},[]);async function pay(){if(!book||!email.includes('@')){setMessage('Enter a valid email address.');return}setBusy(true);setMessage('Creating your secure payment session…');try{const d=await edge('initialize-payment',{book_id:book.id,email:email.trim().toLowerCase()});location.assign(d.authorization_url)}catch(e:any){setMessage(e.message);setBusy(false)}}return <div className="checkout-layout"><section><span className="eyebrow">A GOOD CHOICE, ONE CLICK AWAY</span><h1>Your next chapter is one step away.</h1><p>Buy securely without creating an account. We’ll send a purchase-claim email after payment. Confirm your email to add the book to your library.</p><p className="secure-note">● Secure payment powered by Paystack. Your card details are never stored by Chapter & Co.</p></section><section className="checkout-card"><h2>Order summary</h2>{book?<div className="order-summary"><div className="summary-cover">c.</div><div><h3>{book.title}</h3><p>by {book.author_name}</p><strong>{money(book.price_kobo)}</strong></div></div>:<p>Loading book details… If no book appears, return to the store and choose a published title.</p>}<label>Email address for delivery<input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com" required/></label><button className="button dark full" disabled={!book||busy} onClick={pay}>{busy?'Connecting securely…':'Continue to Paystack ↗'}</button>{message&&<p className="form-error">{message}</p>}<p className="small-note">By continuing, you agree to receive purchase and account emails from Chapter & Co.</p></section></div>}
export function SellerApply(){const {user,token,ready}=useSession();const [form,setForm]=useState({legal_name:'',display_name:'',category:'',bio:'',website_url:'',social_url:''});const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);async function submit(e:FormEvent){e.preventDefault();setBusy(true);try{const d=await edge('seller-portal',{action:'apply',application:form},token);setMessage(d.message||'Application submitted.')}catch(e:any){setMessage(e.message)}finally{setBusy(false)}}return <div className="portal narrow"><span className="eyebrow">INDEPENDENT AUTHORS WELCOME</span><section className="portal-card"><h1>Put your words to work in the world.</h1><p>Apply to become a Chapter & Co. seller. Approved sellers pay ₦1,500 monthly and receive 90% of each completed ebook sale.</p><div className="steps"><div><b>01</b><strong>Apply</strong><span>Tell us about your writing and author brand.</span></div><div><b>02</b><strong>Get approved</strong><span>Our team reviews your application.</span></div><div><b>03</b><strong>Publish</strong><span>Subscribe and submit PDF or EPUB books with both covers.</span></div></div>{!ready?<p>Checking sign-in…</p>:!user?<p className="notice">Please <Link href="/account">sign in or create an account</Link> before applying.</p>:<form onSubmit={submit} className="form-grid"><label>Legal name<input required minLength={2} value={form.legal_name} onChange={e=>setForm({...form,legal_name:e.target.value})}/></label><label>Author / business name<input required minLength={2} value={form.display_name} onChange={e=>setForm({...form,display_name:e.target.value})}/></label><label>Primary category<select required value={form.category} onChange={e=>setForm({...form,category:e.target.value})}><option value="">Choose a category</option>{['Business','Career','Education','Fiction','Health & wellbeing','Money','Personal growth','Religion & spirituality','Technology','Other'].map(x=><option key={x}>{x}</option>)}</select></label><label>Website (optional)<input type="url" value={form.website_url} onChange={e=>setForm({...form,website_url:e.target.value})}/></label><label>Social profile (optional)<input value={form.social_url} onChange={e=>setForm({...form,social_url:e.target.value})}/></label><label className="wide">Your author bio (at least 30 characters)<textarea required minLength={30} value={form.bio} onChange={e=>setForm({...form,bio:e.target.value})}/></label><button className="button dark wide" disabled={busy}>{busy?'Submitting…':'Submit application ↗'}</button>{message&&<p className="notice wide">{message}</p>}</form>}</section></div>}
export function SellerDashboard(){const {user,token,ready}=useSession();const [data,setData]=useState<any>(null);const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);const [upload,setUpload]=useState<any>({});const [payout,setPayout]=useState({amount:'',bank_name:'',account_name:'',account_number:''});const sb=()=>createClient();async function refresh(){if(!token)return;try{const d=await edge('seller-portal',{action:'dashboard'},token);setData(d)}catch(e:any){setMessage(e.message)}}useEffect(()=>{if(token)refresh()},[token]);
useEffect(()=>{if(!token||new URLSearchParams(location.search).get('subscription')!=='return')return;let attempts=0;setMessage('Paystack has returned you to Chapter & Co. We are confirming your subscription…');const timer=window.setInterval(async()=>{attempts++;try{const d=await edge('seller-portal',{action:'dashboard'},token);setData(d);const active=d.subscription?.status==='active'&&d.subscription?.current_period_end&&new Date(d.subscription.current_period_end)>new Date();if(active){setMessage('Your seller subscription is active. You can now upload books.');window.clearInterval(timer);const url=new URL(location.href);url.searchParams.delete('subscription');url.searchParams.delete('reference');history.replaceState({},'',url.toString())}else if(attempts>=12){setMessage('Payment return received. Your subscription is not confirmed yet. Please refresh in a moment; uploads remain locked until Paystack confirms payment.');window.clearInterval(timer)}}catch(e:any){if(attempts>=12){setMessage(e.message);window.clearInterval(timer)}}},2500);return()=>window.clearInterval(timer)},[token]);
const subscriptionActive=!!(data?.subscription?.status==='active'&&data?.subscription?.current_period_end&&new Date(data.subscription.current_period_end)>new Date());
async function shareBook(id:string,title:string){const url=`${location.origin}/books/${id}`;try{await navigator.clipboard.writeText(url);setMessage(`Public link copied for “${title}”. You can paste it into WhatsApp, social posts or ads.`)}catch{setMessage(`Copy this public link: ${url}`)}}
async function subscribe(){try{const d=await edge('seller-portal',{action:'start-subscription'},token);location.assign(d.authorization_url)}catch(e:any){setMessage(e.message)}}async function submitBook(e:FormEvent){e.preventDefault();const form=e.currentTarget as HTMLFormElement;setBusy(true);setMessage('Uploading book files…');try{const userId=user?.id;if(!userId)throw new Error('Sign in again.');const front=upload.front as File,back=upload.back as File,ebook=upload.ebook as File;if(!front||!back||!ebook)throw new Error('Both covers and the ebook file are required.');if(!['application/pdf','application/epub+zip'].includes(ebook.type)&&!ebook.name.toLowerCase().endsWith('.epub')&&!ebook.name.toLowerCase().endsWith('.pdf'))throw new Error('Upload a PDF or EPUB file.');if(ebook.size>100*1024*1024||front.size>10*1024*1024||back.size>10*1024*1024)throw new Error('Ebook max 100 MB; each cover max 10 MB.');const {data:profile}=await sb().from('profiles').select('id').eq('id',userId).single();if(!profile)throw new Error('Seller profile not found.');const slug=crypto.randomUUID();const paths={front:`${userId}/${slug}-front.${ext(front.name)}`,back:`${userId}/${slug}-back.${ext(back.name)}`,ebook:`${userId}/${slug}.${ebook.name.toLowerCase().endsWith('.epub')?'epub':'pdf'}`};const bucket=sb().storage;for(const [key,file] of [['front',front],['back',back],['ebook',ebook]] as const){const {error}=await bucket.from(key==='ebook'?'ebooks-private':'book-covers').upload(paths[key],file,{upsert:false});if(error)throw error}const fd=new FormData(form);const price=Math.round(Number(fd.get('price'))*100);const {error}=await sb().from('books').insert({seller_id:userId,title:fd.get('title'),author_name:fd.get('author_name'),category:fd.get('category'),price_kobo:price,language:fd.get('language'),format:ebook.name.toLowerCase().endsWith('.epub')?'epub':'pdf',description:fd.get('description'),front_cover_path:paths.front,back_cover_path:paths.back,ebook_path:paths.ebook,status:'pending_review'});if(error)throw error;setMessage('Book submitted for review.');form.reset();setUpload({});await refresh()}catch(e:any){setMessage(e.message)}finally{setBusy(false)}}async function requestPayout(e:FormEvent){e.preventDefault();setBusy(true);try{const d=await edge('seller-portal',{action:'request-payout',amount_kobo:Math.round(Number(payout.amount)*100),...payout},token);setMessage(d.message);setPayout({amount:'',bank_name:'',account_name:'',account_number:''});await refresh()}catch(e:any){setMessage(e.message)}finally{setBusy(false)}}if(!ready)return <div className="portal">Loading…</div>;if(!user)return <div className="portal narrow"><p className="notice">Sign in to access your seller dashboard. <Link href="/account">Go to sign in ↗</Link></p></div>;return <div className="portal"><div className="portal-heading"><div><span className="eyebrow">YOUR AUTHOR BUSINESS</span><h1>Seller dashboard</h1><p>{user.email}</p></div><button className="button outline" onClick={()=>sb().auth.signOut()}>Sign out</button></div>{message&&<p className="notice">{message}</p>}{data&&<><div className="metric-grid"><Metric title="Available for payout" value={money(data.available_kobo)}/><Metric title="Total seller earnings" value={money(data.earned_kobo)}/><Metric title="Published / total books" value={`${data.books.filter((b:any)=>b.status==='published').length} / ${data.books.length}`}/></div><section className="portal-card"><h2>Seller subscription</h2><p>₦1,500 every month. Upload and listing access requires an active subscription.</p><p className="notice">Status: {data.subscription?.status||'Not subscribed'}{data.subscription?.current_period_end?` · renews ${new Date(data.subscription.current_period_end).toLocaleDateString('en-NG')}`:''}</p><button className="button dark" onClick={subscribe} disabled={subscriptionActive}>{subscriptionActive?'Subscription active':'Pay / renew monthly subscription — ₦1,500'}</button></section><section className="portal-card"><h2>Upload a new ebook</h2><p>Both front and back covers are required. PDF and EPUB supported. Ebook max 100 MB; covers max 10 MB. Every new book is reviewed.</p>{!subscriptionActive&&<p className="notice">Book uploads are locked until your ₦1,500 monthly subscription is confirmed as active. Complete payment above, then this form will unlock automatically.</p>}<form className="form-grid" onSubmit={submitBook}><fieldset className="seller-upload-fields" disabled={!subscriptionActive||busy}><label>Book title<input name="title" required/></label><label>Author name<input name="author_name" required/></label><label>Category<input name="category" required/></label><label>Price in naira<input name="price" type="number" min="100" step="1" required/></label><label>Language<input name="language" defaultValue="English" required/></label><label>Book description<textarea name="description" required minLength={30}/></label><label>Front cover<input type="file" accept="image/*" required onChange={e=>setUpload({...upload,front:e.target.files?.[0]})}/></label><label>Back cover<input type="file" accept="image/*" required onChange={e=>setUpload({...upload,back:e.target.files?.[0]})}/></label><label className="wide">Ebook file (PDF or EPUB)<input type="file" accept=".pdf,.epub,application/pdf,application/epub+zip" required onChange={e=>setUpload({...upload,ebook:e.target.files?.[0]})}/></label><button className="button dark wide" disabled={busy||!subscriptionActive}>{busy?'Uploading…':'Submit book for review ↗'}</button></fieldset></form></section><section className="portal-card"><h2>Your books</h2>{data.books.length?data.books.map((b:any)=><div className="list-row seller-book-row" key={b.id}><span><b>{b.title}</b><small>{b.format} · {money(b.price_kobo)}</small></span><span className="seller-book-actions"><span className="status-pill">{b.status}</span>{b.status==='published'&&<><button type="button" className="button outline share-small" onClick={()=>shareBook(b.id,b.title)}>Copy public link</button><a className="button outline share-small" href={`https://wa.me/?text=${encodeURIComponent(`${b.title} — ${location.origin}/books/${b.id}`)}`} target="_blank" rel="noreferrer">WhatsApp</a></>}</span></div>):<p>No books uploaded yet.</p>}</section><section className="portal-card"><h2>Request a payout</h2><p>Manual payouts are processed by the Chapter & Co. admin team. Minimum request ₦100.</p><p><b>Available: {money(data.available_kobo)}</b></p><form className="form-grid" onSubmit={requestPayout}><label>Amount (₦)<input type="number" min="100" step="1" required value={payout.amount} onChange={e=>setPayout({...payout,amount:e.target.value})}/></label><label>Bank name<input required value={payout.bank_name} onChange={e=>setPayout({...payout,bank_name:e.target.value})}/></label><label>Account name<input required value={payout.account_name} onChange={e=>setPayout({...payout,account_name:e.target.value})}/></label><label>10-digit account number<input required minLength={10} maxLength={10} value={payout.account_number} onChange={e=>setPayout({...payout,account_number:e.target.value})}/></label><button className="button dark wide" disabled={busy}>Request payout</button></form></section><section className="portal-card"><h2>Payout history</h2>{data.payouts.map((p:any)=><div className="list-row" key={p.id}><span>{money(p.amount_kobo)}<small>{p.bank_name} · {new Date(p.requested_at).toLocaleDateString('en-NG')}</small></span><span className="status-pill">{p.status}</span></div>)}</section></>}</div>}
function ext(n:string){return n.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g,'')||'bin'}
function Metric({title,value}:{title:string;value:string}){return <div className="metric"><small>{title}</small><strong>{value}</strong></div>}
export function AdminDashboard(){const {user,token,ready}=useSession();const [data,setData]=useState<any>(null);const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);async function load(){try{const d=await edge('seller-portal',{action:'admin-dashboard'},token);setData(d)}catch(e:any){setMessage(e.message)}}useEffect(()=>{if(token)load()},[token]);async function review(kind:string,id:string,decision:string){setBusy(true);try{await edge('seller-portal',{action:'admin-review',kind,id,decision},token);setMessage(kind==='application'?(decision==='approved'?'Seller application approved. The seller can now subscribe.':'Seller application rejected.'):(kind==='book'?(decision==='published'?'Book published successfully.':'Book rejected.'):'Payout updated.'));await load()}catch(e:any){setMessage(e.message)}finally{setBusy(false)}}if(!ready)return <div className="portal">Loading…</div>;if(!user)return <div className="portal narrow"><p className="notice">Sign in with your administrator account. <Link href="/account">Sign in ↗</Link></p></div>;return <div className="portal"><div className="portal-heading"><div><span className="eyebrow">MARKETPLACE OPERATIONS</span><h1>Admin dashboard</h1><p>{user.email}</p></div><Link className="button outline" href="/admin/settings">Payment settings</Link></div>{message&&<p className="form-error">{message}</p>}{data&&<><div className="metric-grid"><Metric title="Paid orders" value={String(data.paid_orders.length)}/><Metric title="Gross sales" value={money(data.paid_orders.reduce((n:number,p:any)=>n+Number(p.amount_kobo),0))}/><Metric title="Platform fees" value={money(data.paid_orders.reduce((n:number,p:any)=>n+Number(p.platform_fee_kobo),0))}/></div><AdminList title="Seller applications" empty="No seller applications." items={data.applications} render={(a:any)=><><b>{a.display_name}</b><small>{a.profiles?.email} · {a.category}</small><p>{a.bio}</p><Action busy={busy} yes="Approve" no="Reject" onYes={()=>review('application',a.id,'approved')} onNo={()=>review('application',a.id,'rejected')}/></>}/><AdminList title="Books awaiting review" empty="No books waiting for review." items={data.books.filter((b:any)=>b.status==='pending_review')} render={(b:any)=><><b>{b.title}</b><small>{b.author_name} · {b.profiles?.email} · {b.format} · {money(b.price_kobo)}</small><Action busy={busy} yes="Publish" no="Reject" onYes={()=>review('book',b.id,'published')} onNo={()=>review('book',b.id,'rejected')}/></>}/><AdminList title="Payout requests" empty="No payout requests waiting." items={data.payouts} render={(p:any)=><><b>{money(p.amount_kobo)} · {p.profiles?.email}</b><small>{p.bank_name} · {p.account_name} · account ending {String(p.account_number).slice(-4)}</small><Action busy={busy} yes="Mark processing" no="Reject" onYes={()=>review('payout',p.id,'processing')} onNo={()=>review('payout',p.id,'rejected')}/><button className="button dark" disabled={busy} onClick={()=>{const ref=prompt('Enter the bank transfer reference before marking paid:');if(ref)edge('seller-portal',{action:'admin-review',kind:'payout',id:p.id,decision:'paid',payment_reference:ref},token).then(load).catch((e:any)=>setMessage(e.message))}}>Mark paid with reference</button></>}/></>}</div>}
function AdminList({title,empty,items,render}:{title:string;empty:string;items:any[];render:(x:any)=>ReactNode}){return <section className="portal-card"><h2>{title}</h2>{items.length?items.map(x=><article className="admin-item" key={x.id}>{render(x)}</article>):<p>{empty}</p>}</section>}
function Action({busy,yes,no,onYes,onNo}:{busy:boolean;yes:string;no:string;onYes:()=>void;onNo:()=>void}){return <div className="button-row"><button className="button dark" disabled={busy} onClick={onYes}>{yes}</button><button className="button outline" disabled={busy} onClick={onNo}>{no}</button></div>}
export function PaymentSettings(){const {user,token,ready}=useSession();const [mode,setMode]=useState('test');const [publicKey,setPublicKey]=useState('');const [secretKey,setSecretKey]=useState('');const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);async function save(e:FormEvent){e.preventDefault();setBusy(true);try{const r=await fetch(`${FUNCTIONS_URL}/manage-payment-settings`,{method:'POST',headers:{'Content-Type':'application/json','apikey':SUPABASE_PUBLISHABLE_KEY,Authorization:`Bearer ${token}`},body:JSON.stringify({mode,public_key:publicKey,secret_key:secretKey})});const d=await r.json();if(!r.ok)throw new Error(d.error||'Could not save settings');setMessage(d.message||'Settings updated.');setSecretKey('')}catch(e:any){setMessage(e.message)}finally{setBusy(false)}}useEffect(()=>{if(!token)return;fetch(`${FUNCTIONS_URL}/manage-payment-settings`,{headers:{apikey:SUPABASE_PUBLISHABLE_KEY,Authorization:`Bearer ${token}`}}).then(r=>r.json()).then(d=>{if(d.public_key)setPublicKey(d.public_key);if(d.mode==='test'||d.mode==='live')setMode(d.mode);if(d.configured)setMessage(`Paystack ${d.mode} mode is configured.`)}).catch((e:any)=>setMessage(e.message))},[token]);if(!ready)return <div className="portal">Loading…</div>;if(!user)return <div className="portal narrow"><p className="notice">Sign in with your administrator account. <Link href="/account">Sign in ↗</Link></p></div>;return <div className="portal narrow"><span className="eyebrow">ADMINISTRATION</span><section className="portal-card"><h1>Payment settings</h1><p>Paystack secret keys are sent directly to the protected Supabase Edge Function and are never stored in this website or returned to your browser.</p><form className="form-grid" onSubmit={save}><label>Mode<select value={mode} onChange={e=>setMode(e.target.value)}><option value="test">Test</option><option value="live">Live</option></select></label><label>Paystack public key<input value={publicKey} onChange={e=>setPublicKey(e.target.value)} required autoComplete="off"/></label><label className="wide">Paystack secret key<input type="password" value={secretKey} onChange={e=>setSecretKey(e.target.value)} required autoComplete="new-password"/></label><button className="button dark wide" disabled={busy}>{busy?'Validating…':'Validate and save keys'}</button></form>{message&&<p className="notice">{message}</p>}<Link href="/admin">← Back to admin dashboard</Link></section></div>}
