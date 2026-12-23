import { NextResponse } from 'next/server';
import { requirePermission } from '@/server/auth';
import { fail, sameOrigin, jsonBody } from '@/server/http';
import { createRecurrence, listRecurrences } from '@/server/recurrences';
export async function GET(request: Request) {
  try {
    return NextResponse.json(
      await listRecurrences(
        await requirePermission('expenses:read'),
        new URL(request.url).searchParams,
      ),
    );
  } catch (e) {
    return fail(e);
  }
}
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    return NextResponse.json(
      await createRecurrence(await requirePermission('expenses:write'), await jsonBody(request)),
      { status: 201 },
    );
  } catch (e) {
    return fail(e);
  }
}
