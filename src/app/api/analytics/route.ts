import { NextResponse } from 'next/server';
import { requirePermission } from '@/server/auth';
import { analytics } from '@/server/analytics';
import { fail } from '@/server/http';
export async function GET(request: Request) {
  try {
    return NextResponse.json(
      await analytics(await requirePermission('sales:read'), new URL(request.url).searchParams),
    );
  } catch (e) {
    return fail(e);
  }
}
