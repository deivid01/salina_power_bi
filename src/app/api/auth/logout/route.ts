import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { db } from '@/server/db';
import { SESSION_COOKIE, hashToken } from '@/server/auth';
import { sameOrigin, fail } from '@/server/http';
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const jar = await cookies(),
      token = jar.get(SESSION_COOKIE)?.value;
    if (token)
      await db.$transaction(async (tx) => {
        const session = await tx.session.findUnique({ where: { id: hashToken(token) } });
        if (session)
          await tx.audit.create({
            data: {
              actorId: session.userId,
              action: 'logout',
              entity: 'Session',
              entityId: session.userId,
            },
          });
        await tx.session.deleteMany({ where: { id: hashToken(token) } });
      });
    jar.delete(SESSION_COOKIE);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
