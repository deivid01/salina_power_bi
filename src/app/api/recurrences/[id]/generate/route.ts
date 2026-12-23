import { NextResponse } from 'next/server';
import { requirePermission } from '@/server/auth';
import { fail, sameOrigin, jsonBody } from '@/server/http';
import { generateRecurrence } from '@/server/recurrences';
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    sameOrigin(request);
    const user = await requirePermission('expenses:read');
    return NextResponse.json(
      await generateRecurrence(user, (await ctx.params).id, await jsonBody(request)),
    );
  } catch (e) {
    return fail(e);
  }
}
