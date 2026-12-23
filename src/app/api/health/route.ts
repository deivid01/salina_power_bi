import { NextResponse } from 'next/server';
export function GET() {
  return NextResponse.json({ status: 'ok', application: 'salina-bi', version: '0.1.0' });
}
