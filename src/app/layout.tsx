import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { SiteHeader } from '@/components/site-header';
import { Footer } from '@/components/footer';
import { PwaServiceWorker } from '@/components/pwa-service-worker';
import { OneSignalProvider } from '@/components/onesignal-provider';
import { InAppNotificationsProvider } from '@/components/in-app-notifications';
import { SavedBooksProvider } from '@/components/saved-books-provider';
import { ShoppingCartProvider } from '@/components/shopping-cart-provider';
import { MetaPixelTracker } from '@/components/meta-pixel-tracker';
import { SITE_ORIGIN } from '@/lib/social-metadata';

export const metadata: Metadata = {
  title: {
    default: 'Chapter & Co. — Books for becoming',
    template: '%s | Chapter & Co.',
  },
  description: 'Thoughtful digital books for clearer minds, braver choices and a life that feels more like yours.',
  metadataBase: new URL(SITE_ORIGIN),
  applicationName: 'Chapter & Co.',
  alternates: { canonical: '/' },
  openGraph: {
    title: 'Chapter & Co. — Books for becoming',
    description: 'Thoughtful digital books for clearer minds, braver choices and a life that feels more like yours.',
    siteName: 'Chapter & Co.',
    type: 'website',
    url: SITE_ORIGIN,
    images: [{
      url: '/api/social/default',
      width: 1200,
      height: 630,
      alt: 'Chapter & Co. — Books for becoming',
    }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Chapter & Co. — Books for becoming',
    description: 'Thoughtful digital books for clearer minds, braver choices and a life that feels more like yours.',
    images: ['/api/social/default'],
  },
  appleWebApp: {
    capable: true,
    title: 'Chapter & Co.',
    statusBarStyle: 'default',
  },
};

export const viewport: Viewport = {
  themeColor: '#a51f2b',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>
        <OneSignalProvider>
          <ShoppingCartProvider>
            <SavedBooksProvider>
              <InAppNotificationsProvider>
                <PwaServiceWorker />
                <MetaPixelTracker />
                <SiteHeader />
                <main>{children}</main>
                <Footer />
              </InAppNotificationsProvider>
            </SavedBooksProvider>
          </ShoppingCartProvider>
        </OneSignalProvider>
      </body>
    </html>
  );
}
