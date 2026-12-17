---
name: unslop
description: Audit λstepweaver UI for accidental AI-generated design defaults and recommend evidence-based improvements while preserving the documented design system. Use only when the user explicitly requests an Unslop or visual design audit.
license: CC-BY-4.0
disable-model-invocation: true
metadata:
  author: Damir Sokolovsky
  upstream: https://github.com/heydamir/unslop
  upstream-revision: 896748a3220f50b16070b065941d9abba9e9b4f3
---

# Unslop — λstepweaver evaluation

This is an audit-only adaptation of [Unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky ([@heydamir](https://x.com/heydamir)), under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [LICENSE](LICENSE). The upstream checklist is retained in [references/signs.md](references/signs.md). The adaptation changes the default workflow to a read-only review and makes the site's own design decisions authoritative.

## Scope and guardrails

- Read `docs/DESIGN_SYSTEM.md` before reviewing a screen. Also read the relevant parts of `README.md` and any applicable repository instructions.
- Treat Unslop's checklist as diagnostic prompts, not universal aesthetic rules. An intentional, documented treatment is not a defect just because it matches an upstream warning.
- Preserve the IBM 3270 and OCR A typography, λ glyphs, theme palettes, circuit traces, Matrix Link, terminal chrome, sprites, and intentional CRT/signal effects; preserve the edgeless navigation hover behavior and functional borders. Flag actual legibility, accessibility, consistency or performance problems rather than the existence of these treatments.
- Preserve native CSS, SvelteKit/Svelte components, content, routes, functionality, and state/security boundaries. Prefer existing tokens and components over new one-off values or dependencies.
- Default to a read-only audit. Do not edit source, dependencies, configuration, text, or design tokens until the user separately approves specific findings. Do not commit, push, deploy, publish case studies or open a pull request as part of this skill.
- Use only local development and existing fixture-backed browser tools. Do not access private timecard or payroll data, production secrets, or authenticated pages. Do not send live requests to contact, chat or other production services. Do not create mock user data or alter real data.
- No third-party scripts, external image generation, video generation, package installation, or additional MCP connections are part of this trial. Ask separately if existing tooling is insufficient.

## Review workflow

1. Establish the baseline. Read the current design system, identify the requested route/components, and inspect how the actual styles and shared tokens are composed. Note the commit, route, theme, viewport and any relevant limitations.
2. Observe the interface. When available, use the existing local development server and Playwright fixtures to inspect desktop and mobile layouts in the supported themes, including keyboard focus, touch, reduced motion and keyboard navigation. Capture before screenshots locally if useful. If you cannot render a route, label the finding as code-only rather than claiming visual verification.
3. Audit across the nine upstream categories. Read [references/signs.md](references/signs.md) for the diagnostic checklist. Interpret each item using the site's design system:
   - **Spacing:** inconsistent rhythm, gutters, misalignment, crowded controls, overflow and uneven repeated components.
   - **Color:** insufficient contrast, competing highlights, unclear semantic states, accidental color values and theme drift.
   - **Icons:** inconsistent geometry, ambiguous symbols, decorative redundancy, and missing accessible names.
   - **Copy:** redundant labels, vague actions, placeholder or unsupported claims, and inconsistent terminology. Authored essays are out of scope.
   - **Type:** readability, scale, hierarchy, line length, clipping and font fallback; preserve the intentional typefaces and label conventions.
   - **Layout:** responsive behavior, content hierarchy, safe areas, navigation, touch targets and document versus intrinsic overflow.
   - **Details:** component consistency, functional boundaries, focus, active/disabled/error states and clarity of data presentation.
   - **Visuals:** check that art and effects serve the identity or content; do not propose generic marketing imagery in place of the terminal identity.
   - **Motion:** verify purposeful, finite feedback, reduced-motion behavior, stable hit targets and no navigation delays; retain documented glitch effects.
4. Classify observations as confirmed issue, code-only candidate, intentional design choice (no change), or insufficient evidence. Record the evidence and location. A clean screen is a valid result; do not invent changes to satisfy a quota.
5. Articulate the proposed direction briefly: intended audience and purpose, character, visual world, key focal moments and signature detail. Derive these from the existing product, not generic design trends. For this site, preserve identity and propose incremental polish by default.
6. Report recommendations in the format below. Stop and wait for approval. If approved later, implement only the agreed fixes with the site's own components and tokens, rerender the affected states, and run the relevant existing checks. Report what did not get verified.

## Audit report

Include:

- Scope, baseline commit, sampled routes, themes, viewport sizes, states and evidence limitations.
- Protected intentional design choices, including the reasons for keeping them.
- Prioritized findings with concrete evidence, expected behavior, and a suggested fix.
- Proposed changes to the existing design direction, if any, stated separately from fixes.

Use a numbered list of findings. For each, provide:

- Severity: high (accessibility or usability blocker), medium (repeated friction or inconsistency), low (cosmetic refinement).
- Effort: small, medium or large, with the reason.
- Status: confirmed, code-only, intentional or insufficient evidence.
- Route, component and source file/selector (line if known); screenshot or measurement when available.
- User impact, proposed change, existing design token/component to reuse and how to verify it.

Do not apply changes during an audit. Ask for approval of the specific findings first.
