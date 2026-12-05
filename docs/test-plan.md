# D4 Test Plan and Execution Results

**Execution date:** 2026-12-05  
**Application:** Smart Grocery & Meal Planner  
**Status:** Core D4 automated and acceptance checks passed. Live Gemini behavior was not evaluated because no provider key was configured.

## 1. Scope and test setup

This run covers recipe validation and allergy rules, purchase-to-pantry logic, database merging, household access through the UI, shopping lists, inventory expiry filters, AI fallback/timeout behavior, and meal planning.

- Automated database tests use the real Prisma client with a temporary isolated SQLite database. The `npm test` script removes its test database afterward.
- Browser and direct API acceptance checks ran against a local production preview at `http://127.0.0.1:3000` using an isolated test-only SQLite database, separate from the project's normal local database.
- `GEMINI_API_KEY` was intentionally absent in the browser run, so suggestions used the labeled mock fallback. No live Gemini request was made.
- Browser test accounts and household data used test-only values.

## 2. Automated test cases

`npm test` result: **8 passed, 0 failed**.

| ID | Type | Scenario and expected result | Result |
| --- | --- | --- | --- |
| AI-UT-01 | Unit, valid/invalid | Accept a complete recipe; reject missing, malformed, or zero-quantity recipe fields. | Pass |
| AI-UT-02 | Unit, boundary/rule | Expand common allergen aliases and detect an allergen in a candidate recipe. | Pass |
| AI-UT-03 | Unit, boundary | Calculate missing stock for matching units and flag incompatible units for review. | Pass |
| AI-UT-04 | Rule integration | Validate, filter, and annotate candidates using recipe logic shared with the API route. | Pass |
| SHOP-IT-01 | Database integration | Mark a purchase and create matching pantry stock; repeated status toggles do not add it twice. | Pass |
| SHOP-IT-02 | Database integration | Merge purchased quantity into existing stock with matching name and unit, ignoring case. | Pass |
| SHOP-UT-01 | Unit | Merge a purchased item into matching pantry stock and set the one-time marker. | Pass |
| SHOP-UT-02 | Unit | Create a pantry item when no matching item exists. | Pass |

The two SHOP integration cases exercise database behavior through Prisma and service logic. They do **not** exercise the HTTP route's session authorization or request parsing end-to-end.

## 3. Build and static checks

| Check | Command | Result |
| --- | --- | --- |
| Lint | `npm run lint` | Pass, exit code 0 |
| Type checking | `npx tsc --noEmit --pretty false` | Pass, exit code 0 |
| Production build | `npm run build` | Pass, exit code 0; application routes compiled |
| Automated suite | `npm test` | Pass, 8 passed, 0 failed |

The local development watcher could not start in this machine's environment (filesystem watcher errors). The production build and local production preview were used for browser acceptance checks instead.

## 4. Browser acceptance cases

| ID | Scenario | Result and observed evidence |
| --- | --- | --- |
| AUTH-01 | Register household owner, log out, and sign in again. | **Pass.** A browser test owner registered, logged out, then signed in with the same account; the household and owner role loaded. |
| AUTH-02 | Register with a valid invite code; reject an invalid invite. | **Pass.** The valid-code path joined the matching household and hid its invite code from the member. Invalid code was rejected with HTTP 404 and the UI message “Invalid household invite code.” |
| SHOP-01 | Create two lists and add separate items. | **Pass.** “Bread” appeared on “D4 Second List”; “Tomatoes”, “Eggs”, “Rice”, and “Garlic” appeared on “Weekly Groceries”. Switching the selector showed the corresponding list contents. |
| SHOP-02 | Purchase an item and revisit pantry; toggle again. | **Pass.** “Tomatoes” quantity 2 appeared in pantry. Repeated toggling left the quantity at 2, not 4. |
| INV-01 | Add stock expiring within three days and stock without an expiry date; use filters. | **Pass.** “D4 Test Milk” with expiry 2026-12-08 appeared under “Expiring within 3 days”; “Tomatoes” appeared under “No expiry date”. |
| INV-02 | Submit negative quantity or malformed date directly to the API. | **Pass.** Negative quantity create, malformed-date create, and negative-quantity update each returned HTTP 400. A valid baseline item stayed at quantity 4; rejected creates were not stored. |
| AI-01 | Request suggestions with a configured Gemini key and with no key. | **Partial.** No-key path passed: two recipe suggestions were labeled “mock”, allergy preference was present, and missing items could be added to the shopping list after confirmation. Live Gemini path not run. |
| AI-02 | Test allergy filtering and timeout handling. | **Pass for mock path.** With “eggs” saved as an allergy, the mock “Tomato Egg Stir-Fry” candidate was excluded while “Creamy Garlic Tomato Pasta” remained. The timeout demonstration showed a retryable error and other app features remained usable. Rule filtering is also covered by AI-UT-02 and AI-UT-04. |
| PLAN-01 | Add and remove a meal entry. | **Pass.** A dinner entry for 2026-12-05 appeared after save and disappeared after removal. |

## 5. Defects, fixes, and remaining work

No application defect was reproduced in the cases marked Pass. No code fix was required during this test run. A development-watcher limitation was observed in the local environment; production build and preview succeeded.

Remaining optional provider check:

1. If live-provider behavior is part of the submission demo, configure a test Gemini key and run AI-01 in a safe test environment; confirm source labeling and response validation. No provider key was configured for this run, so only the mock fallback was verified.
2. If any code changes are made, re-run the automated suite and static checks; record the date, result, defect, and fix.

The core D4 test suite and the documented mock-path acceptance cases are complete. Live Gemini provider behavior was not evaluated. The browser checks used local test accounts and an isolated test database; they are not a deployment or security certification.
