# Onboarding

A new account must connect a model before the app opens. The "Connect a model" page lists providers, asks for the fields that provider needs, and on Continue creates Chief and opens its chat.

## Sub-features

- `onboard-gate` sends a new account from `/app` to `/onboarding/model`.
- `onboard-providers` lists the providers in the Provider picker.
- `onboard-compatible` connects an OpenAI-compatible server by URL and model id.
- `onboard-continue` stays disabled until the required fields are filled.
- `onboard-done` lands on `/app/<chiefId>` with Chief in the sidebar.

## How to get to it (user POV)

- Sign up, or open `/app` with an account that has no model.
- Open `/onboarding/model` directly.

## Driving it with drive.mjs

Preconditions:

- `$DRIVE login --agent onboarding --no-onboard` has run. It prints `landsOn: .../onboarding/model`.

- **Gate.** `await page.goto("/app")`. URL becomes `/onboarding/model`, `data-rakazo-surface="onboarding"`, heading "Connect a model", "Continue" disabled.
- **Provider list.** `await page.getByRole("combobox", { name: "Provider" }).click()`. Options appear (`page.getByRole("option")`); "OpenAI-compatible" is one of them.
- **Compatible server.** `await page.getByRole("option", { name: "OpenAI-compatible", exact: true }).click()`, then fill `getByLabel("OpenAI-compatible server URL")` with `http://127.0.0.1:9/v1`. Fields "Find models", "Model id", "Advanced", "API key" appear; "Continue" stays disabled.
- **Continue.** Fill `getByLabel("Model id")` with `verify-placeholder`, click "Continue". URL becomes `/app/<id>`, sidebar shows Chief, Chief starts "Working…" and soon shows "Your model provider couldn't be reached."
- **Proof.** `shot` before and after Continue, both schemes.

## Gotchas

- Never pick "ChatGPT subscription", "Claude subscription", or "GitHub Copilot" and continue: they start device sign-in in a real third-party tab.
- Do not enter a real API key. The placeholder port 9 is closed on purpose so no request leaves the machine.
- `login` without `--no-onboard` already runs these steps, so a later onboarding journey on that agent sees `/app`, not the gate.
