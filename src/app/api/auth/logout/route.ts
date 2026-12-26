import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE, closeSession } from '@/server/session';
import { sameOrigin, fail } from '@/server/http';
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const jar = await cookies(),
      token = jar.get(SESSION_COOKIE)?.value;
    if (token) await closeSession(token);
    jar.delete(SESSION_COOKIE);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
