# Warehouse Studio

[![CI](https://github.com/lenatardis/warehouse-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/lenatardis/warehouse-studio/actions/workflows/ci.yml)

Inventory for an electronic components distributor: stock by cell, supplier receipts, and
an audit trail of every change. It's a full-stack system I designed end to end, from the
Postgres schema and transactional business rules to the UI, auth, tests, CI and a live
deployment.

**Live demo: [warehousestudio.vercel.app](https://warehousestudio.vercel.app)**. Click
**Try the demo**; no sign-up needed. You can change anything, and the demo data is reset
regularly.

![Dashboard](docs/screenshots/dashboard.png)

## What it does

- **Cell map.** 30 cells in three aisles (`A-01-03` = aisle, rack, shelf), coloured by how
  full they are. Small parts are counted in pieces, cable on reels in metres.
- **Supplier receipts.** A receipt is a draft until it's posted. The editor shows line totals
  live, checks them against the total printed on the supplier's invoice, warns before a cell
  overflows and suggests cells in the same aisle that have room, and converts USD/EUR documents
  to UAH at the rate stored on the receipt (one click fetches the National Bank of Ukraine's
  official rate for the document's date). Lines can be imported from a CSV file, and a posted
  receipt prints as a document with signature lines.
  Posting adds every line to stock in one transaction. A posted receipt can be cancelled,
  which writes reversal movements, but only while its stock is still in the cells.
- **Payables.** Payments to suppliers are recorded against posted receipts, in the receipt's
  currency, and can't exceed what's owed. Receipts show Unpaid / Partly paid / Paid; suppliers
  and the dashboard show what's still owed.
- **Roles.** Storekeepers handle goods (receipts, stock operations, the catalogue), accountants
  handle money (payments, cancelling receipts, suppliers). Every server action checks the role,
  and the UI hides what a role can't use. The demo has a **View as** switch to try both.
- **Live presence and updates.** The sidebar shows who's online. A note says when someone
  else is on the same page, or has the same draft receipt open. When another person changes
  something, open pages refresh within a few seconds and say who did what ("Otter moved 20
  pcs: A-01-01 → A-01-02"). Demo visitors share one account, so each browser gets its own
  animal name, which is also recorded in the movement log. Pages check in every 5 seconds
  only while the tab is visible and in use, and pause otherwise.
- **Stock operations.** Pick (an order shipped), move between cells, and adjust after a
  stocktake (a reason is required). Stock never goes below zero and a cell never goes over
  capacity, even when two people act at the same moment.
- **Movement log.** Every change of stock, with who made it, filterable by product, cell,
  reason and date.
- **Products and variants.** Variants are told apart by technical attributes (package,
  tolerance, voltage, length…). Anything with history can't be deleted, so the log stays
  complete.
- **Dashboard.** Average cell fill, what's owed to suppliers, fill by aisle, low stock, weekly
  activity and the latest operations.
- English and Ukrainian UI, usable on a phone.

| Receipt with a total that doesn't match the invoice   | Movement log                                    |
| ----------------------------------------------------- | ----------------------------------------------- |
| ![Receipt editor](docs/screenshots/receipt-draft.png) | ![Movement log](docs/screenshots/movements.png) |

| Cell map                                   | Sign-in                                | Phone                                                        |
| ------------------------------------------ | -------------------------------------- | ------------------------------------------------------------ |
| ![Cell map](docs/screenshots/cell-map.png) | ![Sign-in](docs/screenshots/login.png) | ![Cell map on a phone](docs/screenshots/cell-map-mobile.png) |

## Design decisions

**Stock is a ledger.** Every change of a quantity is a row in `Movement`: an append-only log
of receipts, reversals, picks, moves and adjustments. `Unit.qty` (stock of one variant in one
cell) is a cached total of that log, and it only ever changes in the same transaction that
writes the movement. A move is two movements, `-n` and `+n`, sharing a batch id. After every
database test, the suite checks that each quantity still equals the sum of its movements.

**Documents, not edits.** A receipt goes `DRAFT → POSTED → CANCELLED`. A posted receipt is
read-only. To correct one you cancel it, which writes `RECEIPT_REVERSAL` movements instead of
deleting history, and enter it again. Cancelling is refused if some of that stock has
already been picked.

**Concurrency is handled by the database.** Each operation is one Postgres transaction that
locks the rows its checks depend on (`SELECT … FOR UPDATE`), always in the same order
(receipt, then cells by id, then stock units), so concurrent operations queue up instead of
deadlocking. One detail the tests caught: under Postgres's default isolation level, a
statement reads the data as it was when the statement started, even if it had to wait for a
lock. A query that both locked a cell and summed its stock could therefore miss stock that
someone else had just added, and two operations racing for the last free space could both
succeed. The lock and the read are now separate statements, and tests run such races on
purpose.

**Money is integers.** Amounts are BigInt cents, and unit prices have 4 decimals, because a
resistor can cost €0.0082. Line totals round half away from zero, as invoices do. Floats
never touch an amount. The exchange rate is stored on each receipt, so the history doesn't
change when rates do.

**Thin server actions, testable domain functions.** Pages are React Server Components that
read with Prisma. Mutations are Server Actions that check the user, validate input with zod,
call a domain function (`src/lib/stock.ts`, `receipts.ts`, `variants.ts`), and turn its typed
result (`{ ok: false, error: { code: 'OVER_CAPACITY', … } }`) into a translated message.
The domain functions take the database client as an argument, so tests call them directly.

**Auth.** [Better Auth](https://www.better-auth.com) with users stored in the app's own
database. Signed-out visitors are sent to the login page by `proxy.ts`, which validates the
session. Every server action checks the user again, because it needs to know who acts.
There's no sign-up: the seed creates the owner's account and a shared demo account.

**Time zone.** The warehouse works in Kyiv time. Date filters and weekly charts use Kyiv
calendar days, including the nights the clocks change.

## Data model

```mermaid
erDiagram
    Product ||--o{ Variant : has
    Variant ||--o{ Unit : "stocked as"
    Cell ||--o{ Unit : holds
    Unit ||--o{ Movement : "changed by"
    Supplier ||--o{ Receipt : issues
    Receipt ||--o{ ReceiptLine : has
    Variant ||--o{ ReceiptLine : "received as"
    Cell ||--o{ ReceiptLine : "received into"
    Receipt |o--o{ Movement : "posted or cancelled as"
    User |o--o{ Movement : made
    User |o--o{ Receipt : entered
    Receipt ||--o{ Payment : "paid by"

    Product {
        string sku UK
        string name
        enum uom "PCS or M"
    }
    Variant {
        json attributes "package 0805, tolerance 1%"
    }
    Cell {
        string code UK "A-01-03"
        int capacity
    }
    Unit {
        int qty "cached sum of its movements"
    }
    Movement {
        int delta
        enum reason "RECEIPT, RECEIPT_REVERSAL, PICK, MOVE, ADJUST"
        string note
        uuid batchId "pairs the two halves of a move"
    }
    Receipt {
        string number
        date date
        enum currency "UAH, USD, EUR"
        decimal exchangeRate
        decimal docTotal
        enum status "DRAFT, POSTED, CANCELLED"
    }
    ReceiptLine {
        int qty
        decimal unitPrice
    }
    Payment {
        date date
        decimal amount "in the receipt's currency"
        string note
    }
```

`Unit` has one row per variant per cell (`@@unique([variantId, cellId])`). Better Auth's own
tables (`Session`, `Account`, `Verification`) are left out.

## Tech stack

- **Next.js 16** (App Router, Server Components, Server Actions), **React 19**,
  **TypeScript 6** (strict, `noUncheckedIndexedAccess`, no `any`)
- **PostgreSQL** with **Prisma 7** (driver adapter); hosted on **Neon**
- **Better Auth** (email and password, sessions in Postgres)
- **Tailwind CSS 4**, shadcn/ui components, lucide icons; **next-intl** (EN / UK); **zod**
- **Vitest** (unit tests and database tests against a real Postgres), **Playwright**
  (end-to-end test against a production build)
- **GitHub Actions** CI; deployed on **Vercel** (Frankfurt, next to the database)

## Tests

```bash
pnpm test        # unit tests + database tests (needs the local Postgres)
pnpm test:e2e    # builds the app and runs the browser test
```

- **Unit tests** cover money arithmetic and rounding, attribute validation, cell fill levels
  and Kyiv day boundaries.
- **Database tests** run the real domain functions against a separate `warehouse_test`
  database. They cover receipts, stock operations and variants, including races where two
  operations hit the same stock or cell at once.
- **The end-to-end test** signs in with the demo button, enters and posts a receipt, moves
  part of the stock and picks some of it, checks that over-picking is refused, and reads the
  result in the movement log.

CI runs lint, the type check, formatting, both test suites and the end-to-end test on every
push and pull request.

## Running it locally

You need Node 22+, pnpm and Docker.

```bash
pnpm install
cp .env.example .env              # then set BETTER_AUTH_SECRET: openssl rand -base64 32
docker compose up -d              # Postgres 18 on localhost:5433
docker compose exec db createdb -U postgres warehouse_test   # for the tests
pnpm db:migrate                   # apply the migrations
pnpm db:seed                      # demo data + the demo account
pnpm dev                          # http://localhost:3000
```

The seed is deterministic: the same products, cells and history every time, with dates that
end "today". It replaces the stock data but keeps user accounts. To also get your own login,
fill in `ADMIN_NAME`, `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env` before seeding.

Other scripts: `pnpm check` (lint, type check and formatting), `pnpm db:studio` (Prisma
Studio).

## Future ideas

- Several warehouses, barcode scanning
- Push-based updates (WebSockets) instead of polling, once there are many users
- Payment due dates and an overdue list
