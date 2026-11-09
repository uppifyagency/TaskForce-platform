# Auth

A visitor creates an account with name, email, and password, signs in and out, and is sent to sign-in when opening the app signed out. Locally, sign-up needs no email verification and password reset is off.

## Sub-features

- `auth-signup` creates an account through the form and lands on `/onboarding/model`.
- `auth-signup-errors` rejects a short password, a used email, and offers a fix for a mistyped email domain.
- `auth-signin` signs in an existing account through the form.
- `auth-signin-errors` shows an error for a wrong password without revealing whether the email exists.
- `auth-signout` signs out from the account menu and lands on sign-in.
- `auth-redirect` sends a signed-out visitor from `/app` to `/sign-in`.
- `auth-forgot` shows the reset form at `/forgot-password`.
- `auth-not-found` shows the 404 page for an unknown path.

## How to get to it (user POV)

- Open `/sign-up` or `/sign-in`, or follow the "Sign up" and "Sign in" links between them.
- Open any `/app` URL while signed out.
- Open `/forgot-password` directly. The "Forgot password?" link on sign-in shows only when the deployment enables password reset.
- Account menu (`data-testid="user-menu-trigger"`), then sign out.

## Driving it with drive.mjs

Preconditions:

- Doctor passes.
- Do not run `login` for this agent before the signed-out steps: a `run` without a session is signed out.

- **Signed-out redirect.** `await page.goto("/app")`. URL becomes `/sign-in`, heading "Sign in", `img "Delera"` above it.
- **Sign up through the form.** `await page.goto("/sign-up")`, then fill `getByRole("textbox", { name: "Name" })`, `getByRole("textbox", { name: "Email" })` with a unique `verify-auth-<stamp>@example.test`, `getByRole("textbox", { name: "Password" })`, click `getByRole("button", { name: "Create account" })`. URL becomes `/onboarding/model` with heading "Connect a model".
- **Used email.** Repeat sign-up with the same email in a new journey. An error appears and the URL stays `/sign-up`.
- **Mistyped domain.** Sign up with `x@gmial.com`. A button "x@gmail.com" offers the fix, and no account is created until it is accepted (see `apps/web/e2e/auth-lifecycle.spec.ts`).
- **Sign out.** After `$DRIVE login --agent auth`, open `/app`, click `getByTestId("user-menu-trigger")`, then the sign-out item. URL becomes `/sign-in`; `/app` redirects again.
- **Sign in.** `account` in the journey holds the fresh password. Fill Email and Password on `/sign-in`, click "Sign in". URL becomes `/app/<botId>` (or `/onboarding/model` for a `--no-onboard` account).
- **Wrong password.** Same with a wrong password. An error shows and the URL stays `/sign-in`.
- **Forgot password.** `await page.goto("/forgot-password")`. Heading "Reset your password", Email field, "Send reset link", "Back to sign in".
- **404.** `await page.goto("/nope")`. `data-rakazo-surface="not-found"`, heading "Page not found", link "Go home".
- **Proof.** `shot` each auth surface with `--scheme both`; the Delera logo and the glass card are part of the claim.

## Gotchas

- `/api/auth/capabilities` reports `passwordReset: false` locally, so "Forgot password?" is hidden on sign-in and the reset email is never sent. Verify the form renders; do not report the missing link as a defect without checking that capability.
- Sign-up through the API (`login`) skips the form. Use the form when the form is what you are testing.
- The sign-up and sign-in pages render blank until the session and capabilities load; `shot` waits for `data-rakazo-surface`, a hand-written journey should too.
- Better Auth rate-limits credential endpoints per IP. Many failed sign-ins in a burst can return 429; space them out and report 429 only if it appears at a normal pace.
