# D2 System Design

## Scope

This document describes the current Smart Grocery & Meal Planner prototype. The design follows the D1 MVP: household accounts, shared shopping lists, pantry tracking and expiry reminders, recipe suggestions with an AI-assisted ingredient check, and meal planning. OCR, consumption prediction, administrator screens, and reporting are outside the implemented MVP at this stage.

## Architecture

The app uses a client-server, layered shape: a responsive Next.js browser interface calls server route handlers; handlers enforce session and household ownership, apply business rules, and use Prisma to store data in SQLite. The recipe route calls Gemini from the server when configured and validates the response before returning it. A built-in recipe set is the fallback.

```mermaid
flowchart LR
  Browser[Responsive Next.js UI]
  Routes[Next.js API route handlers]
  Auth[Session and household checks]
  Logic[Recipe validation and pantry calculations]
  Prisma[Prisma data access]
  DB[(SQLite)]
  Gemini[Gemini API, optional]
  Browser -->|JSON requests| Routes
  Routes --> Auth
  Routes --> Logic
  Routes --> Prisma
  Prisma --> DB
  Routes -->|server-side request| Gemini
  Gemini -->|candidate recipe JSON| Routes
```

API keys stay on the server. The AI response is parsed and checked for a usable recipe shape, allergy text is checked before display, and missing quantities are computed from pantry data. If the provider fails or returns unusable content, the app uses its built-in demo recipes. The deliberate `simulateError` option supports the timeout/fallback demonstration.

## Data model

```mermaid
erDiagram
  HOUSEHOLD ||--o{ USER : contains
  HOUSEHOLD ||--o{ SHOPPING_LIST : owns
  SHOPPING_LIST ||--o{ SHOPPING_ITEM : contains
  HOUSEHOLD ||--o{ INVENTORY_ITEM : stores
  HOUSEHOLD ||--o{ MEAL_PLAN : plans
  HOUSEHOLD {
    string id PK
    string name
    string inviteCode UK
  }
  USER {
    string id PK
    string email UK
    string passwordHash
    string allergies
    string diet
    string role
    string householdId FK
  }
  SHOPPING_LIST {
    string id PK
    string name
    string householdId FK
  }
  SHOPPING_ITEM {
    string id PK
    string name
    float quantity
    string unit
    string category
    boolean isPurchased
    datetime inventoryAddedAt
    string listId FK
  }
  INVENTORY_ITEM {
    string id PK
    string name
    float quantity
    string unit
    string category
    string location
    datetime expiryDate
    string householdId FK
  }
  MEAL_PLAN {
    string id PK
    datetime date
    string mealType
    string recipeTitle
    string householdId FK
  }
```

Household-owned data is scoped through its household foreign key. User email and household invite code have unique constraints. Shopping lists and their items are separate rows. The `Recipe` table stores ingredient and step arrays as JSON text, and meal plans store a recipe title instead of a foreign key. This is a deliberate prototype shortcut for generated/display-only recipe content; it does not support ingredient-level recipe search or referential integrity. A production revision should normalize recipes into `Recipe`, `RecipeIngredient`, and `RecipeStep` tables and reference recipes from meal plans.

## Package view

```mermaid
flowchart TB
  subgraph app["src/app"]
    UI[page.tsx and globals.css]
    API[api/auth, shopping, inventory, ai-recipes, meal-plans]
  end
  subgraph lib["src/lib"]
    Session[auth.ts]
    DBClient[prisma.ts]
    PureRules[recipe-logic.mjs]
  end
  Schema[prisma/schema.prisma]
  UI --> API
  API --> Session
  API --> PureRules
  API --> DBClient
  DBClient --> Schema
```

## Domain class view

This class view mirrors the Prisma entities and their current relationships; it is not a separate runtime class hierarchy.

```mermaid
classDiagram
  class Household {
    +String id
    +String name
    +String inviteCode
  }
  class User {
    +String id
    +String email
    +String name
    +String allergies
    +String diet
    +String role
    +String householdId
  }
  class ShoppingList {
    +String id
    +String name
    +String householdId
  }
  class ShoppingItem {
    +String id
    +String name
    +Float quantity
    +String unit
    +String category
    +Boolean isPurchased
    +DateTime inventoryAddedAt
  }
  class InventoryItem {
    +String id
    +String name
    +Float quantity
    +String unit
    +String category
    +String location
    +DateTime expiryDate
  }
  class MealPlan {
    +String id
    +DateTime date
    +String mealType
    +String recipeTitle
  }
  Household "1" --> "0..*" User
  Household "1" --> "0..*" ShoppingList
  ShoppingList "1" --> "0..*" ShoppingItem
  Household "1" --> "0..*" InventoryItem
  Household "1" --> "0..*" MealPlan
```

## Main sequence: recipe suggestion

```mermaid
sequenceDiagram
  actor User
  participant UI as Browser UI
  participant API as AI recipe route
  participant DB as Prisma / SQLite
  participant AI as Gemini (optional)
  User->>UI: Request suggestions
  UI->>API: POST /api/ai-recipes
  API->>DB: Read household inventory and profile
  alt API key is configured
    API->>AI: Send pantry, diet, and allergy constraints
    AI-->>API: Candidate recipes
  else No key or provider failure
    API->>API: Select built-in demo recipes
  end
  API->>API: Validate shape, filter allergy matches, compute missing amounts
  API-->>UI: Validated suggestions and missing ingredients
  UI-->>User: Show recipe and request confirmation before list update
```

