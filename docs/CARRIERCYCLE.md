# CarrierCycle (private `/payroll` workspace)

Incremental personal carrier workspace on the existing authenticated payroll surface.

## Views

- **Schedule** — monthly calendar, NSD/work overrides, hold-down status, reminders
- **Timecard** — Sat–Fri virtual timecard with expandable daily earnings
- **Earnings** — projections, statements, rates, Amazon analytics

## Proposed Notion schema (not applied automatically)

Do not migrate the live Carrier's Log until reviewed. Optional future properties:

| Property           | Type                                             | Purpose                            |
| ------------------ | ------------------------------------------------ | ---------------------------------- |
| `Scheduled Status` | select: `work` / `off` / empty                   | Per-day schedule override          |
| `Attendance`       | select: `worked` / `off` / `AL` / `SL` / `other` | Confirmed attendance without rings |
| `Out Lunch`        | rich_text                                        | Optional OL decimal ring           |
| `In Lunch`         | rich_text                                        | Optional IL decimal ring           |

Cross-craft columns are also optional and are not created by a migration. Add them on the Carrier's Log before saving a rural assignment. Names and types are listed in `docs/CROSS_CRAFT.md`. Older rows stay city-only when the columns are missing. A full-shift row does not store a rural-hour number.

Hold-down requests are date ranges and should **not** be duplicated onto every journal row.

## Cloudflare configuration

| Binding / env              | Role                                                                    |
| -------------------------- | ----------------------------------------------------------------------- |
| `PAYROLL_HISTORY_KV`       | Existing private KV. Also stores `carrier-cycle-private-v1` JSON        |
| `CARRIER_CYCLE_STATE_FILE` | Local-dev file path for the same JSON                                   |
| Existing payroll secrets   | Unchanged (`PAYROLL_ACCESS_KEY`, `PAYROLL_SESSION_SECRET`, Notion keys) |

No new KV namespace is required for Phase 1. A dedicated `CARRIER_CYCLE_KV` binding remains optional later.

## Mutation safety

- Mutation paths distinguish **missing**, **corrupt**, and **unavailable** reads.
- A corrupt or unavailable read returns a recoverable action error and **writes nothing**.
- Missing state may bootstrap once from empty. Fixture source stays read-only.
- Local file fallback writes are atomic (temp file + rename).
- KV remains last-write-wins across Workers. A second KV read or in-memory mutex cannot provide cross-isolate atomicity. A Durable Object single-writer (see `LambdaDailyBudget`) would remove that concurrency risk; shipping it needs a binding, migration plan, and safe one-time bootstrap from legacy KV — an operational cutover outside this failed-read fix.

## Privacy

- Schedule, attendance, and hold-downs are private and session-gated.
- Public Field Journal allowlist is unchanged.
- Do not commit personal schedule, payroll, or assignment JSON.
