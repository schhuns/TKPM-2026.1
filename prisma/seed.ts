import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const existing = await prisma.user.findUnique({ where: { email: 'demo@family.com' } });
  if (existing) {
    console.log('Seed data already exists.');
    return;
  }

  const household = await prisma.household.create({
    data: {
      name: 'Nguyen Family',
      inviteCode: 'FAM-2026',
    },
  });

  const passwordHash = await bcrypt.hash('demo123', 10);

  await prisma.user.create({
    data: {
      email: 'demo@family.com',
      name: 'Minh Nguyen',
      passwordHash,
      allergies: 'peanuts',
      diet: 'Balanced',
      role: 'OWNER',
      householdId: household.id,
    },
  });

  const now = new Date();
  const inTwoDays = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);
  const inThreeDays = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
  const inTenDays = new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000);

  await prisma.inventoryItem.createMany({
    data: [
      { name: 'Eggs', quantity: 2, unit: 'pcs', category: 'Dairy & Eggs', location: 'Fridge', expiryDate: inTwoDays, householdId: household.id },
      { name: 'Tomatoes', quantity: 3, unit: 'pcs', category: 'Vegetables', location: 'Fridge', expiryDate: inThreeDays, householdId: household.id },
      { name: 'Rice', quantity: 1000, unit: 'g', category: 'Grains', location: 'Pantry', expiryDate: inTenDays, householdId: household.id },
      { name: 'Milk', quantity: 500, unit: 'ml', category: 'Dairy & Eggs', location: 'Fridge', expiryDate: inTwoDays, householdId: household.id },
      { name: 'Garlic', quantity: 4, unit: 'cloves', category: 'Vegetables', location: 'Pantry', expiryDate: null, householdId: household.id },
    ],
  });

  const list = await prisma.shoppingList.create({
    data: {
      name: 'Weekly Groceries',
      householdId: household.id,
    },
  });

  await prisma.shoppingItem.createMany({
    data: [
      { name: 'Chicken Breast', quantity: 500, unit: 'g', category: 'Meat', isPurchased: false, listId: list.id },
      { name: 'Green Onions', quantity: 1, unit: 'bunch', category: 'Vegetables', isPurchased: true, listId: list.id },
      { name: 'Cooking Oil', quantity: 1, unit: 'bottle', category: 'Pantry', isPurchased: false, listId: list.id },
    ],
  });

  await prisma.recipe.createMany({
    data: [
      {
        title: 'Tomato Egg Stir-Fry with Rice',
        description: 'Quick, comforting home-style dish using fresh tomatoes and eggs.',
        ingredientsJson: JSON.stringify([
          { name: 'Eggs', quantity: 3, unit: 'pcs' },
          { name: 'Tomatoes', quantity: 2, unit: 'pcs' },
          { name: 'Rice', quantity: 200, unit: 'g' },
          { name: 'Garlic', quantity: 2, unit: 'cloves' },
        ]),
        stepsJson: JSON.stringify([
          'Cook rice according to package instructions.',
          'Beat the eggs with a pinch of salt.',
          'Stir-fry garlic and chopped tomatoes until soft.',
          'Pour in eggs and scramble gently until cooked. Serve over rice.',
        ]),
        tags: 'quick,budget',
      },
      {
        title: 'Garlic Chicken & Rice Bowl',
        description: 'Savory pan-seared chicken with garlic and steamed rice.',
        ingredientsJson: JSON.stringify([
          { name: 'Chicken Breast', quantity: 300, unit: 'g' },
          { name: 'Rice', quantity: 250, unit: 'g' },
          { name: 'Garlic', quantity: 3, unit: 'cloves' },
        ]),
        stepsJson: JSON.stringify([
          'Dice chicken breast and season with salt and pepper.',
          'Sauté minced garlic in oil until fragrant.',
          'Cook chicken until golden brown and serve with steamed rice.',
        ]),
        tags: 'high-protein',
      },
    ],
  });

  await prisma.mealPlan.create({
    data: {
      date: now,
      mealType: 'Dinner',
      recipeTitle: 'Tomato Egg Stir-Fry with Rice',
      householdId: household.id,
    },
  });

  console.log('Seed completed! Demo user: demo@family.com / demo123');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
