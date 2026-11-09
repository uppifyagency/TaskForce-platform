# Delera web verification map

This directory is the maintained source for verifying what a user can do in the Delera web app. Read the index, then use the matching feature file as the recipe. `../SKILL.md` owns launch, doctor, the `drive.mjs` commands, evidence, and cleanup.

## Baseline preconditions

- The dev stack runs from this checkout on branch `delera`, and `$DRIVE doctor` exits 0.
- `VERIFY_EVIDENCE_DIR` names one directory for the whole test round, outside the repo.
- Each agent has its own `--agent` name and, unless its file says otherwise, its own fresh account from `$DRIVE login --agent <name>`.
- Only the agent whose feature needs a working model holds the shared account (`login --shared`). The helper refuses a second holder.

## Driving conventions

- `$DRIVE` means `.claude/skills/verify/scripts/drive.mjs` (executable), run from the repo root.
- Each bullet's code is a journey step: put the steps in a journey module under `$VERIFY_EVIDENCE_DIR/<agent>/journeys/` and run it with `$DRIVE run`.
- Prefer roles and accessible names copied from a captured `.aria.txt`, then the `data-testid` handles named in the feature file.
- Use `--scheme both` (for `shot`) or two `run` calls with `--scheme light` and `--scheme dark` whenever the claim is visual.
- Do not mutate anything on the shared account except what `chat.md` allows.

## Proof and skip reporting

- Proof is a screenshot plus its `.aria.txt` for the action and for the resulting state, and a clean `events.jsonl`, or the events listed in the report.
- Mutations are proven from a second view: reload, or reopen from another entry point.
- Report each defect with the feature file, sub-feature ID, agent, account kind (fresh or shared), steps, expected, observed, and evidence paths.
- Report an unreachable path as unverified with the command tried and the unmet precondition. Do not report a skipped entry point as verified through another.

## Feature entry contract

Each feature file starts with an H1 and one paragraph on the user-visible behavior, then four H2s in order: `Sub-features` (short IDs, one line each), `How to get to it (user POV)`, `Driving it with drive.mjs` (starts with `Preconditions:`, then labeled bullets pairing a user action, its journey code, and the observable result), and `Gotchas`.

## Features

- [Auth](./auth.md) covers sign-up, sign-in, sign-out, forgot password, and signed-out redirects.
- [Onboarding](./onboarding.md) covers the "Connect a model" step a new account must pass.
- [Chat with a bot](./chat.md) covers the composer, a real reply from Chief, and the failed-run state.
- [Create bots, groups, and spaces](./create.md) covers the Create menu.
- [Settings](./settings.md) covers the settings dialog, its sections, and the Models page.
- [Board, artifacts, and pages](./board-artifacts-pages.md) covers the ticket board, the Artifacts list, and a bot's Pages tab.
- [Integrations](./integrations.md) covers the "Connect apps" catalog up to, not through, a third-party sign-in.
- [Theme and Delera branding](./theme-branding.md) covers light and dark, the Appearance setting, logo, name, fonts, and gradients.
