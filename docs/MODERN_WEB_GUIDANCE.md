# Modern Web Guidance audit

Reviewed December 28, 2026 against stepweaver v6 main at
`931bfc958252dacb2e52224f60545fb83e04fecd`.

Source: [GoogleChrome/modern-web-guidance](https://github.com/GoogleChrome/modern-web-guidance/tree/f86bda736bdb4cf7391e097b74adb0c2c8b700d0),
commit `f86bda736bdb4cf7391e097b74adb0c2c8b700d0`, CLI 1.0.5.
This is a source review and targeted implementation, not a Lighthouse, WCAG,
security certification, production telemetry, or comprehensive compatibility audit.

## Method

The official tool's `legacy-scan src --json` examined 222 source files, using 52
deterministic rules from 38 guides (~20% of the catalog). It reported 13 matches.
Reviewed its verification rubrics, the related guides, and the source of the
shared layout, interactive components, theme/reset styles, editorial content,
forms, metadata, effects, and Worker security boundaries. The scanner does not
test rendered UI, keyboard behavior, actual performance, or correctness.

A second scan reported 3 remaining matches, all retained intentionally (the
payroll tab indicator, Set conversion, and clearable Codex deadline). Ten
verified findings were resolved.

## Changes and decisions

| Area / guide                              | Finding                                                                                                                                                                                                             | Decision                                                                                                                                                                                                                                                                                       |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dialog, light dismiss, scroll containment | Command Palette used a fixed div plus button backdrop and a root overflow mutation, with no native modal focus isolation.                                                                                           | Adopt `showModal()`, native Escape/focus return, `::backdrop`, progressive `closedby` with pointer fallback, explicit close control. Keep dynamic visual viewport sizing for mobile keyboards, and use overscroll containment (background scroll containment is progressive in older engines). |
| Progress                                  | Both Field Journal meters used manual ARIA and child width. The milestone range has a nonzero starting mileage.                                                                                                     | Native `progress` with names, value text, goal cap, and translated zero-based milestone range. Keep themed rectangular track and fill.                                                                                                                                                         |
| IME-safe Enter                            | Custom keyboard handlers covered `isComposing` inconsistently; Safari may report composition confirmation with keyCode 229.                                                                                         | Guard terminal, palette and dice entry. Let native form submission handle chat. Do not let global dice, chat, or menu shortcuts interact through a modal.                                                                                                                                      |
| Accessibility, motion                     | Root smooth scrolling was unconditional despite the existing reduced-motion support for effects and route transitions. The skip target was not explicitly focusable.                                                | Respect reduced motion for scroll behavior and give main a programmatic focus target.                                                                                                                                                                                                          |
| Image priority                            | Hero portrait is the first prominent image; the later writing lead was competing for high priority.                                                                                                                 | Give portrait high fetch priority, lazy-load secondary writing imagery; retain high priority for the article-page cover. This is a reasoned priority hint, not a measured LCP improvement.                                                                                                     |
| JavaScript                                | Eight scanner matches are real copied arrays / unnecessary copies after filtering.                                                                                                                                  | Use `toSorted()` for shared arrays; sort the already-owned filtered activity/shift arrays directly. Preserve comparator logic and avoid mutation of inputs.                                                                                                                                    |
| Custom text decorations                   | Payroll view tabs use a border for the active tab indicator.                                                                                                                                                        | Preserve as functional tab navigation chrome, not an inline underline hack.                                                                                                                                                                                                                    |
| JavaScript                                | Mileage rejection dates are a Set, not an array.                                                                                                                                                                    | Preserve spreading the Set before sorting.                                                                                                                                                                                                                                                     |
| JavaScript deadlines                      | Codex writing library has an explicitly clearable deadline spanning fetch and body consumption, with fake-timer regression coverage. `AbortSignal.timeout()` differs in suspended pages and cannot clear its timer. | Keep current deadline semantics; other requests already use native timeout/any where appropriate.                                                                                                                                                                                              |

## Other relevant guidance reviewed

- **Responsive CSS and text scaling:** tokens, cascade layers, intrinsic sizing,
  logical properties, responsive grids and native CSS already align with guidance.
  The app already opts in to OS text scale, has a flexible viewport, and avoids
  root font sizing. Preserve iOS date-control containment, print rules, and
  independent scrolling for wide tables. Verify 200% zoom and narrow reflow in
  a dedicated accessibility pass; do not assume the meta tag alone ensures reflow.
- **Forms and validation:** contact fields have real labels, required/maxlength,
  autocomplete hints, server validation, field error associations and status
  announcements. Keep `novalidate` on this form because the existing server action
  provides integrated field errors and bot protection; never replace server
  validation with CSS. Private payroll uses actual form submissions and native
  inputs. No custom select/polyfill needed.
- **Navigation and overlays:** mobile navigation is a disclosure of site links,
  not an application menu. Chat remains a nonmodal, persistent panel with a
  guarded CSS anchor-positioning enhancement. The current footer has intentional
  bidirectional scroll behavior; preserve it rather than substituting a one-way
  scroll timeline. Page fades skip terminal, history, and reduced motion.
- **Performance:** images already have intrinsic sizing/aspect-ratio frames where
  dimensions are known, lazy article images, async decoding and cover failure
  handling. The environmental canvas manages visibility and reduced motion.
  Writing is loaded on demand for the command palette. Do not apply
  `content-visibility` indiscriminately to observed canvases, sticky regions,
  printable payroll or searchable article blocks. Further font metrics, image
  variants, INP and LCP work needs real waterfall/trace evidence.
- **Security and privacy:** retain Svelte template escaping, URL validation,
  bounded public API bodies, rate limits, CSP, HSTS, referrer policy, private
  dashboard headers and the client-publication guard. The one raw HTML insertion
  assembles structured JSON-LD and escapes `<`; it is not raw editorial HTML.
  No Sanitizer/Trusted Types rollout without CSP and hydration testing. Preserve
  existing image-copy deterrence (not DRM, and not a security guarantee).
- **PWA, WebMCP, built-in AI, WebAssembly:** no demonstrated requirements for
  introducing these APIs. Keep app-specific manifests, the existing λlambda
  backend, and private data boundaries. Do not add a service worker, background
  API, browser model, or speculative credentials flow just to use a newer API.

No visual redesign, runtime packages, permission changes, new browser-only
dependencies, production deployment, or changes to payroll calculations or
publication policy are intended.

## Reproduce

```sh
npx -y modern-web-guidance@1.0.5 legacy-scan src --json
pnpm verify
pnpm lint
pnpm test:e2e
```

The feature includes browser regression coverage for modal semantics, dismissal,
focus, IME handling, native progress values, reduced motion and image priority.
