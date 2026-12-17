# Unslop evaluation

This branch evaluates [Unslop](https://github.com/heydamir/unslop) without changing the shipped website. It installs a project-scoped, audit-only adaptation in `.agents/skills/unslop/`, for agents that support the shared Agent Skills directory.

## Provenance and scope

- Original author: Damir Sokolovsky ([@heydamir](https://x.com/heydamir)).
- License: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); a license copy is included beside the skill.
- Pinned source: [`896748a3220f`](https://github.com/heydamir/unslop/tree/896748a3220f50b16070b065941d9abba9e9b4f3/skills/unslop).
- The local skill adapts the upstream design direction and nine-pass method into a read-only checklist. It includes the upstream signs reference with a pinned external link to its RTL guide.
- This is not a full upstream plugin installation. Optional screenshot/video scripts, example images, image services and other plugins are intentionally excluded. No application dependency or build changes are needed.
- The project's [design system](DESIGN_SYSTEM.md) takes precedence. Documented glows, typography, terminal chrome, glyphs and signal feedback are deliberate, not automatic targets.

## Local trial

1. Check out the evaluation branch. Make sure the working tree is clean before starting.
2. Open the project in an agent that supports project-scoped skills. Start a fresh session if the agent has not detected the skill.
3. Use the existing local setup in the [README](../README.md). Leave production credentials out of the audit. Use the existing Playwright fixture setup when examining data-driven pages.
4. Invoke `/unslop` in Cursor or `$unslop` in Codex, with this request:

   > Audit the home page and navigation in all supported themes on desktop and mobile. Use docs/DESIGN_SYSTEM.md as the source of truth. Distinguish intentional signal effects from real defects. Report evidence, severity, effort and proposed minimal fixes. Do not change files.

   If skill discovery is unavailable, explicitly ask the agent to read `.agents/skills/unslop/SKILL.md` and follow it.

5. Review the report and compare the actual visual experience against the recommendations. Confirm that the agent did not modify files with `git status --short` and `git diff`.

## Acceptance criteria

- The agent identifies the actual typography, theme and signal-feedback conventions before judging the interface.
- Findings name a real component or route and evidence. Code-only candidates are distinguished from rendered defects.
- Recommendations are useful, relevant and prioritized instead of being generic advice.
- The review preserves features, authored content, keyboard navigation, reduced motion, accessibility and existing branding.
- The audit neither modifies application files nor requires new packages, credentials or paid services.

Approve specific changes separately if the audit is valuable. For any subsequent implementation, run `pnpm verify`, `pnpm lint` and the relevant browser tests before considering a merge. Check mobile interactions on a physical phone as well.

Reject this evaluation branch if the feedback is too generic or conflicts with the site's intentional aesthetic.
