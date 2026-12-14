export const META_PIXEL_ID = '2098243417614175';

type MetaPixelEvent = 'PageView' | 'ViewContent' | 'AddToCart' | 'InitiateCheckout' | 'Purchase';

type MetaPixelFunction = {
  (...args: unknown[]): void;
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[][];
  push: MetaPixelFunction;
  loaded: boolean;
  version: string;
};

declare global {
  interface Window {
    fbq?: MetaPixelFunction;
    _fbq?: MetaPixelFunction;
    chapterCoMetaPixelInitialized?: boolean;
  }
}

export type MetaBook = {
  id: string;
  title: string;
  priceKobo: number;
};

export type VerifiedPurchase = {
  order_id: string;
  amount_kobo: number;
  currency: string;
  items: Array<{ id: string; title: string; amount_kobo: number }>;
};

function getPixel() {
  if (typeof window === 'undefined') return null;

  if (!window.fbq) {
    const pixel = ((...args: unknown[]) => {
      if (pixel.callMethod) pixel.callMethod(...args);
      else pixel.queue.push(args);
    }) as MetaPixelFunction;
    pixel.queue = [];
    pixel.push = pixel;
    pixel.loaded = true;
    pixel.version = '2.0';
    window.fbq = pixel;
    window._fbq = pixel;

    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://connect.facebook.net/en_US/fbevents.js';
    script.dataset.chapterCoMetaPixel = 'true';
    const firstScript = document.getElementsByTagName('script')[0];
    if (firstScript?.parentNode) firstScript.parentNode.insertBefore(script, firstScript);
    else document.head.appendChild(script);
  }

  if (!window.chapterCoMetaPixelInitialized) {
    window.fbq('init', META_PIXEL_ID);
    window.chapterCoMetaPixelInitialized = true;
  }

  return window.fbq;
}

function track(event: MetaPixelEvent, parameters?: Record<string, unknown>, eventId?: string) {
  const pixel = getPixel();
  if (!pixel) return;

  if (parameters && eventId) {
    pixel('track', event, parameters, { eventID: eventId });
  } else if (parameters) {
    pixel('track', event, parameters);
  } else {
    pixel('track', event);
  }
}

export function trackPageView() {
  if (typeof window === 'undefined') return;

  if (window.location.pathname === '/payment/success' && window.location.search) {
    window.history.replaceState(window.history.state, '', window.location.pathname);
  }
  track('PageView');
}

export function trackViewContent(book: MetaBook) {
  track('ViewContent', {
    content_name: book.title,
    content_ids: [book.id],
    content_type: 'product',
    value: book.priceKobo / 100,
    currency: 'NGN',
  });
}

export function trackAddToCart(book: MetaBook) {
  track('AddToCart', {
    content_name: book.title,
    content_ids: [book.id],
    content_type: 'product',
    value: book.priceKobo / 100,
    currency: 'NGN',
  });
}

export function trackInitiateCheckout(order: {
  id: string;
  items: MetaBook[];
  amountKobo: number;
}) {
  track('InitiateCheckout', {
    content_ids: order.items.map((item) => item.id),
    content_type: 'product',
    value: order.amountKobo / 100,
    currency: 'NGN',
  }, order.id);
}

export function trackVerifiedPurchase(purchase: VerifiedPurchase) {
  if (typeof window === 'undefined' || !purchase.order_id) return false;

  const storageKey = `chapter-co-meta-purchase:${purchase.order_id}`;
  try {
    if (window.localStorage.getItem(storageKey)) return false;
    window.localStorage.setItem(storageKey, new Date().toISOString());
  } catch {
    try {
      if (window.sessionStorage.getItem(storageKey)) return false;
      window.sessionStorage.setItem(storageKey, 'tracked');
    } catch (error) {
      console.error('Could not deduplicate the Meta Pixel purchase event:', error);
    }
  }

  track('Purchase', {
    content_ids: purchase.items.map((item) => item.id),
    content_type: 'product',
    content_name: purchase.items.map((item) => item.title).join(', '),
    contents: purchase.items.map((item) => ({
      id: item.id,
      quantity: 1,
      item_price: item.amount_kobo / 100,
    })),
    value: purchase.amount_kobo / 100,
    currency: purchase.currency,
  }, purchase.order_id);
  return true;
}
