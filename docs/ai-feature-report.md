# D6 AI Feature Report

## Feature and user value

Smart Grocery & Meal Planner suggests recipes from household pantry stock and the signed-in user's declared allergies and dietary preference. It compares recipe quantities with pantry quantities, marks missing or unit-uncertain ingredients, and lets the user confirm which missing items to add to the currently selected shopping list. This links recipe discovery to meal preparation and shopping.

## Inputs, outputs, and data handling

The server reads pantry item names, quantities, and units together with the signed-in user's allergy and diet preferences. When `GEMINI_API_KEY` is configured, the server sends those fields in a structured prompt to the configured Gemini endpoint. It does not send the user's password or account credentials. The key remains in server configuration and is not exposed to browser code.

The API returns recipe title, description, ingredients, quantities, units, preparation steps, source label (`gemini` or `mock`), and calculated missing ingredients. Generated candidates are validated before display. If no key is configured, the provider fails, or the provider output cannot be parsed and validated, the route uses built-in demo recipes labeled `mock`.

The app does not train or fine-tune a model. User-entered pantry/profile data and a small built-in recipe set support the feature. Generated recipes are not persisted as a reusable recipe library. Exact ingredient-name and unit matching is conservative; incompatible units are marked uncertain for human review.

## Processing and human review

1. The user requests suggestions from the AI Recipes page.
2. The server loads the household pantry and the current user's allergy/diet preferences.
3. The server requests candidate recipes from Gemini when configured, or selects the demo set when no usable provider response is available.
4. The server checks required fields and positive ingredient quantities, filters text matches for declared allergies and aliases, and calculates missing amounts against the pantry.
5. The user reviews the recipe and missing quantities. The app requires confirmation before adding missing items to a shopping list.

Allergy detection searches recipe title, description, and ingredient-name text. It cannot guarantee detection of hidden ingredients, every synonym, or cross-contamination. Suggestions are informational, not medical or nutrition advice. Users must verify food labels and preparation conditions.

## Evaluation evidence, 2026-12-05

The automated suite passed **8 tests total**. Four tests exercise AI-related structure/rule handling: malformed recipe rejection, allergen aliases, missing-quantity and unit-uncertainty calculations, and candidate validation/filtering. The other four tests cover purchase-to-pantry behavior. These are deterministic rule tests, not a quality score for Gemini-generated recipes.

The local browser run used no Gemini key and verified the mock path. With `eggs` saved as the test user's allergy, the mock candidate “Tomato Egg Stir-Fry” was filtered while “Creamy Garlic Tomato Pasta” remained. The user could review missing ingredients and confirm adding them to the shopping list. The **Test AI Timeout** control showed a retryable timeout message; this is a deliberate simulated error response, not a measured timeout from a live Gemini request.

| Evaluation case | Expected behavior | Evidence and status |
| --- | --- | --- |
| A recipe has missing, malformed, or non-positive quantity data. | Reject invalid recipe data before display. | Automated structure/rule test passed. |
| Declared allergy `eggs`; candidate contains eggs. | Filter the unsafe text-matching candidate. | Automated allergen rule passed; browser mock case excluded Tomato Egg Stir-Fry. |
| Recipe needs more stock than the pantry contains. | Show the positive missing quantity for matching units. | Automated arithmetic test passed; missing items were shown in browser. |
| Pantry and recipe use incompatible units. | Mark the comparison uncertain for human review. | Automated rule test passed. |
| No Gemini key is configured. | Use and label the built-in mock recipe path. | Browser acceptance passed. |
| User requests the timeout demonstration. | Show a retryable message and leave other app features usable. | Browser acceptance passed; this path intentionally returns a simulated 503. |
| Live Gemini returns a valid or poor-quality answer. | Validate output, measure quality, and retain source label. | Not evaluated: no provider key or live sample set was used. |
| Live provider fails or returns invalid JSON. | Fall back to mock content. | Fallback is implemented in the route, but a live provider failure/invalid-response run was not performed. |

No sample-size-based provider quality score, response latency, or usage cost was measured. Do not describe the deterministic rule tests as evaluation of the live model.

## Privacy, reliability, and cost considerations

The provider call is server-side and has a bounded timeout. The information sent is limited to pantry names/quantities/units and the allergy/diet fields used for the recipe request; credentials are not included. A deployment should explain this data flow, keep the API key private, and review the selected provider's data terms. Provider latency and cost depend on the configured account and were not measured for this course run.

When the provider is unavailable, the product retains a usable mock suggestion path. The simulated timeout demonstrates user-facing error handling, but the live provider fallback branch still needs an integration test if live AI is part of the final evaluation.

## Lessons and remaining evaluation

- Validate and filter AI output in server-side code; a prompt alone is not a safety control.
- Keep the user in control of consequential list changes by showing missing items and requesting confirmation.
- Unit normalization and pantry freshness limit the accuracy of missing-ingredient calculations.
- Label mock output clearly and distinguish a simulated error from a real provider failure.
- If live AI evaluation is required, run a fixed, documented prompt set with the provider/model and date, record outputs, score feasibility, preference compliance, allergy filtering, missing-ingredient accuracy, latency, and available usage/cost data.

## Sources in the project

- `src/app/api/ai-recipes/route.ts` — provider request, fallback, validation, and API response.
- `src/lib/recipe-logic.mjs` — recipe shape, allergen aliases, and missing-ingredient rules.
- `tests/recipe-logic.test.mjs` and `docs/test-plan.md` — automated and browser evidence.
- `docs/design.md` — architecture, data flow, API outline, and known design limits.
