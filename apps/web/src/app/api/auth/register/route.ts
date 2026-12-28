import type { NextRequest } from 'next/server';
import { forwardAuth } from '@/lib/bff';

export async function POST(request: NextRequest) {
  return forwardAuth(request, '/auth/register');
}