## Main sequence: purchase to pantry

```mermaid
sequenceDiagram
  actor User
  participant UI as Browser UI
  participant API as Shopping route
  participant DB as Prisma / SQLite
  User->>UI: Mark shopping item purchased
  UI->>API: PATCH /api/shopping
  API->>DB: Check household ownership
  API->>DB: Transactionally merge or create pantry stock
  API->>DB: Mark item purchased and record one-time inventory update
  API-->>UI: Updated item and inventory update status
  UI-->>User: Refresh lists and show pantry confirmation
```

## API outline

| Route | Methods | Purpose and access rule |
| --- | --- | --- |
| `/api/auth` | GET, POST | Read session; register, log in/out, or update the signed-in user profile. |
| `/api/shopping` | GET, POST, PATCH, DELETE | List household lists; create a list or item; edit/mark/delete an owned item. Marking purchased updates pantry stock once. |
| `/api/inventory` | GET, POST, PATCH, DELETE | List household stock and expiry reminders; add, edit, use, or delete an owned item. |
| `/api/ai-recipes` | POST | Generate or fall back to suggestions for the signed-in user's household; validate output and calculate missing ingredients. |
| `/api/meal-plans` | GET, POST, DELETE | Read, add, or remove household meal plan entries. |

All write routes check the signed-in session and household relationship on the server. They validate identifiers against the household before updating or deleting records.

### Request and response details

| Endpoint | Request | Success | Common errors |
| --- | --- | --- | --- |
| `GET /api/auth` | No body. | `{ user }`, or `{ user: null }` when signed out. | — |
| `POST /api/auth` | `{ action: "register", name, email, password, householdName?, inviteCode?, allergies?, diet? }`; login uses `{ action: "login", email, password }`; profile uses `{ action: "update_profile", name?, allergies?, diet? }`; logout uses `{ action: "logout" }`. | `{ ok: true }`; session cookie set for register/login and deleted for logout. | 400 invalid input, 401 invalid login or missing session, 404 invalid invite code, 409 duplicate email. |
| `GET /api/shopping` | No body. | `{ lists: [{ id, name, items: [...] }] }` for the user's household. | 401 signed out or no household. |
| `POST /api/shopping` | Create list: `{ type: "list", name }`. Add item(s): `{ listId, name, quantity, unit?, category? }` or `{ listId, items: [...] }`. | `{ list }` or `{ created: [...] }`. | 400 invalid list/item, 401 no session, 404 list outside household. |
| `PATCH /api/shopping` | Mark: `{ itemId, isPurchased }`. Edit: `{ itemId, name?, quantity?, unit?, category? }`. | `{ item }`; marking purchased also returns `inventoryUpdated`. | 400 invalid update, 401 no session, 404 item outside household. |
| `DELETE /api/shopping?itemId=...` | Item id in query string. | `{ ok: true }`. | 400 missing id, 401 no session, 404 item outside household. |
| `/api/inventory` | `GET`; `POST { name, quantity, unit?, category?, location?, expiryDate? }`; `PATCH { id, usedQuantity }` or `{ id, name?, quantity?, unit?, category?, location?, expiryDate? }`; `DELETE ?id=...`. | GET returns `{ items, expiringSoon }`; writes return `{ item }` or `{ ok: true }`. | 400 invalid input, 401 no session, 404 item outside household. |
| `POST /api/ai-recipes` | `{ simulateError?: boolean }`; pantry and profile values are loaded server-side. | `{ recipes, message? }`; each recipe includes ingredients, steps, source, and `missingIngredients`. | 401 no session, 503 simulated provider timeout. Provider failures use the mock recipe fallback. |
| `/api/meal-plans` | `GET`; `POST { date, mealType, recipeTitle }`; `DELETE ?id=...`. | GET returns `{ plans }`; writes return `{ plan }` or `{ ok: true }`. | 400 invalid/missing values, 401 no session, 404 item outside household. |

## Design principles and patterns

- **Separation of concerns:** UI, route handlers, session helpers, Prisma client, and pure recipe rules have separate modules.
- **Singleton:** `src/lib/prisma.ts` reuses one Prisma client per server process to avoid opening a client per request.
- **Fallback policy:** the recipe route keeps the normal workflow available when the remote model is absent or fails; returned demo output is visibly labeled `mock`.
- **SOLID status:** the recipe calculations are independently testable (single responsibility). The route still depends directly on Prisma and contains provider orchestration, so dependency inversion and a formal provider interface are not fully implemented yet. There is no class inheritance to which Liskov substitution applies.

## Interface sketch

- **Sign in / register:** email and password; registration also captures household name or invite code, allergies, and diet.
- **Overview:** pending shopping count, pantry count, and the three-day expiry reminder list.
- **Shopping:** choose or create a list; add, edit, mark purchased, and remove items.
- **Inventory:** add, edit, use, remove, search, and filter stock by category, location, and expiry.
- **AI recipes:** request suggestions, inspect ingredients and missing amounts, and confirm before adding missing items.
- **Meal planner / profile:** save meal entries and edit name, allergy, and diet settings.

```text
┌──────────────────────────────────────────────────┐
│ Smart Grocery     Household / invite code  Profile│
├──────────────────────────────────────────────────┤
│ Overview | Shopping | Inventory | AI | Meal Plan  │
├──────────────────────────────────────────────────┤
│ Search and filters                                │
│ Add item form                                      │
│ Item rows with edit, use/purchase, and remove      │
└──────────────────────────────────────────────────┘
```
