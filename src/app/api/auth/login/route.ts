import { NextResponse } from 'next/server';
import { isLoginError } from '@/domain/credentials';
import { createSession } from '@/server/auth';
import { verifyLogin } from '@/server/session';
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
    const user = await verifyLogin(async () =>
      form ? Object.fromEntries(new URLSearchParams(await textBody(request))) : jsonBody(request),
    );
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
