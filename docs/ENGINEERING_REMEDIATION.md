# Engineering remediation checklist

Status recorded 10 December 2026 from this working tree. Verified means a unit test, a Playwright run, or a direct code read in this pass. It does not mean a production deploy or a physical device.

## Verified in this pass

- Homepage writing load stays non-blocking. The shared layout does not load the writing catalog. Palette and terminal writing still load on demand.
- Editorial image delivery keeps one deadline across redirects and body reads (`editorial-image-response.ts`).
- Payroll responses take `private, no-store` from `applyPayrollPrivacy`, including paths that return `fail()` or redirect without their own `setHeaders`.
- Field Journal publication remains explicit opt-in.
- Snow particle caps are 300 desktop and 100 mobile. Spawn rates are 8 / 20 / 40 per second on desktop, scaled by 0.42 on mobile. Manual snow modes do not melt or take wind from a warm observation. Automatic mode uses the last successful Granger lookup while it is younger than 30 minutes. A failed refresh keeps that reading until the bound, then automatic mode idles and leftover snow and wetness fade. Rain, splashes, glass droplets, heat columns, and fog wisps each have a fixed pool. The canvas stays 1× CSS pixels and does not use a full-page filter.
- Surface geometry is cached until navigation, resize, or scroll. The canvas backing store is 1× CSS pixels.
- The circuit and snow loops stop while the document is hidden and when reduced motion is requested.
- CarrierCycle compare-and-swap keeps two overlapping additions. Corrupt reads do not write. Legacy import refuses a second write and a bad payload.
- Daily attempt cap stays 200 until 14 December 2026 00:00 UTC, then becomes 100.
- Final Playwright run on 10 December 2026: 75 passed, including the mobile WebKit navigation project. That run used the installed Playwright browsers. It is not a physical-phone pass.

## Outstanding

- Production Groq limits page was not opened. The 14 December cap follows the announced email, while the public docs page on 10 December 2026 still showed higher numbers and did not list `llama-3.3-70b-versatile`.
- Per-IP chat limit is still 20 per 60 seconds, above the announced 10 requests per minute.
- CarrierCycle production data is still the KV key. The object is not the writer until `CARRIER_CYCLE_AUTHORITY=durable-object` after an approved import.
- Mobile frame pacing drops toward 30fps only after measured slow frames in that browser session. This pass did not profile a physical phone.
- Real-device Safari address-bar and orientation checks were not run. `visualViewport` resize and scroll invalidate surface geometry in code.

## Blocked

- Production DNS, secrets, Worker bindings, and stored payroll or CarrierCycle data. Do not deploy this tree, and do not run the legacy import against production, without explicit approval.
- Live Groq and OpenAI account limits. Confirm them before relying on the scheduled cap.
