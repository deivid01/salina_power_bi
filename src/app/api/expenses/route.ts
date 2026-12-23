import { NextResponse } from 'next/server';
import { requirePermission } from '@/server/auth';
import { fail, sameOrigin, jsonBody } from '@/server/http';
import { createExpense, listExpenses } from '@/server/expenses';
export async function GET(request: Request) {
  try {
    return NextResponse.json(
      await listExpenses(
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
      await createExpense(await requirePermission('expenses:write'), await jsonBody(request)),
      { status: 201 },
    );
  } catch (e) {
    return fail(e);
  }
}
