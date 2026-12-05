import { NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { COOKIE_NAME, getCurrentUser, signUserId } from '@/lib/auth';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ user: null }, { status: 200 });
  }
  return NextResponse.json({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      allergies: user.allergies,
      diet: user.diet,
      role: user.role,
      household: user.household
        ? {
            id: user.household.id,
            name: user.household.name,
            ...(user.role === 'OWNER' ? { inviteCode: user.household.inviteCode } : {}),
          }
        : null,
    },
  });
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Request body must be a JSON object.' }, { status: 400 });
    }
    const { action, email, password, name, inviteCode, householdName, allergies, diet } = body;
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

    if (action === 'logout') {
      const res = NextResponse.json({ ok: true });
      res.cookies.delete(COOKIE_NAME);
      return res;
    }

    if (action === 'login') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 254 || typeof password !== 'string' || !password) {
        return NextResponse.json({ error: 'Email and password are required.' }, { status: 400 });
      }
      const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
      if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
        return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 });
      }
      const res = NextResponse.json({ ok: true });
      res.cookies.set(COOKIE_NAME, signUserId(user.id), {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 60 * 60 * 24 * 7,
        secure: process.env.NODE_ENV === 'production',
      });
      return res;
    }

    if (action === 'register') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 254 || typeof password !== 'string' || password.length < 8 || typeof name !== 'string' || !name.trim() || name.trim().length > 80) {
        return NextResponse.json({ error: 'Enter your name and email, and use a password with at least 8 characters.' }, { status: 400 });
      }
      if ((inviteCode !== undefined && typeof inviteCode !== 'string') || (householdName !== undefined && typeof householdName !== 'string') || (typeof householdName === 'string' && householdName.trim().length > 80)) {
        return NextResponse.json({ error: 'Invite code and household name must be valid text.' }, { status: 400 });
      }
      if ((allergies !== undefined && typeof allergies !== 'string') || (diet !== undefined && typeof diet !== 'string')) {
        return NextResponse.json({ error: 'Allergies and dietary preference must be text.' }, { status: 400 });
      }
      const allergyText = (allergies || '').trim();
      const dietText = (diet || '').trim();
      if (allergyText.length > 300 || dietText.length > 80) {
        return NextResponse.json({ error: 'Allergy text must be 300 characters or less; diet preference must be 80 characters or less.' }, { status: 400 });
      }
      const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
      if (existing) {
        return NextResponse.json({ error: 'Email is already registered.' }, { status: 409 });
      }

      let householdId: string | null = null;
      let role = 'OWNER';

      if (inviteCode) {
        const hh = await prisma.household.findUnique({ where: { inviteCode } });
        if (!hh) {
          return NextResponse.json({ error: 'Invalid household invite code.' }, { status: 404 });
        }
        householdId = hh.id;
        role = 'MEMBER';
      } else {
        const code = `FAM-${randomBytes(9).toString('hex').toUpperCase()}`;
        const hh = await prisma.household.create({
          data: {
            name: householdName?.trim() || `${name.trim()}'s Household`,
            inviteCode: code,
          },
        });
        householdId = hh.id;
        await prisma.shoppingList.create({
          data: { name: 'Weekly Groceries', householdId: hh.id },
        });
      }

      const passwordHash = await bcrypt.hash(password, 10);
      const user = await prisma.user.create({
        data: {
          email: normalizedEmail,
          name: name.trim(),
          passwordHash,
          allergies: allergyText,
          diet: dietText || 'None',
          role,
          householdId,
        },
      });

      const res = NextResponse.json({ ok: true });
      res.cookies.set(COOKIE_NAME, signUserId(user.id), {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 60 * 60 * 24 * 7,
        secure: process.env.NODE_ENV === 'production',
      });
      return res;
    }

    if (action === 'update_profile') {
      const user = await getCurrentUser();
      if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      const nextName = name === undefined ? user.name : name;
      const nextAllergies = allergies === undefined ? user.allergies : allergies;
      const nextDiet = diet === undefined ? user.diet : diet;
      if (typeof nextName !== 'string' || !nextName.trim() || nextName.trim().length > 80 ||
        typeof nextAllergies !== 'string' || nextAllergies.length > 300 || typeof nextDiet !== 'string' || nextDiet.length > 80) {
        return NextResponse.json({ error: 'Enter a name (up to 80 characters), allergies (up to 300), and diet preference (up to 80).' }, { status: 400 });
      }
      await prisma.user.update({
        where: { id: user.id },
        data: {
          name: nextName.trim(),
          allergies: nextAllergies.trim(),
          diet: nextDiet.trim() || 'None',
        },
      });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (err) {
    console.error('Auth error:', err);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
