# FreshPlan — Convenience Grocery & Smart Kitchen System

A full-stack web application for planning shopping trips, managing refrigerator inventory, tracking expiration dates, planning daily/weekly meals, and generating grounded AI dish suggestions.

## Architecture
- **Layered Architecture**: `routes/` -> `services/` -> `repositories/` -> `db/`
- **Repository Pattern**: `FoodInventoryRepository` (`server/src/repositories/FoodInventoryRepository.js`)
- **Facade Pattern**: `AISuggestionFacade` (`server/src/services/AISuggestionFacade.js`)
- **Reminder Service**: `ExpirationReminderService` (`server/src/services/ExpirationReminderService.js`) for 3-day expiration alerts
- **Database**: SQLite via `sql.js` persisted to `data/grocery.sqlite`

## Quick Start
```bash
npm install
npm test
npm start
```
Open `http://localhost:3000` in your browser.

## Demo Accounts
- **Homemaker**: `homemaker@family.local` / `password123`
- **Family Member**: `member@family.local` / `password123`
- **Administrator**: `admin@family.local` / `password123`

## Nutrition Data Source
Recipe nutrition values (calories, protein, carbs, fat) reference **USDA FoodData Central**.
