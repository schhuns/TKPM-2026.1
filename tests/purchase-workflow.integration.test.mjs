import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { after, before } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { applyPurchasedItem } from '../src/lib/recipe-logic.mjs';

const prisma = new PrismaClient();
let householdId;
let listId;

before(async () => {
  const household = await prisma.household.create({ data: { name: 'Test Household', inviteCode: `T-${randomUUID()}` } });
  householdId = household.id;
  const list = await prisma.shoppingList.create({ data: { name: 'Test List', householdId } });
  listId = list.id;
});

after(async () => {
  await prisma.$disconnect();
});

test('purchase workflow creates pantry stock and is idempotent when purchase status is toggled', async () => {
  const shoppingItem = await prisma.shoppingItem.create({
    data: { name: 'Rice', quantity: 2, unit: 'kg', category: 'Dry goods', listId },
  });

  await prisma.$transaction(async (transaction) => {
    const current = await transaction.shoppingItem.findUniqueOrThrow({ where: { id: shoppingItem.id } });
    assert.equal(await applyPurchasedItem(transaction, current, householdId), true);
    await transaction.shoppingItem.update({ where: { id: current.id }, data: { isPurchased: true } });
  });

  const pantryAfterFirstMark = await prisma.inventoryItem.findMany({ where: { householdId } });
  assert.equal(pantryAfterFirstMark.length, 1);
  assert.equal(pantryAfterFirstMark[0].quantity, 2);

  await prisma.$transaction(async (transaction) => {
    const current = await transaction.shoppingItem.findUniqueOrThrow({ where: { id: shoppingItem.id } });
    await transaction.shoppingItem.update({ where: { id: current.id }, data: { isPurchased: false } });
    assert.equal(await applyPurchasedItem(transaction, current, householdId), false);
  });
  const pantryAfterToggle = await prisma.inventoryItem.findMany({ where: { householdId } });
  assert.equal(pantryAfterToggle[0].quantity, 2);
});

test('purchase workflow merges a matching item into existing pantry quantity', async () => {
  const pantry = await prisma.inventoryItem.create({
    data: { name: 'Milk', quantity: 1, unit: 'L', category: 'Dairy', location: 'Fridge', householdId },
  });
  const shoppingItem = await prisma.shoppingItem.create({
    data: { name: 'milk', quantity: 2, unit: 'l', category: 'Dairy', listId },
  });

  await prisma.$transaction(async (transaction) => {
    const current = await transaction.shoppingItem.findUniqueOrThrow({ where: { id: shoppingItem.id } });
    await applyPurchasedItem(transaction, current, householdId);
    await transaction.shoppingItem.update({ where: { id: current.id }, data: { isPurchased: true } });
  });

  const updated = await prisma.inventoryItem.findUniqueOrThrow({ where: { id: pantry.id } });
  assert.equal(updated.quantity, 3);
});
