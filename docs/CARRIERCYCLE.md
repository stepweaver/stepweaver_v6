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

`Paid Leave Hours` is an optional number column on the Carrier's Log. In the private Timecard form, check **Paid leave only (annual or sick)** for a full leave day. The default is 8 hours, which can be edited. This disables clock rings and work mileage. For partial leave, leave the checkbox off, record actual clock rings and enter Paid leave hours on the same row. Leave is straight-time pay and contributes to contractual paid-hour thresholds; the dashboard and average worked hours exclude it. No leave field is exposed to the public journal.

Cross-craft columns are also optional and are not created by a migration. Add them on the Carrier's Log before saving a rural assignment. Names and types are listed in `docs/CROSS_CRAFT.md`. Older rows stay city-only when the columns are missing. A full-shift row does not store a rural-hour number.

Hold-down requests are date ranges and should **not** be duplicated onto every journal row.

## Cloudflare configuration

| Binding / env              | Role                                                                    |
| -------------------------- | ----------------------------------------------------------------------- |
| `PAYROLL_HISTORY_KV`       | Existing private KV. Legacy key `carrier-cycle-private-v1`              |
| `CARRIER_CYCLE_STORE`      | SQLite Durable Object. Not the writer until the authority flag is set   |
| `CARRIER_CYCLE_AUTHORITY`  | Unset or any value other than `durable-object` keeps the legacy writer  |
| `CARRIER_CYCLE_STATE_FILE` | Local-dev file path for the same JSON                                   |
| Existing payroll secrets   | Unchanged (`PAYROLL_ACCESS_KEY`, `PAYROLL_SESSION_SECRET`, Notion keys) |

No new KV namespace is required. Deploying migration `v2-carrier-cycle-store` creates an empty object. It does not read or copy KV.

## Mutation safety

- Mutation paths distinguish **missing**, **corrupt**, and **unavailable** reads.
- A corrupt or unavailable read returns a recoverable action error and **writes nothing**.
- Missing state may bootstrap once from empty. Fixture source stays read-only.
- Legacy mode is still a KV or file read-modify-write. Two overlapping requests can lose one update.
- `CARRIER_CYCLE_AUTHORITY=durable-object` sends mutations only to `CarrierCycleStore` (`carrier-cycle-private`). The object compare-and-swaps inside one SQLite transaction and retries a conflict. It does not write KV. If the binding is missing, the mutation fails closed.
- Do not set that variable in production until the import below has been rehearsed and explicitly approved. This repository does not migrate production data.

## Legacy import, backup, and recovery

Rehearse against a copy. Do not point this procedure at production until it is approved.

1. Export the current KV value of `carrier-cycle-private-v1` and store that file outside the repo. That file is the backup.
2. In an isolated dev session, start the Worker with the `CARRIER_CYCLE_STORE` binding and `CARRIER_CYCLE_AUTHORITY` unset. Confirm payroll still reads the legacy source.
3. Call `importLegacy` on the object named `carrier-cycle-private` with that JSON. The object writes only when it is empty. A second import is refused. A payload that does not parse is refused and nothing is written.
4. Read the object back and compare it to the backup. Then set `CARRIER_CYCLE_AUTHORITY=durable-object` for that isolated session and repeat a schedule save. Confirm the KV backup file is unchanged.
5. Recovery before cutover is the KV key, which is still authoritative. Recovery after cutover is a new empty object import from the backup file, or a restore of the object storage from the backup you kept in step 1. Deleting the class requires a later migration with `deleted_classes` and destroys the object copy.

Payroll responses, including failed login, validation, CSRF, and redirects, are stamped `private, no-store` by `applyPayrollPrivacy` in the server handle. Field Journal publication stays opt-in on the entry.

- Local file fallback writes are atomic (temp file + rename).
- Until the authority flag is set, KV remains last-write-wins across Workers. The Durable Object is the prepared single writer. It is not active in production without the flag and an approved import.

## Privacy

- Schedule, attendance, and hold-downs are private and session-gated.
- Public Field Journal allowlist is unchanged.
- Do not commit personal schedule, payroll, or assignment JSON.
