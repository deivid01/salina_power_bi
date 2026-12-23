import { NextResponse } from 'next/server';
import { db } from '@/server/db';
import { requirePermission } from '@/server/auth';
import { fail, sameOrigin, jsonBody, ApiError } from '@/server/http';
import { referenceInput } from '@/domain/industry';
import { snapshot } from '@/server/audit';
import { z } from 'zod';
import { normalizeName } from '@/domain/indicators';
export async function GET(request: Request) {
  try {
    await requirePermission('targets:read');
    const p = new URL(request.url).searchParams;
    const q = z
      .string()
      .max(100)
      .parse(p.get('q') ?? '');
    const page = z.coerce
      .number()
      .int()
      .min(1)
      .max(10000)
      .parse(p.get('page') ?? 1);
    const organization = p.get('organization')
      ? z.enum(['ABRAS', 'APAS']).parse(p.get('organization'))
      : undefined;
    const referenceYear = p.get('year')
      ? z.coerce.number().int().min(1990).max(2100).parse(p.get('year'))
      : undefined;
    const category = p.get('category')
      ? z
          .enum(['rentabilidade', 'perdas', 'eficiencia', 'vendas', 'precos', 'outros'])
          .parse(p.get('category'))
      : undefined;
    const documentType = p.get('documentType')
      ? z.enum(['pesquisa', 'noticia', 'metodologia']).parse(p.get('documentType'))
      : undefined;
    return NextResponse.json(
      await db.industryReference.findMany({
        where: {
          organization,
          referenceYear,
          category,
          documentType,
          AND: normalizeName(q)
            .split(' ')
            .filter(Boolean)
            .map((term) => ({ searchText: { contains: term } })),
        },
        orderBy: [{ referenceYear: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * 25,
        take: 25,
      }),
    );
  } catch (e) {
    return fail(e);
  }
}
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const user = await requirePermission('targets:write');
    const input = referenceInput.parse(await jsonBody(request));
    if (
      input.revisionOf &&
      !(await db.industryReference.findUnique({ where: { id: input.revisionOf } }))
    )
      throw new ApiError(400, 'INVALID_REFERENCE', 'Publicação anterior não encontrada.');
    const row = await db.$transaction(async (tx) => {
      const row = await tx.industryReference.create({
        data: { ...input, verification: 'company_review', createdBy: user.id },
      });
      await tx.audit.create({
        data: {
          actorId: user.id,
          action: 'register_publication',
          entity: 'IndustryReference',
          entityId: row.id,
          after: snapshot(row),
        },
      });
      return row;
    });
    return NextResponse.json(row, { status: 201 });
  } catch (e) {
    return fail(e);
  }
}
