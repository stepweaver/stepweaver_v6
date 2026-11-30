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

Hold-down requests are date ranges and should **not** be duplicated onto every journal row.

## Cloudflare configuration

| Binding / env              | Role                                                                    |
| -------------------------- | ----------------------------------------------------------------------- |
| `PAYROLL_HISTORY_KV`       | Existing private KV. Also stores `carrier-cycle-private-v1` JSON        |
| `CARRIER_CYCLE_STATE_FILE` | Local-dev file path for the same JSON                                   |
| Existing payroll secrets   | Unchanged (`PAYROLL_ACCESS_KEY`, `PAYROLL_SESSION_SECRET`, Notion keys) |

No new KV namespace is required for Phase 1. A dedicated `CARRIER_CYCLE_KV` binding remains optional later.

## Privacy

- Schedule, attendance, and hold-downs are private and session-gated.
- Public Field Journal allowlist is unchanged.
- Do not commit personal schedule, payroll, or assignment JSON.
