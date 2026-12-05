import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';

export async function GET() {
  const user = await getCurrentUser();
  if (!user || !user.householdId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const plans = await prisma.mealPlan.findMany({
    where: { householdId: user.householdId },
    orderBy: { date: 'asc' },
  });
  return NextResponse.json({ plans });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || !user.householdId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Request body must be a JSON object.' }, { status: 400 });
  }
  const { date, mealType, recipeTitle } = body;
  const parsedDate = typeof date === 'string' ? new Date(date) : null;
  if (!parsedDate || Number.isNaN(parsedDate.getTime()) || !['Breakfast', 'Lunch', 'Dinner'].includes(mealType) || typeof recipeTitle !== 'string' || !recipeTitle.trim() || recipeTitle.trim().length > 120) {
    return NextResponse.json({ error: 'Date, meal type, and recipe title are required' }, { status: 400 });
  }
  const plan = await prisma.mealPlan.create({
    data: {
      date: parsedDate,
      mealType,
      recipeTitle: recipeTitle.trim(),
      householdId: user.householdId,
    },
  });
  return NextResponse.json({ plan });
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user || !user.householdId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 });

  const existing = await prisma.mealPlan.findFirst({
    where: { id, householdId: user.householdId },
  });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  await prisma.mealPlan.delete({ where: { id: existing.id } });
  return NextResponse.json({ ok: true });
}
