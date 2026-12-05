# Smart Grocery & Meal Planner: Implementation Status

**Review snapshot:** 2026-12-06
**Purpose:** Give teammates cloning the repository a practical map of what is implemented, what is partial, and what still needs work. This records the current code and project documents; it does not claim that unimplemented work is complete.

## Summary

The repository contains a runnable local MVP for household accounts, shared shopping lists, pantry tracking, recipe suggestions with an optional Gemini integration and mock fallback, and basic meal planning. The project has setup and user documentation, a design document, a test plan, an AI feature report, and a combined D1-D6 English report.

The main gaps against the course topic are administrator functions, reports, storage advice, some recipe and meal-planning workflows, deeper route-level tests, and fuller AI quality evidence. Some of these are explicitly out of the current MVP in the README and design document. Confirm the accepted MVP scope with the instructor before treating the deferred topic features as optional.

## What is implemented

### Accounts and households

- Register, sign in, and sign out.
- Passwords are stored as bcrypt hashes. The session is an HTTP-only, SameSite cookie signed with HMAC; production requires `SESSION_SECRET`, while local development has a fallback secret.
- A new account can create a household or join one using an invite code. The owner sees the invite code; members do not.
- Shopping, pantry, and meal-plan API queries are scoped to the signed-in user's household.
- Current roles are `OWNER` and `MEMBER`. There is no administrator role or administrator console.

### Shopping lists

- Create and select multiple household lists.
- Add, edit, purchase, and delete list items.
- Items carry a name, quantity, unit, and category.
- Marking an item purchased adds its quantity to pantry stock and records a marker to prevent adding it again when the status is toggled.
- Members of the same household share the household lists.

### Pantry and expiry

- Add, edit, and delete inventory items with quantity, unit, category, storage location, and optional expiry date.
- Search and filter pantry stock; record usage by reducing quantity.
- The overview shows in-app expiry reminders when inventory data is loaded. There are no scheduled, email, or push notifications.
- **Known bug to fix:** the `expiringSoon` filter selects any expiry date at or before three days from now, including dates already in the past. Expired items can therefore appear as “Expiring within 3 days.” Add a lower date bound and test yesterday, today, exactly three days away, and later dates.

### Recipes and AI

- Request suggestions from the AI Recipes screen. If `GEMINI_API_KEY` is configured, the server calls Gemini; otherwise, or after an unusable provider result, it returns built-in demo recipes labeled `mock`.
- Recipe candidates are checked for required fields and positive quantities. Allergy filtering checks text in the recipe title, description, and ingredient names against declared allergy terms and aliases.
- The system compares ingredient names and units against pantry stock, lists missing or uncertain quantities, and asks the user to confirm before adding missing items to a selected shopping list.
- A UI control demonstrates a retryable simulated timeout. It is not a live provider timeout test.
- The current allergy check cannot guarantee detection of hidden ingredients, every synonym, or cross-contamination. Users must verify labels and food safety themselves.
- **Message mismatch to fix:** the simulated timeout response says users can “browse saved recipes,” but the app does not provide a saved-recipe browsing workflow. Change that message or implement the referenced workflow.
- Live Gemini response quality, real provider failure behavior, latency, and cost have not been measured in this review. The AI report correctly records these limits.

### Meal planning

- View, add, and remove meal entries by date, meal type, and recipe title.
- The API does not currently support editing an existing entry. It does not generate a shopping list from a meal plan, link entries to recipe records, or provide recipe favorites/popularity.

### Data, setup, and documentation

- Next.js App Router, Prisma, and SQLite are used for the local prototype.
- The schema includes households, users, lists, list items, inventory, recipes, and meal-plan entries.
- Setup uses `.env.example`, `npm ci`, `npx prisma db push`, and optional seed data. No checked-in Prisma migration history is provided; the README uses `db push` for local setup.
- The seed includes a demo account for a local database only. Do not use it on a shared or deployed database.
- D1 materials include requirements analysis, use cases, backlog, and competitor survey content. D2 documents architecture, data model, package/domain views, sequences, API outline, patterns, and a text interface sketch. D4 has test cases and previously recorded browser/API acceptance results. D5 setup and user instructions are present. D6 has an AI report and demo outline in the combined report.

## What is partial or missing against the professor's topic

The course topic sheet lists the following workflows. The table reflects the current app, not a claim that every item is mandatory in the selected MVP.

