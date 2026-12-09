import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
  const hostname = request.headers.get('host')?.split(':')[0].toLowerCase();
  if (hostname !== 'support.chapternco.online') {
    return NextResponse.next();
  }

  return NextResponse.rewrite(new URL('/support', request.url));
}

export const config = {
  matcher: '/',
};
