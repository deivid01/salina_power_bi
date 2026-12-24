import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { randomUUID } from 'node:crypto';
import { loginErrors } from '@/domain/credentials';
import { allowedOrigins } from './config';
import { ApiError, isWriteConflict } from './errors';
export { ApiError } from './errors';
export function fail(error: unknown, context = { module: 'api', operation: 'request' }) {
  if (error instanceof ApiError)
    return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
  if (error instanceof ZodError)
    return NextResponse.json(
      {
        error: 'Revise os campos informados.',
        issues: error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
      },
      { status: 400 },
    );
  const code = (error as { code?: string }).code;
  if (code === 'P2002' || isWriteConflict(error))
    return NextResponse.json(
      {
        error: 'O registro já existe ou foi alterado em outra sessão. Recarregue os dados.',
        code: 'CONFLICT',
      },
      { status: 409 },
    );
  if (code === 'P2003')
    return NextResponse.json(
      { error: 'O cadastro relacionado não foi encontrado.', code: 'INVALID_REFERENCE' },
      { status: 400 },
    );
  const requestId = randomUUID();
  const e = error as { code?: string; name?: string; stack?: string };
  const unavailable = [
    'P1001',
    'P1002',
    'P1017',
    'P2024',
    'ECONNREFUSED',
    'ETIMEDOUT',
    '57P01',
    '53300',
  ].includes(code || '');
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      ...context,
      category: unavailable ? 'database_unavailable' : 'unexpected',
      code: e.code || e.name || 'UNKNOWN',
      requestId,
      stack: e.stack
        ?.split('\n')
        .filter((line) => /^\s+at /.test(line))
        .slice(0, 8)
        .join('\n'),
    }),
  );
  return NextResponse.json(
    {
      error:
        context.module === 'auth'
          ? loginErrors.UNAVAILABLE
          : 'Não foi possível concluir a operação. Tente novamente em instantes. Se o problema continuar, avise a TI.',
      code: unavailable ? 'SERVICE_UNAVAILABLE' : 'INTERNAL_ERROR',
      requestId,
    },
    { status: 503 },
  );
}
export async function textBody(request: Request) {
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 65536) {
        await reader.cancel();
        throw new ApiError(413, 'BODY_LIMIT', 'Solicitação muito grande.');
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks).toString('utf8');
}
export async function jsonBody(request: Request) {
  const text = await textBody(request);
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, 'INVALID_JSON', 'Formato inválido.');
  }
}
export function sameOrigin(request: Request) {
  if (!allowedOrigins().includes(request.headers.get('origin') ?? ''))
    throw new ApiError(403, 'ORIGIN', 'Origem não autorizada.');
}
