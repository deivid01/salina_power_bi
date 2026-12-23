import { NextResponse } from 'next/server';
import { db } from '@/server/db';
export async function GET() {
  try {
    await db.setting.findUnique({ where: { key: 'sync' }, select: { key: true } });
    return NextResponse.json({ status: 'ready' });
  } catch {
    return NextResponse.json({ status: 'unavailable' }, { status: 503 });
  }
}
