import { NextResponse } from 'next/server';
import { requirePermission } from '@/server/auth';
import { fail } from '@/server/http';
import { salesHierarchy } from '@/server/vertical';

export async function GET() {
  try {
    await requirePermission('finance:read');
    return NextResponse.json(await salesHierarchy());
  } catch (error) {
    return fail(error);
  }
}
