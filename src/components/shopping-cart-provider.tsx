'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

export type CartItem = {
  id: string;
  title: string;
  authorName: string;
  priceKobo: number;
  currency: string;
  sellerId: string;
};

type ShoppingCartContextValue = {
  items: CartItem[];
  ready: boolean;
  addItem(item: CartItem): boolean;
  removeItem(bookId: string): void;
  removeItems(bookIds: string[]): void;
  clear(): void;
};

const STORAGE_KEY = 'chapter-co-shopping-cart';
const ShoppingCartContext = createContext<ShoppingCartContextValue | null>(null);

function isCartItem(value: unknown): value is CartItem {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<CartItem>;
  return typeof item.id === 'string' &&
    typeof item.title === 'string' &&
    typeof item.authorName === 'string' &&
    typeof item.priceKobo === 'number' &&
    Number.isSafeInteger(item.priceKobo) &&
    item.priceKobo >= 0 &&
    typeof item.currency === 'string' &&
    item.currency === 'NGN' &&
    typeof item.sellerId === 'string';
}

export function useShoppingCart() {
  const context = useContext(ShoppingCartContext);
  if (!context) throw new Error('useShoppingCart must be used within ShoppingCartProvider.');
  return context;
}

export function ShoppingCartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [ready, setReady] = useState(false);
  const itemsRef = useRef<CartItem[]>([]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const saved = window.localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          const validItems = Array.isArray(parsed) ? parsed.filter(isCartItem) : [];
          itemsRef.current = validItems;
          setItems(validItems);
        }
      } catch (error) {
        console.error('Could not restore the shopping cart:', error);
      } finally {
        setReady(true);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const save = useCallback((nextItems: CartItem[]) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextItems));
    } catch (error) {
      console.error('Could not save the shopping cart:', error);
      throw new Error('Your cart could not be saved in this browser. Check your storage settings and try again.');
    }
    itemsRef.current = nextItems;
    setItems(nextItems);
  }, []);

  const addItem = useCallback((item: CartItem) => {
    if (!ready) throw new Error('Your cart is still loading. Please try again.');
    const currentItems = itemsRef.current;
    if (currentItems.length >= 20) {
      throw new Error('A cart checkout can include at most 20 books.');
    }
    if (currentItems.some((existing) => existing.sellerId !== item.sellerId)) {
      throw new Error('For now, a checkout can include books from one seller only. Finish or clear your current cart before adding this book.');
    }
    if (currentItems.some((existing) => existing.id === item.id)) return false;
    save([...currentItems, item]);
    return true;
  }, [ready, save]);

  const removeItem = useCallback((bookId: string) => {
    save(itemsRef.current.filter((item) => item.id !== bookId));
  }, [save]);

  const removeItems = useCallback((bookIds: string[]) => {
    const removed = new Set(bookIds);
    save(itemsRef.current.filter((item) => !removed.has(item.id)));
  }, [save]);

  const clear = useCallback(() => save([]), [save]);

  const value = useMemo(() => ({
    items,
    ready,
    addItem,
    removeItem,
    removeItems,
    clear,
  }), [items, ready, addItem, removeItem, removeItems, clear]);

  return (
    <ShoppingCartContext.Provider value={value}>
      {children}
    </ShoppingCartContext.Provider>
  );
}
