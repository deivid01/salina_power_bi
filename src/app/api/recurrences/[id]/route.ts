import { NextResponse } from 'next/server';
import { requirePermission } from '@/server/auth';
import { fail, sameOrigin, jsonBody } from '@/server/http';
import { changeRecurrence } from '@/server/recurrences';
export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    sameOrigin(request);
    const user = await requirePermission('expenses:write');
    return NextResponse.json(
      await changeRecurrence(user, (await ctx.params).id, await jsonBody(request)),
    );
  } catch (e) {
    return fail(e);
  }
}
