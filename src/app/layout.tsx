import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { SiteHeader } from '@/components/site-header';
import { Footer } from '@/components/footer';
export const metadata: Metadata = {title:{default:'Chapter & Co. — Books for becoming',template:'%s | Chapter & Co.'},description:'Thoughtful digital books for clearer minds, braver choices and a life that feels more like yours.',metadataBase:new URL(process.env.NEXT_PUBLIC_SITE_URL||'https://chapterandco.com')};
export default function RootLayout({children}:{children:ReactNode}){return <html lang="en"><body><SiteHeader/><main>{children}</main><Footer/></body></html>}