| Topic area | Current status | Remaining work |
| --- | --- | --- |
| Household shopping lists | Partial | Household sharing and purchase synchronization through persisted API updates work. There is no task assignment, real-time push synchronization, or list rename/delete workflow. |
| Pantry tracking | Mostly implemented | Add the overdue-date filter fix. Storage tips are not implemented. Reminders appear in the app when data loads; there is no background notification scheduler. |
| Recipe suggestions | Implemented with limits | Add a documented qualitative evaluation set and, if required, test the live Gemini path. Allergy matching is text-based and not a safety guarantee. |
| Search recipes by available ingredients | Missing | There is pantry comparison for suggested recipes, but no dedicated recipe search/filter workflow. |
| Meal planning | Partial | Basic add/view/remove works. Editing entries, generating a shopping list from a meal plan, and favorite/popular recipes are missing. |
| Reports and waste statistics | Missing | No purchase trend, consumption trend, or recorded-expired-food report is available. |
| Administrator functions | Missing | No admin account-management, category/unit maintenance, recipe moderation, or admin-only authorization screens/routes. The `role` field alone does not implement admin permissions. |
| OCR / consumption prediction | Missing bonus | Optional topic extensions; do these only after required MVP scope is agreed and complete. |

### Design and delivery gaps

- **D1 finalization:** the D1 source document labels itself a draft for group review and contains group/teacher fields. Complete the actual cover details and confirm the requirements/backlog against the final team scope before submitting.
- **D2 interface artifacts:** the design document includes a textual screen sketch, but a set of screen wireframes/mockups and a user-flow diagram would better satisfy the professor's explicit interface-design deliverable.
- **D2 data model:** recipes are stored as JSON text in a `Recipe` table, while meal plans store a free-text `recipeTitle`; the current app flow does not use a relational recipe reference. The design document already calls this a prototype shortcut. Normalize/reference these records if recipe reuse and meal-plan shopping generation are added.
- **D4 test depth:** the current automated suite contains eight tests: four recipe-rule tests and four purchase-to-pantry tests. The two database integration tests exercise Prisma/service behavior, not the HTTP route's session authorization end-to-end. Add route-level tests for signed-out requests, cross-household access, invalid inputs, and the expiry boundary. The browser/API acceptance cases in `docs/test-plan.md` are recorded from the earlier run and were not repeated as part of this status review.
- **AI evaluation:** the AI report distinguishes deterministic rule tests from live model evaluation. To meet the assignment evaluation requirement more strongly, record a fixed set of pantry/profile examples and assess feasibility, preference compliance, allergy filtering, missing-ingredient accuracy, and failure handling. Do not present mock-path tests as a live Gemini quality score.
- **D6 contribution evidence:** the professor asks for each member's self-assessment and comparison with Git/task-board records. Fill this using real contribution records; do not invent authorship or task history.
- **Git workflow:** the application source was added to this repository in a single large implementation commit. Use feature branches and clear commit messages for future work, and track assignments in the team's chosen project board so new contributions are reviewable.
- **Deployment:** no hosted demo is set up. The course lists deployment as a bonus rather than a core requirement.

## Verification snapshot

Rechecked on 2026-12-06:

- `npm test`: **8 passed, 0 failed**.
- `npm run lint`: **passed**.
- `npx tsc --noEmit --pretty false`: **passed**.
- `npm run build`: **passed**.

These checks establish that the current source builds and its existing tests pass. They are not a full security review, full browser regression run, or live Gemini evaluation. See `docs/test-plan.md` for the previously recorded manual acceptance cases and their original date and setup.

## Suggested order for team follow-up

1. Fix the expired-item reminder boundary and replace the misleading “browse saved recipes” timeout message.
2. Confirm the required MVP list against the professor's topic sheet and the team's D1 scope. Prioritize required gaps before optional OCR/prediction or hosting.
3. Add route-level authorization and expiry-boundary tests, including cross-household access checks.
4. Complete D2 wireframes/user flow and strengthen D6 AI evaluation with a small, documented example set.
5. If included in the agreed MVP, implement admin authorization, reports, task assignment, meal-plan-to-shopping-list generation, favorites, and ingredient-based recipe search as separate, reviewable tasks.
6. Record real task ownership and individual contributions in Git and the project board for the final report.

## Start here

Use the root README for clone/setup commands. Read `docs/design.md` for the architecture and API map, `docs/test-plan.md` for existing checks and acceptance evidence, and `docs/ai-feature-report.md` for AI behavior and its documented limits. Open an issue or task for each follow-up item and implement it on a feature branch.
