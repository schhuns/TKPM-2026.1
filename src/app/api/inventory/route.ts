import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';

export async function GET() {
  const user = await getCurrentUser();
  if (!user || !user.householdId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const items = await prisma.inventoryItem.findMany({
    where: { householdId: user.householdId },
    orderBy: [{ expiryDate: 'asc' }, { name: 'asc' }],
  });

  const now = new Date();
  const threeDaysFromNow = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);

  // FR-12 & BR-04: Only items with a valid expiryDate within 3 days trigger reminders
  const expiringSoon = items.filter(
    (item) => item.expiryDate && new Date(item.expiryDate) <= threeDaysFromNow
  );

  return NextResponse.json({ items, expiringSoon });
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
  const qty = Number(body.quantity);
  const expiry = body.expiryDate ? new Date(body.expiryDate) : null;
  if (typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 120 || !Number.isFinite(qty) || qty < 0 ||
    (body.expiryDate && (!expiry || Number.isNaN(expiry.getTime())))) {
    return NextResponse.json({ error: 'Enter a valid name, non-negative quantity, and expiry date.' }, { status: 400 });
  }

  const item = await prisma.inventoryItem.create({
    data: {
      name: body.name.trim(),
      quantity: qty,
      unit: typeof body.unit === 'string' && body.unit.trim() ? body.unit.trim().slice(0, 24) : 'pcs',
      category: typeof body.category === 'string' && body.category.trim() ? body.category.trim().slice(0, 40) : 'General',
      location: typeof body.location === 'string' && body.location.trim() ? body.location.trim().slice(0, 40) : 'Fridge',
      expiryDate: expiry,
      householdId: user.householdId,
    },
  });
  return NextResponse.json({ item });
}

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user || !user.householdId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Request body must be a JSON object.' }, { status: 400 });
  }
  if (typeof body.id !== 'string' || !body.id) {
    return NextResponse.json({ error: 'An inventory item id is required.' }, { status: 400 });
  }
  const existing = await prisma.inventoryItem.findFirst({
    where: { id: body.id, householdId: user.householdId },
  });
  if (!existing) {
    return NextResponse.json({ error: 'Inventory item not found' }, { status: 404 });
  }

  // Record usage (FR-13, BR-05, NFR-11: prevent negative quantity)
  if (typeof body.usedQuantity === 'number') {
    if (body.usedQuantity <= 0 || body.usedQuantity > existing.quantity) {
      return NextResponse.json(
        { error: 'Used quantity must be positive and cannot exceed current stock.' },
        { status: 400 }
      );
    }
    const updated = await prisma.inventoryItem.update({
      where: { id: existing.id },
      data: { quantity: existing.quantity - body.usedQuantity },
    });
    return NextResponse.json({ item: updated });
  }

  const newQty = body.quantity !== undefined ? Number(body.quantity) : existing.quantity;
  const expiry = body.expiryDate !== undefined ? (body.expiryDate ? new Date(body.expiryDate) : null) : existing.expiryDate;
  const name = body.name !== undefined ? body.name : existing.name;
  const unit = body.unit !== undefined ? body.unit : existing.unit;
  const category = body.category !== undefined ? body.category : existing.category;
  const location = body.location !== undefined ? body.location : existing.location;
  if (!Number.isFinite(newQty) || newQty < 0 || typeof name !== 'string' || !name.trim() || name.trim().length > 120 ||
    typeof unit !== 'string' || !unit.trim() || unit.trim().length > 24 || typeof category !== 'string' || !category.trim() || category.trim().length > 40 ||
    typeof location !== 'string' || !location.trim() || location.trim().length > 40 || (expiry !== null && Number.isNaN(expiry.getTime()))) {
    return NextResponse.json({ error: 'Quantity cannot be negative.' }, { status: 400 });
  }

  const updated = await prisma.inventoryItem.update({
    where: { id: existing.id },
    data: {
      quantity: newQty,
      name: name.trim(),
      unit: unit.trim(),
      category: category.trim(),
      location: location.trim(),
      expiryDate: expiry,
    },
  });
  return NextResponse.json({ item: updated });
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user || !user.householdId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 });

  const existing = await prisma.inventoryItem.findFirst({
    where: { id, householdId: user.householdId },
  });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  await prisma.inventoryItem.delete({ where: { id: existing.id } });
  return NextResponse.json({ ok: true });
}
