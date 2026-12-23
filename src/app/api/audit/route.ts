import { NextResponse } from 'next/server';
import { requirePermission } from '@/server/auth';
import { db } from '@/server/db';
import { fail } from '@/server/http';
export async function GET() {
  try {
    await requirePermission('audit:read');
    const rows = await db.audit.findMany({
      select: {
        id: true,
        actorId: true,
        action: true,
        entity: true,
        entityId: true,
        createdAt: true,
        before: true,
        after: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const users = await db.user.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.actorId))] } },
      select: { id: true, name: true },
    });
    return NextResponse.json(
      rows.map((r) => ({
        ...r,
        actorName: users.find((u) => u.id === r.actorId)?.name ?? r.actorId,
      })),
    );
  } catch (e) {
    return fail(e);
  }
}
