import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { applyPurchasedItem } from '@/lib/recipe-logic.mjs';

export async function GET() {
  const user = await getCurrentUser();
  if (!user || !user.householdId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const lists = await prisma.shoppingList.findMany({
    where: { householdId: user.householdId },
    include: { items: { orderBy: { createdAt: 'asc' } } },
    orderBy: { createdAt: 'asc' },
  });
  return NextResponse.json({ lists });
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

  if (body.type === 'list') {
    if (typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 80) {
      return NextResponse.json({ error: 'List name is required' }, { status: 400 });
    }
    const list = await prisma.shoppingList.create({
      data: { name: body.name.trim(), householdId: user.householdId },
      include: { items: true },
    });
    return NextResponse.json({ list });
  }

  // Add item(s) to a list
  const { listId, items } = body;
  if (typeof listId !== 'string' || !listId) {
    return NextResponse.json({ error: 'A shopping list id is required.' }, { status: 400 });
  }
  const targetList = await prisma.shoppingList.findFirst({
    where: { id: listId, householdId: user.householdId },
  });
  if (!targetList) {
    return NextResponse.json({ error: 'Shopping list not found' }, { status: 404 });
  }

  const itemList: unknown[] = Array.isArray(items) ? items : [body];
  if (itemList.length === 0 || itemList.length > 100) {
    return NextResponse.json({ error: 'Add between 1 and 100 items at a time.' }, { status: 400 });
  }
  const normalizedItems = itemList.map((value) => {
    if (!value || typeof value !== 'object') return null;
    const item = value as Record<string, unknown>;
    const qty = Number(item.quantity);
    if (typeof item.name !== 'string' || !item.name.trim() || item.name.trim().length > 120 || !Number.isFinite(qty) || qty <= 0) return null;
    return {
      name: item.name.trim(),
      quantity: qty,
      unit: typeof item.unit === 'string' && item.unit.trim() ? item.unit.trim().slice(0, 24) : 'pcs',
      category: typeof item.category === 'string' && item.category.trim() ? item.category.trim().slice(0, 40) : 'General',
    };
  });
  if (normalizedItems.some((item) => item === null)) {
    return NextResponse.json({ error: 'Each item needs a name and a positive quantity.' }, { status: 400 });
  }
  const created = [];
  for (const item of normalizedItems) {
    if (!item) continue;
    const row = await prisma.shoppingItem.create({
      data: {
        ...item,
        listId: targetList.id,
      },
    });
    created.push(row);
  }

  return NextResponse.json({ created });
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
  const { itemId, isPurchased } = body;
  const editing = body.name !== undefined || body.quantity !== undefined || body.unit !== undefined || body.category !== undefined;
  if (typeof itemId !== 'string' || (!editing && typeof isPurchased !== 'boolean')) {
    return NextResponse.json({ error: 'A valid item id and update are required.' }, { status: 400 });
  }
  const item = await prisma.shoppingItem.findFirst({
    where: { id: itemId, list: { householdId: user.householdId } },
  });
  if (!item) {
    return NextResponse.json({ error: 'Item not found' }, { status: 404 });
  }
  if (editing) {
    const name = body.name !== undefined ? body.name : item.name;
    const quantity = body.quantity !== undefined ? Number(body.quantity) : item.quantity;
    const unit = body.unit !== undefined ? body.unit : item.unit;
    const category = body.category !== undefined ? body.category : item.category;
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 120 || !Number.isFinite(quantity) || quantity <= 0 ||
      typeof unit !== 'string' || !unit.trim() || unit.trim().length > 24 || typeof category !== 'string' || !category.trim() || category.trim().length > 40) {
      return NextResponse.json({ error: 'Enter a name, positive quantity, unit, and category.' }, { status: 400 });
    }
  }
  if (editing) {
    const updated = await prisma.shoppingItem.update({
      where: { id: item.id },
      data: {
        name: body.name !== undefined ? (body.name as string).trim() : item.name,
        quantity: body.quantity !== undefined ? Number(body.quantity) : item.quantity,
        unit: body.unit !== undefined ? (body.unit as string).trim() : item.unit,
        category: body.category !== undefined ? (body.category as string).trim() : item.category,
      },
    });
    return NextResponse.json({ item: updated });
  }

  const householdId = user.householdId;
  const result = await prisma.$transaction(async (transaction) => {
    const current = await transaction.shoppingItem.findUnique({ where: { id: item.id } });
    if (!current) return { item: null, inventoryUpdated: false };
    const inventoryUpdated = isPurchased ? await applyPurchasedItem(transaction, current, householdId) : false;
    const updated = await transaction.shoppingItem.update({
      where: { id: current.id },
      data: { isPurchased },
    });
    return { item: updated, inventoryUpdated };
  });
  if (!result.item) return NextResponse.json({ error: 'Item not found' }, { status: 404 });
  return NextResponse.json(result);
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user || !user.householdId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { searchParams } = new URL(req.url);
  const itemId = searchParams.get('itemId');
  if (!itemId) {
    return NextResponse.json({ error: 'itemId is required' }, { status: 400 });
  }
  const item = await prisma.shoppingItem.findFirst({
    where: { id: itemId, list: { householdId: user.householdId } },
  });
  if (!item) {
    return NextResponse.json({ error: 'Item not found' }, { status: 404 });
  }
  await prisma.shoppingItem.delete({ where: { id: item.id } });
  return NextResponse.json({ ok: true });
}
