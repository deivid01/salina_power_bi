import { NextResponse } from 'next/server';
import { requirePermission } from '@/server/auth';
import { fail, jsonBody, sameOrigin } from '@/server/http';
import { changeExpense } from '@/server/expenses';
async function change(request: Request, ctx: { params: Promise<{ id: string }> }, remove: boolean) {
  try {
    sameOrigin(request);
    const user = await requirePermission('expenses:write');
    const { id } = await ctx.params;
    return NextResponse.json(await changeExpense(user, id, await jsonBody(request), remove));
  } catch (e) {
    return fail(e);
  }
}
export function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return change(request, ctx, false);
}
export function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return change(request, ctx, true);
}
