# KhetFlow

Runs a farm machinery rental business from the farmer's first call to the last payment after harvest. Built for the Odoo Hackathon final from [this problem statement](docs/PROBLEM_STATEMENT.md).

Built with React, Express and PostgreSQL, all in TypeScript. Once installed it needs no internet and no paid service.

## Run it

You need Node 22 and PostgreSQL 17 running on this computer.

```bash
npm install
cp .env.example .env
npm run db:setup
npm run demo
```

Open http://localhost:4000. To use a phone, join the same Wi-Fi and open the second address the command prints.

`db:setup` creates the `khetflow` database with 10,000 invented farmers in 15 villages and 20,000 past jobs. It takes about 20 seconds. `npm run db:reset` puts the demo data back.

## Demo logins

There is one login page for everyone. Staff share one password, and farmers use a 4-digit PIN. Open `.env` and type only what comes after the `=` sign: `SEED_PASSWORD=` for staff, `SEED_PIN=` for farmers.

| Role | Phone |
|---|---|
| Owner | 70001 00001 |
| Manager | 70001 00002 |
| Operator | 70001 00011 |
| Mechanic | 70001 00031 |
| Farmer (PIN) | 70002 00001 |

What is free is open to everyone, without a login: http://localhost:4000/free

## Work on it

`npm run dev` reloads as you edit, on http://localhost:5173. `npm run check` runs types, lint, formatting and tests. The tests use a separate database, `khetflow_test`.

## Read more

Phone calls, SMS, WhatsApp and UPI are simulated and marked so on screen.

| Read | For |
|---|---|
| [PROGRESS](docs/PROGRESS.md) | What works now and what is next |
| [REQUIREMENTS](docs/REQUIREMENTS.md) | Every need, numbered, with how we check it |
| [ARCHITECTURE](docs/ARCHITECTURE.md) | How it fits together |
| [SCHEMA](docs/SCHEMA.md) | The database |
| [DECISIONS](docs/DECISIONS.md) | What we chose and why |
| [DEMO](docs/DEMO.md) | The 5-7 minute story |
