export interface RecipeIngredient {
  name: string;
  quantity: number;
  unit: string;
}

export interface SuggestedRecipe {
  title: string;
  description: string;
  ingredients: RecipeIngredient[];
  steps: string[];
  source: 'gemini' | 'mock';
  allergyWarning?: string;
  missingIngredients: {
    name: string;
    needed: number;
    available: number;
    missing: number;
    unit: string;
    uncertainUnit?: boolean;
  }[];
}

export function isRecipe(value: unknown): value is Omit<SuggestedRecipe, 'missingIngredients' | 'source'>;
export function normalizeAllergens(value: string): string[];
export function recipeHasAllergen(recipe: Pick<SuggestedRecipe, 'ingredients' | 'title' | 'description'>, allergens: string[]): boolean;
export function computeMissingIngredients(ingredients: RecipeIngredient[], inventory: { name: string; quantity: number; unit: string }[]): SuggestedRecipe['missingIngredients'];
export function applyPurchasedItem(
  transaction: import('@prisma/client').Prisma.TransactionClient,
  item: { id: string; name: string; quantity: number; unit: string; category: string; inventoryAddedAt: Date | null },
  householdId: string
): Promise<boolean>;
