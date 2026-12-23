import { NextResponse } from 'next/server';
import { verify } from 'argon2';
import { isLoginError, loginErrors, loginInput } from '@/domain/credentials';
import { db } from '@/server/db';
import { createSession, rateLimit } from '@/server/auth';
import { ApiError, fail, jsonBody, sameOrigin, textBody } from '@/server/http';

function formRedirect(location: string) {
  return new NextResponse(null, {
    status: 303,
    headers: { Location: location, 'Cache-Control': 'no-store' },
  });
}

export async function POST(request: Request) {
  const form =
    request.headers.get('content-type')?.split(';')[0].trim() ===
    'application/x-www-form-urlencoded';
  try {
    sameOrigin(request);
    await rateLimit('login:global', 100);
    const { username, password } = loginInput.parse(
      form
        ? Object.fromEntries(new URLSearchParams(await textBody(request)))
        : await jsonBody(request),
    );
    await rateLimit(`login:${username}`);
    const user = await db.user.findUnique({ where: { username } });
    const valid = user ? await verify(user.passwordHash, password) : false;
    if (!user || !valid) throw new ApiError(401, 'INVALID_LOGIN', loginErrors.INVALID_LOGIN);
    if (!user.active) throw new ApiError(401, 'INACTIVE_ACCOUNT', loginErrors.INACTIVE_ACCOUNT);
    await db.$transaction(async (tx) => {
      await tx.audit.create({
        data: { actorId: user.id, action: 'login', entity: 'User', entityId: user.id },
      });
      await tx.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
      await tx.rateLimit.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    });
    await createSession(user.id);
    return form ? formRedirect('/') : NextResponse.json({ ok: true });
  } catch (e) {
    const response = fail(e, { module: 'auth', operation: 'login' });
    if (!form) return response;
    const code =
      e instanceof ApiError && isLoginError(e.code)
        ? e.code
        : response.status === 400
          ? 'INVALID_LOGIN'
          : 'UNAVAILABLE';
    return formRedirect(`/login?erro=${code}`);
  }
}
