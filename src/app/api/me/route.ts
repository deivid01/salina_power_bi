import { NextResponse } from 'next/server';
import { actor } from '@/server/auth';
import { db } from '@/server/db';
import { can } from '@/domain/access';
import { fail } from '@/server/http';
export async function GET() {
  try {
    const user = await actor();
    const stores = await db.store.findMany({
      where: { id: { in: user.storeIds } },
      orderBy: { id: 'asc' },
    });
    const sections = await db.section.findMany({ orderBy: { id: 'asc' } });
    return NextResponse.json({
      user,
      stores,
      sections,
      permissions: [
        'sales:read',
        'finance:read',
        'expenses:read',
        'expenses:write',
        'targets:read',
        'targets:write',
        'budget:read',
        'budget:write',
        'integration:read',
        'integration:write',
        'users:read',
        'users:write',
        'users:reset_password',
        'users:activate',
        'audit:read',
      ].filter((p) => can(user, p)),
    });
  } catch (e) {
    return fail(e);
  }
}
