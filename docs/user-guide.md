# Smart Grocery & Meal Planner User Guide

## Start the app

1. Install Node.js 20 or later, open a terminal in the project folder, and run `npm ci`.
2. Copy `.env.example` to `.env`. Keep the local `DATABASE_URL`; replace `SESSION_SECRET` with a private random value of at least 32 characters. A value can be generated with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. A Gemini key is optional; without it, the app uses demo recipes labeled `mock`.
3. Create or update the local SQLite database with `npx prisma db push`. With the example URL `file:./dev.db`, the file is `prisma/dev.db`.
4. Optionally load sample data with `npx prisma db seed`. The local demo login is `demo@family.com` / `demo123`; this sample account has a peanut allergy and should only be used with a local demo database, not a shared or production system. The seed script skips duplicate data if the demo account already exists.
5. Start the app with `npm run dev` and open `http://localhost:3000`. If the local development watcher cannot start, run `npm run build` and then `npm run start` for a production preview.

For live Gemini suggestions, set `GEMINI_API_KEY` in the server-side `.env` file. The service receives the inventory names and quantities, allergy list, and dietary preference used to form recipe suggestions. Keep the key private and verify all recipe ingredients and food labels yourself.

## Create or join a household

Choose **Register**, enter your name, email, and a password with at least eight characters. Enter a household name to start a household, or enter an invite code to join one. Add allergy and dietary information to personalize recipe suggestions. Only the household owner sees the invite code in the app header; members see the household name without the code.

## Manage shopping lists

Open **Shopping List** to choose a current list or create another one. Add each item with a quantity, unit, and category. Use the edit control to change those details, the circle to mark an item purchased, and the trash control to remove an item. Marking an item purchased adds that quantity to pantry stock once; the new pantry entry starts in **Pantry** storage unless it matches an existing item.

## Manage pantry stock

Open **Inventory** to add food with its quantity, unit, category, storage location, and optional expiry date. Search by name or filter by category, location, or expiry. Use **Use 1** to subtract one unit, edit details from the pencil control, or remove an entry. Items due within three days appear in the overview reminders.

## Get recipe suggestions

Open **AI Recipes** and choose **Suggest Recipes**. Suggestions use household stock and profile preferences. Review the recipe, its ingredients, and missing amounts. The app filters text matches for declared allergies, but ingredient labeling and cross-contamination still need a human check. Choose **Add Missing to Shopping List** and confirm the quantities before they are added to the currently selected shopping list. The source badge shows `gemini` or `mock`. **Test AI Timeout** demonstrates the retry message.

## Plan meals and update preferences

Open **Meal Planner** to add a meal name, date, and meal type; use the trash control to remove it. Open **Profile** to change your name, allergy list, or diet preference. Those settings affect later recipe requests.

## Current limits

Expiry reminders appear when inventory is loaded; they are not push notifications. Recipes are informational and should be checked before cooking. Invite codes are prototype codes. Reporting, OCR, consumption prediction, recipe favorites, and administrator screens are not in the current MVP implementation.
