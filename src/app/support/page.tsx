import type { Metadata } from 'next';
import Link from 'next/link';

const supportUrl = 'https://support.chapternco.online';
const supportEmail = 'hello@chapterandco.com';

export const metadata: Metadata = {
  title: 'Customer support',
  description: 'Get help with your Chapter & Co. account, purchases, digital books, or seller experience.',
  metadataBase: new URL(supportUrl),
  alternates: { canonical: supportUrl },
  openGraph: {
    title: 'Chapter & Co. Customer Support',
    description: 'Help with your account, purchases, digital books, and seller experience.',
    url: supportUrl,
    siteName: 'Chapter & Co.',
    type: 'website',
  },
};

export default function SupportPage() {
  return (
    <div className="support-page">
      <section className="support-hero">
        <div className="support-brand-lockup" aria-label="Chapter & Co.">
          <span className="brand-mark">c.</span>
          <span>chapter<span className="brand-light"> &amp; co.</span></span>
        </div>
        <span className="eyebrow">CUSTOMER CARE</span>
        <h1>How can we help?</h1>
        <p>Find answers about your Chapter &amp; Co. account, purchases, digital books, and selling.</p>
        <a className="button dark" href={`mailto:${supportEmail}`}>Email our support team</a>
      </section>

      <div className="support-content">
        <section className="support-contact-card" aria-labelledby="support-contact-heading">
          <span className="support-contact-icon" aria-hidden="true">✉</span>
          <div>
            <span className="eyebrow">WE’RE HERE TO HELP</span>
            <h2 id="support-contact-heading">Contact support</h2>
            <p>Tell us what happened and include the email address on your account or your order reference when relevant.</p>
            <a href={`mailto:${supportEmail}`}>{supportEmail}</a>
          </div>
        </section>

        <section className="support-faq" aria-labelledby="support-faq-heading">
          <span className="eyebrow">QUICK ANSWERS</span>
          <h2 id="support-faq-heading">Common questions</h2>
          <article>
            <h3>Where can I find a book I purchased?</h3>
            <p>Sign in with the email used at checkout and open <Link href="/account">Your library</Link>. Paid purchases appear there when payment is confirmed.</p>
          </article>
          <article>
            <h3>How do I access or download my book?</h3>
            <p>Open the book in Your library and use its available reading or download option. If it is missing, contact us with your order reference.</p>
          </article>
          <article>
            <h3>How can I get help with selling?</h3>
            <p>Visit the <Link href="/seller">seller dashboard</Link> for your books, sales, and payouts. Contact support if you need help with your seller account.</p>
          </article>
          <article>
            <h3>What should I include when reporting a problem?</h3>
            <p>Share a short description, the email on your account, and any relevant order reference. Never send your password or full payment-card details.</p>
          </article>
        </section>
      </div>

      <p className="support-return-link"><Link href="/marketplace">Return to Chapter &amp; Co. ↗</Link></p>
    </div>
  );
}
