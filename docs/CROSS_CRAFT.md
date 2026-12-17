# Cross-craft rural tracking

City letter carriers in this payroll app can record time spent performing rural carrier duties. The employee stays a city carrier. Rural evaluated pay is not used. Contractual gross is unchanged.

## What the timecard stores

The daily tour records work performed: City (default), Rural, or Both. Only Both requires rural hours. No grievance reconciliation is required when recording work.

An entire shift does not store a rural-hour number. Those hours are the tour's paid work hours at calculation time, so editing Begin Tour, End Tour, or the unpaid meal recalculates them. Unpaid breaks and non-work leave are not rural hours. Rural hours sit inside paid work hours. They are not added on top.

Several rural tours on one day are several rows. The basic estimate does not ask whether city or rural work came first.

## Estimate

```text
estimatedCrossCraftRemedy = ruralHours × applicableBaseHourlyRate × remedyMultiplier
```

The base rate is the rate row in effect on the work date. When that row has a regular hourly rate separate from the PTF hourly rate, the base rate is used. A later raise does not reprice an older day. The multiplier defaults to one half. Blank means `0.50`. Values outside `0.00`–`2.00` are rejected.

Dollars use the same integer half-up rounding as the rest of payroll. Two rural hours at a $26.36 base rate and a 0.50 multiplier are $26.36. Six hours are $79.08. Eight hours are $105.44. Ten hours are $131.80. Those figures are examples, not a built-in wage.

The estimate is not overtime, penalty, Sunday premium, night differential, holiday pay, or an FLSA adjustment. Those contractual amounts are still calculated for the whole paid tour, including the rural hours, at their own rates. The remedy is not stacked on them.

## Grievance amounts

A recorded award replaces the estimate in potential compensation. Paid compensation is shown on its own and is not added to potential gross, because that amount belongs to the paycheck. The payment date is not the work date. Denied assignments stay on the tour and drop out of outstanding compensation. Turning the flag off stops the remedy. It does not rewrite clock rings.

Potential gross is projected contractual gross plus the outstanding remedy. It is not expected net pay.

## Contract

Article 7.2 of the NALC–USPS National Agreement does not authorize cross-craft assignments between the city and rural crafts. Article 3.F addresses emergency circumstances. ELM 434 is the overtime and premium-pay chapter this app already uses for city-carrier contractual pay. It is not the source of the remedy percentage.

The NALC Branch 203 Springfield grievance awarded 50 percent of base pay for rural work performed by a CCA. That is a documented local outcome. It is not a nationwide payroll entitlement, and it does not by itself establish the same remedy for this application's PTF user. The 0.50 multiplier is an estimate based on the effective-dated regular hourly pay, not the contractual premium basis. Whether any award is paid, and how it is treated next to contractual premiums, depends on the settlement.

References:

- [NALC-USPS JCAM, December 2025, page 7-16](https://assets.cms.nalc.org/workplace-issues/body/2025-JCAM.pdf#page=48)
- [Springfield CCA performing rural work](https://www.nalcbranch203.com/grievances/springfield-cca-performing-rural-work)
- [USPS ELM 434](https://about.usps.com/manuals/elm/html/elmc4_015.htm)

Notes must not contain customer names or addresses. The form does not ask for them.

## Storage

The same Carrier's Log page remains the record. There is no second database. These columns are optional. A log that does not have them still loads, and older rows stay city-only. No backfill runs. Ordinary work entry synchronizes the Work Performed select, Cross Craft flag, scope, and partial rural hours when applicable. Existing grievance records remain readable but do not require reconciliation. The Work Performed select takes precedence when set; older records fall back to the Cross Craft flag and scope.

| Property                     | Type      | Notes                                                |
| ---------------------------- | --------- | ---------------------------------------------------- |
| `Work Performed`             | select    | City, Rural, or Both                                 |
| `Cross Craft`                | checkbox  | Legacy fallback and synchronized work flag           |
| `Cross Craft Target`         | rich text | `rural`                                              |
| `Cross Craft Scope`          | rich text | `full` or `partial`                                  |
| `Cross Craft Rural Hours`    | number    | Partial hours only. Cleared for a full shift         |
| `Cross Craft Notes`          | rich text | Optional. No names or addresses                      |
| `Cross Craft Multiplier`     | number    | `0.5` means 50 percent                               |
| `Cross Craft Status`         | rich text | `unreviewed`, `pending`, `awarded`, `paid`, `denied` |
| `Cross Craft Awarded`        | number    | Dollars, optional                                    |
| `Cross Craft Paid`           | number    | Dollars, optional                                    |
| `Cross Craft Payment Date`   | date      | Not the work date                                    |
| `Cross Craft Payment Period` | rich text | Optional pay-period reference                        |

The public Field Journal allowlist does not include these columns. Negative rural hours, and rural hours longer than paid work, are rejected. They are not clamped.
