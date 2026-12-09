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
3. Set `NEXT_PUBLIC_SITE_URL` to `https://chapternco.vercel.app`. Set `NEXT_PUBLIC_ONESIGNAL_APP_ID` to the public OneSignal App ID; `NEXT_PUBLIC_ONESIGNAL_SAFARI_WEB_ID` is only needed for a legacy Safari certificate setup. The Supabase URL and public publishable key already have safe public defaults in `src/lib/config.ts`; you can still override them in `.env.local`.
4. Run:

   ```bash
   npm install
   npm run dev
   ```

5. Open `http://localhost:3000`.

Do not add Paystack secret keys, Supabase secret/service-role keys, or `PROJECT_MANAGEMENT_TOKEN` to `.env.local`, Vercel environment variables, or browser code. They remain in Supabase Edge Function Secrets.

`NEXT_PUBLIC_ONESIGNAL_APP_ID` is already listed in `.env.example`; for local development set it in the project-root `.env.local`. For production, add it under Vercel → Project Settings → Environment Variables for Production (and Preview if needed), then redeploy because `NEXT_PUBLIC_*` values are included at build time.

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
   - `NEXT_PUBLIC_ONESIGNAL_APP_ID`
   - `NEXT_PUBLIC_ONESIGNAL_SAFARI_WEB_ID` (only for legacy Safari certificate setups)
3. Add the existing domain to the Vercel project after confirming a preview deployment works.
4. Update Supabase Auth URL Configuration with the production Site URL `https://chapternco.vercel.app` and allow these redirects:
   - `https://chapternco.vercel.app/account`
   - `https://chapternco.vercel.app/account/reset-password`
   - Add your local development URL only while testing locally.
5. Update the Supabase Edge Function `SITE_URL` secret to `https://chapternco.vercel.app` (no trailing slash). This is a manual secret change; do not put it in browser code.

### Install the mobile app

The web manifest uses standalone display mode. To hide the normal browser address bar and menu, install Chapter & Co. from the browser (Chrome: menu → **Install app** or **Add to Home screen**; iPhone: Safari Share → **Add to Home Screen**) and launch it from the new home-screen icon. A website cannot hide browser controls while it is open in a regular browser tab. Previously downloaded Next.js static assets are cached for repeat visits; account data, checkout, and other live Supabase features still require a network connection.
6. Apply `supabase/migrations/20261208190000_seller_subscription_enforcement.sql` and `supabase/migrations/20261209100000_secure_marketplace_reviews.sql` to the existing Supabase project before deploying updated functions. The new review migration adds security-definer RPCs that verify paid-purchase ownership, expose only approved public reviews, and restrict moderation to admins.
7. Configure the `book-covers` and `ebooks-private` upload policies in Supabase Storage as described below. Keep the existing public cover read policy. The public `avatars` bucket and its user-folder policies are configured separately; do not recreate them.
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

Every published ebook has a public product URL at `/books/<book-id>`. The page displays its cover, title, author, description, format and price, and links directly to checkout. It is public and does not require a buyer account. It includes canonical Open Graph and Twitter metadata with a branded 1200×630 preview generated from that book's public cover and description.

Sellers see share controls for each published book in `/seller`: copy the public link or open a WhatsApp share. Use the copied `/books/<book-id>` URL in Facebook/Instagram campaigns, WhatsApp broadcasts, newsletters and other ads. Draft, pending-review and rejected books do not get public product pages.

## Buyer accounts, saved books, and verified reviews

The account menu links to the buyer library, profile settings, saved books (`/account/saved`) and recently viewed books (`/account/recent`). Saved/recent records are queried with the signed-in Supabase client and depend on the existing per-user RLS policies. Only published books are shown in those lists. The profile editor uses `profiles.display_name` and `profiles.avatar_path`; avatar files are stored under the signed-in user's UUID in a public `avatars` bucket.

