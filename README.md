# Smart Grocery & Meal Planner

A course project prototype for household grocery lists, pantry tracking, expiry reminders, recipe suggestions, and meal planning. The current app uses Next.js App Router, Prisma, and SQLite.

## Run locally

Requirements: Node.js 20 or later and npm.

1. Open a terminal in the project folder and install the locked dependencies:

   ```sh
   npm ci
   ```

2. Create a private environment file from the checked-in example:

   ```sh
   cp .env.example .env
   ```

   Keep the provided `DATABASE_URL` for the local SQLite database. Replace `SESSION_SECRET` with a private random value of at least 32 characters. Generate one with Node.js:

   ```sh
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

   `GEMINI_API_KEY` is optional. Leave it empty to use the clearly labeled demo recipes. When configured, recipe prompts send the inventory names/quantities, allergy list, and dietary preference needed for suggestions to the Gemini service; never put the key in client-side code.

3. Create or update the local SQLite schema:

   ```sh
   npx prisma db push
   ```

   The example URL `file:./dev.db` stores the database at `prisma/dev.db`. The prototype does not include committed Prisma migration files.

4. Optionally load the sample household and records:

   ```sh
   npx prisma db seed
   ```

   Local demo login: `demo@family.com` / `demo123`. The seed includes pantry stock, a shopping list, recipes, and a meal plan. Use this account only with a local demo database, never a shared or production database. Running the seed again leaves the existing demo data in place.

5. Start the app and open http://localhost:3000:

   ```sh
   npm run dev
   ```

If the development server cannot start because of a filesystem watcher limit, use the production preview instead:

```sh
npm run build
npm run start
```

Run the project's checks with `npm test`, `npm run lint`, `npx tsc --noEmit`, and `npm run build`.

If no Gemini key is configured or the provider is unavailable, recipe suggestions use built-in demo recipes. You can also register a new household from the sign-in screen.

## Main features

- Register, sign in, and create or join a household with an invite code.
- Show household invite codes only to owners; use cryptographically random invite codes.
- Create multiple grocery lists, edit item details, share them with household members, and mark items purchased.
- Add purchased grocery quantities to pantry stock once.
- Track pantry quantities, categories, locations, and expiry dates; search and filter items, edit entries, and record usage.
- Update profile, allergies, and dietary preferences used by recipe suggestions.
- Request recipe ideas and compare ingredients with pantry stock.
- Review missing recipe ingredients before adding them to the selected grocery list.
- Save and remove meal plan entries.

## Course deliverables

- Current implementation status and team follow-up checklist: [docs/implementation-status.md](docs/implementation-status.md).
- D2 architecture, data model, API outline, and sequence diagrams: [docs/design.md](docs/design.md).
- D3 prototype: run the app with the steps above and demonstrate household, shopping, pantry, AI, and meal-planning flows.
- D4 test cases and observed automated/API/browser results: [docs/test-plan.md](docs/test-plan.md). The live Gemini provider path has not been evaluated.
- D5 run/setup and user instructions: this README and [docs/user-guide.md](docs/user-guide.md). The optional hosted deployment bonus has not been set up; the current demo runs locally.
- D6 AI Feature Report and demo evidence: [docs/ai-feature-report.md](docs/ai-feature-report.md). Live Gemini measurements and each member's self-assessment must be added from actual provider/team records if available.

## Known prototype limits

- Allergy checks inspect recipe text and ingredient names; always verify food labels and cross-contamination information.
- Expiry alerts are calculated when inventory is loaded; they are not sent as push notifications.
- Household invite codes are prototype codes and should not be treated as high-security invitations.
- Reporting, OCR, consumption prediction, recipe favorites, and administrator screens are not implemented in this MVP.
- Recipe suggestions are informational and should be checked before cooking.
