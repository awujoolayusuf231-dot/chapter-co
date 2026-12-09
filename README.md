# Chapter & Co. — Next.js migration

A Next.js 16 App Router implementation of the Chapter & Co. Nigerian ebook marketplace. The existing Supabase project, Postgres data, Auth users, Storage buckets, Paystack account and Resend setup are retained. This is a parallel migration package: the old static website is not deleted or overwritten.

## Stack

- Next.js 16.5.0 App Router + React 19.2 + TypeScript
- Supabase Auth with `@supabase/ssr` cookie-based sessions; browser/server clients and Next.js 16 `proxy.ts` refresh
- Existing Supabase Postgres, RLS, public `book-covers` bucket and private `ebooks-private` bucket
- Existing Supabase Edge Functions for Paystack initialization/webhooks, purchase claiming, signed downloads, seller portal and admin payment settings
- Existing Paystack and Resend credentials remain in Supabase Edge Function Secrets, not Next.js environment variables

## Pages migrated

| Next.js route | Purpose |
|---|---|
| `/` | Editorial storefront, category filters and published catalogue |
| `/marketplace` | Complete published catalogue with live search, category filters and sorting |
| `/checkout?book=<uuid>` | Guest checkout; initializes Paystack via existing Edge Function |
| `/payment/success` | Paystack return page; payment is only confirmed by the webhook |
| `/account` | Sign in, signup, verified-email purchase claim and secure library downloads |
| `/sell` | Seller application |
| `/seller` | Subscription, PDF/EPUB upload with mandatory front/back covers, books, earnings and payout requests |
| `/admin` | Admin seller approvals, book moderation, payouts and sales summary |
| `/admin/settings` | Admin Paystack key configuration through the protected Edge Function |

Business rules retained: 10% platform fee / 90% seller share; seller subscription ₦1,500 monthly; PDF and EPUB; guest buyer checkout; signed private download links; manual payout requests unless a seller's Paystack subaccount is configured.

## Local setup

1. Install Node.js 22 LTS or later and npm.
2. Copy `.env.example` to `.env.local`.
3. Set `NEXT_PUBLIC_SITE_URL` to the existing Chapter & Co. domain. The previous payment-function fallback references `https://chapterandco.com`; confirm that is still the active domain before cutover. The Supabase URL and public publishable key already have safe public defaults in `src/lib/config.ts`; you can still override them in `.env.local`.
4. Run:

   ```bash
   npm install
   npm run dev
   ```

5. Open `http://localhost:3000`.

Do not add Paystack secret keys, Supabase secret/service-role keys, or `PROJECT_MANAGEMENT_TOKEN` to `.env.local`, Vercel environment variables, or browser code. They remain in Supabase Edge Function Secrets.

## Admin access

1. Register through `/account` and confirm the email address.
2. In the Supabase SQL Editor for project `kbzsucjbzahmzjuhusgy`, promote only the account you own (replace the email):

   ```sql
   update public.profiles
   set role = 'admin', updated_at = now()
   where lower(email) = lower('YOUR-ADMIN-EMAIL@example.com');
   ```

3. Confirm exactly one row was updated. Never expose a public admin registration flow or let users update their own role.
4. Sign in at `/account`, then visit `/admin` or `/admin/settings`.
5. For admin-managed Paystack key rotation, `PROJECT_MANAGEMENT_TOKEN` must already exist in Supabase Edge Function Secrets with the `edge_functions_secrets_write` permission, and `SITE_URL` must be the exact production origin.

## Deployment and existing domain cutover

This migration package does not change DNS, the current Vercel project, or the live domain. Before cutover:

1. In Vercel, import the GitHub repository and select the project root (the folder containing `package.json`). Vercel should detect Next.js automatically; keep the default build command (`npm run build`) and output settings.
2. Add these public environment variables in the Vercel project settings for Preview and Production:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - `NEXT_PUBLIC_SITE_URL` (the deployed site origin, with no trailing slash)
3. Add the existing domain to the Vercel project after confirming a preview deployment works.
4. Update Supabase Auth URL Configuration with the deployed domain and redirect URL `https://YOUR-DOMAIN/account`.
5. Update the Supabase Edge Function `SITE_URL` secret to the deployed domain.
6. Apply `supabase/migrations/20261208190000_seller_subscription_enforcement.sql` to the existing Supabase project before deploying the updated Edge Functions. It installs atomic seller-application review, subscription columns used for webhook idempotency, and the book-row upload guard.
7. Configure the `book-covers` and `ebooks-private` upload policies in Supabase Storage as described below. Keep the existing public cover read policy.
8. Deploy the updated `seller-portal` and `paystack-webhook` Edge Functions. The seller-portal function uses the migration RPC for approval, allows approved sellers to open the dashboard without an active subscription, verifies a pending Paystack transaction before allowing a retry, and provides secure bank-list, account-resolution, and payout-request actions. The webhook verifies and records subscription payments idempotently.
9. Keep the existing Paystack webhook URL pointed at the same `paystack-webhook` function. No Paystack dashboard URL change is required if it already targets this function.
10. Run the end-to-end checklist below in Paystack test mode before switching live traffic.