Review submission is available only to a confirmed account that owns a paid purchase. Apply `20261209100000_secure_marketplace_reviews.sql` before enabling reviews. It removes direct browser table privileges and exposes narrowly scoped RPCs for buyer submission, the buyer's own review status, published approved reviews, and admin moderation. Review writes are pending until an administrator approves them in `/admin`. The functions do not alter payment, download, or seller subscription flows.

The profile editor uploads uniquely named files to `avatars/{user.id}/{filename}`, displays their public URL, and uses the existing per-user Storage policies to replace or remove the account's avatar. Keep private ebooks in `ebooks-private`; the avatar UI does not alter that bucket or its policies.

Password recovery uses `/account/reset-password`. Add that redirect to Supabase Auth URL Configuration. Email HTML templates are provided in [supabase/email-templates/confirm-signup.html](./supabase/email-templates/confirm-signup.html), [supabase/email-templates/reset-password.html](./supabase/email-templates/reset-password.html), and [supabase/email-templates/change-email.html](./supabase/email-templates/change-email.html). Copy each template into its matching Supabase Auth email template and confirm the redirect allowlist. Templates are not active until saved in the Supabase Dashboard.

The homepage keeps its existing content and adds scroll-reveal effects to the four category cards and editorial book, plus gentle motion on the existing three CSS book mockups. All effects respect `prefers-reduced-motion`.

## Seller subscription return and upload gating

The Paystack subscription callback returns to `/seller?subscription=return`. The seller dashboard refreshes the subscription state while the verified Paystack webhook records payment. If confirmation is delayed, the seller can refresh the payment status; the server verifies the stored Paystack reference and keeps uploads locked until the webhook activates a valid subscription. A new charge is blocked while Paystack reports the previous attempt as pending or successful, and retry is offered only after Paystack reports failure, abandonment, reversal, or that the reference was not found. The upload form remains disabled until the subscription row is `active` and its `current_period_end` is still in the future. A browser redirect by itself does not grant upload access. The database RLS/storage rules remain the final enforcement layer.

Payout requests load Nigerian banks and resolve account numbers through the existing `seller-portal` Edge Function. The browser sends the selected `bank_code` and Paystack-resolved account name, but the Edge Function resolves the account again and verifies the bank and account name before inserting the existing payout fields. No database migration is needed for this verification flow; deploy the updated `seller-portal` function.

## PWA, offline use, and email

The app includes an installable web manifest and a service worker that shows a small offline page when navigation fails. Authenticated pages, checkout, Supabase responses, and payment data are not cached. Serve the deployed app over HTTPS for mobile installation. On iOS, use Safari's **Share → Add to Home Screen**; supported Chromium browsers offer their own install option.

Purchase confirmation emails are sent by the `paystack-webhook` Edge Function through Resend. Configure `RESEND_API_KEY`, `EMAIL_FROM`, and `SITE_URL` in Supabase Edge Function Secrets, and verify the sender domain/address in Resend before sending. If `RESEND_API_KEY` is missing, the webhook records the payment but logs that the confirmation email was skipped. Email delivery errors are visible in the function logs. Never put Resend or payment secrets in browser or Vercel public variables.

## Web push and in-app notifications

The root layout initializes the OneSignal Web SDK once, without requesting permission on page load. Signed-in Supabase users are associated through their UUID as the OneSignal External ID and logged out of OneSignal when they sign out. Users enable or disable browser push from the signed-in account page.

The existing offline PWA worker owns `/`. OneSignal therefore uses its own worker at `public/push/onesignal/OneSignalSDKWorker.js` with the matching `/push/onesignal/` scope; keep these scopes separate. In OneSignal, configure the exact production site origin and the **Custom Code** integration. The in-app bell reads only the signed-in user's existing `public.notifications` rows, listens for Realtime inserts, and updates `read_at` through the existing RLS policies. The browser never inserts notifications or changes their recipient.

Push delivery must remain server-side. Configure any OneSignal REST API key only in Supabase Edge Function Secrets (never in `.env.local`, Vercel public variables, or browser code), and ensure the existing backend notification producers target the OneSignal External ID matching `notifications.user_id`.
