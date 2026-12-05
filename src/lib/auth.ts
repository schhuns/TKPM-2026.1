import crypto from 'crypto';
import { cookies } from 'next/headers';
import { prisma } from './prisma';

const SECRET = process.env.SESSION_SECRET || (process.env.NODE_ENV === 'production' ? '' : 'smart-grocery-local-development-secret');

function getSecret() {
  if (!SECRET) throw new Error('SESSION_SECRET must be set in production.');
  return SECRET;
}
const COOKIE_NAME = 'sg_session';

export function signUserId(userId: string): string {
  const sig = crypto.createHmac('sha256', getSecret()).update(userId).digest('hex');
  return `${userId}.${sig}`;
}

export function verifySessionToken(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [userId, sig] = parts;
  const expected = crypto.createHmac('sha256', getSecret()).update(userId).digest('hex');
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  return userId;
}

export async function getCurrentUser() {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return null;
  const userId = verifySessionToken(token);
  if (!userId) return null;
  return prisma.user.findUnique({
    where: { id: userId },
    include: { household: true },
  });
}

export { COOKIE_NAME };