Keep the old deployment available for rollback until the new deployment passes the test checklist.

### Applying and deploying the seller changes

The migration is additive and does not delete seller, book, payment, or profile data. Apply it in the Supabase SQL Editor for project `kbzsucjbzahmzjuhusgy` by opening and running the SQL in [supabase/migrations/20261208190000_seller_subscription_enforcement.sql](./supabase/migrations/20261208190000_seller_subscription_enforcement.sql). Confirm the query completes successfully before deploying the functions.

Supabase owns `storage.objects` as a managed table. Do not run `ALTER TABLE storage.objects` or create Storage policies from a SQL role that does not own it; use **Storage → Policies** in the Supabase Dashboard. Remove or update existing seller `INSERT`/`UPDATE` policies that permit uploads to `book-covers` or `ebooks-private` without a subscription (permissive policies are combined with OR). Add an `INSERT` policy and an `UPDATE` policy for `authenticated` with this condition:

```sql
bucket_id in ('book-covers', 'ebooks-private')
and public.chapter_co_can_upload_books()
and (
  (storage.foldername(name))[1] = auth.uid()::text
  or public.chapter_co_is_admin()
)
```

For `UPDATE`, use this same expression for both **USING** and **WITH CHECK**. The migration creates the helper functions and book-row policy, but intentionally leaves Storage policy DDL to the managed Storage policy editor.

With the Supabase CLI installed and authenticated, deploy the changed functions from the repository root:

```bash
supabase functions deploy seller-portal --project-ref kbzsucjbzahmzjuhusgy
supabase functions deploy paystack-webhook --project-ref kbzsucjbzahmzjuhusgy
```

Keep the existing `SUPABASE_URL`, service-role secret, `PAYSTACK_SECRET_KEY`, `SITE_URL`, and email secrets configured in Supabase Edge Function Secrets. Do not copy secret values into `.env.local` or Vercel.

## Required end-to-end tests before production

- Email signup, confirmation, sign-in, sign-out, and session refresh across routes
- Seller application, admin approval, subscription initialization, verified initial charge, renewal, failed invoice and cancellation
- Seller uploads with active subscription, both covers, PDF and EPUB; ensure inactive sellers cannot upload
- Admin book approval and storefront visibility
- Buyer guest checkout, Paystack test charge, webhook signature + transaction verification, purchase email, claim with same verified email
- Private signed download authorization and expiry
- 10% / 90% fee calculation, seller-subaccount split path, manual payout request and admin processing/paid-reference path
- Admin payment-key update in test mode and then live-mode readiness

## Important limitations

- The project has not been connected to the user's Vercel account or domain DNS in this workspace, so no live deployment/domain cutover is claimed.
- No real Paystack payment, recurring subscription or email end-to-end test has been run during this migration.
- Seller identity/KYC, legal acceptance, refunds, disputes, automatic bank transfers, and automatic Paystack subaccount creation are not implemented.
- A signed download link limits access but cannot stop someone copying a downloaded PDF or EPUB.


## Public product pages and seller promotion

Every published ebook has a public product URL at `/books/<book-id>`. The page displays its cover, title, author, description, format and price, and links directly to checkout. It is public and does not require a buyer account. It includes Open Graph and Twitter metadata with the book cover and description so that links can generate previews when shared in social posts and ads.

Sellers see share controls for each published book in `/seller`: copy the public link or open a WhatsApp share. Use the copied `/books/<book-id>` URL in Facebook/Instagram campaigns, WhatsApp broadcasts, newsletters and other ads. Draft, pending-review and rejected books do not get public product pages.

## Seller subscription return and upload gating

The Paystack subscription callback returns to `/seller?subscription=return`. The seller dashboard refreshes the subscription state while the verified Paystack webhook records payment. If confirmation is delayed, the seller can refresh the payment status; the server verifies the stored Paystack reference and keeps uploads locked until the webhook activates a valid subscription. A new charge is blocked while Paystack reports the previous attempt as pending or successful, and retry is offered only after Paystack reports failure, abandonment, reversal, or that the reference was not found. The upload form remains disabled until the subscription row is `active` and its `current_period_end` is still in the future. A browser redirect by itself does not grant upload access. The database RLS/storage rules remain the final enforcement layer.

Payout requests load Nigerian banks and resolve account numbers through the existing `seller-portal` Edge Function. The browser sends the selected `bank_code` and Paystack-resolved account name, but the Edge Function resolves the account again and verifies the bank and account name before inserting the existing payout fields. No database migration is needed for this verification flow; deploy the updated `seller-portal` function.
