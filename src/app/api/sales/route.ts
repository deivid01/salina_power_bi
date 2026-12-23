import { NextResponse } from 'next/server';
import { requirePermission } from '@/server/auth';
import { fail } from '@/server/http';
import { salesReport, salesScope } from '@/server/sales';

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const scope = await salesScope(await requirePermission('sales:read'), params);
    return NextResponse.json(await salesReport(scope, params.get('sections') === 'show'));
  } catch (error) {
    return fail(error);
  }
}
