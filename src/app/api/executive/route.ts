import { NextResponse } from 'next/server';
import { executive } from '@/server/executive';
import { requirePermission } from '@/server/auth';
import { fail } from '@/server/http';
export async function GET(request: Request) {
  try {
    return NextResponse.json(
      await executive(await requirePermission('sales:read'), new URL(request.url).searchParams),
    );
  } catch (e) {
    return fail(e);
  }
}
