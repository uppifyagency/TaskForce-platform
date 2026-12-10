# Theme and Delera branding

The product presents itself as Delera: the name in the tab title and copy, the Delera logo, the Sora and JetBrains Mono fonts, the Delera palette in light and dark, gradient call-to-action buttons, and soft background glows. The user picks System, Light, or Dark in settings.

## Sub-features

- `brand-name` shows "Delera" in the tab title, the logo's accessible name, and visible copy, with no leftover "Rakazo" a user can see.
- `brand-logo` shows the Delera mark and wordmark on auth pages and in the sidebar.
- `brand-palette` renders the light and dark colors from `branding/delera/theme/theme.json`.
- `brand-gradients` gives primary buttons the `--delera-cta` gradient and auth and main surfaces the glow background.
- `brand-fonts` renders text in Sora.
- `theme-appearance` switches System, Light, and Dark from General settings and keeps the choice after reload.
- `theme-bot-style` switches Bot style between Original and Delera.
- `brand-favicon` serves the Delera favicon and app icons.

## How to get to it (user POV)

- Any page; auth pages and `/app` show the most branding.
- Settings, General, "Appearance" and "Bot style" groups.
- The operating system's light or dark setting while Appearance is System.

## Driving it with drive.mjs

Preconditions:

- A fresh account from `$DRIVE login --agent theme`.

- **Both schemes.** `$DRIVE shot --agent theme --url /app --scheme both --name app`, and the same for `/sign-in` (signed out agent), `/onboarding/model` (`--no-onboard` agent), `/app?settings=general`, `/app/board`, `/app?integrations`. Each pair differs in background and text colors; nothing stays light in dark mode or the reverse.
- **Name and title.** In a journey, `await expect(page).toHaveTitle("Delera")` and `await expect(page.getByRole("img", { name: "Delera" }).first()).toBeVisible()`. Search the aria files for "Rakazo": `grep -il rakazo "$VERIFY_EVIDENCE_DIR"/theme/*.aria.txt` should print nothing.
- **Palette.** `await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--primary").trim()))` equals the scheme's `primary` in `theme.json`.
- **Gradient.** On `/onboarding/model` or a primary button, the computed `background-image` contains `linear-gradient`.
- **Font.** `getComputedStyle(document.body).fontFamily` starts with `Sora`, and `document.fonts.check("16px Sora")` is true.
- **Appearance setting.** Run without `--scheme`. Open `/app?settings=general`, click `getByRole("group", { name: "Appearance" }).getByRole("button", { name: "Dark" })`. `html` gets `data-theme="dark"`; reload keeps it. Then "Light", then "System" (follows the emulated light scheme).
- **Bot style.** Click `getByRole("group", { name: "Bot style" }).getByRole("button", { name: "Delera" })`. Chief's avatar changes in the sidebar and header; shot both styles.
- **Favicon.** `await page.request.get("/favicon.png")` returns 200 with an image; compare it visually with `branding/delera/logo/delera-icon.svg`.
- **Proof.** Paired light and dark shots for every screen claimed, plus the computed values the journey asserted.

## Gotchas

- `--scheme` pins the `rakazo.uiAppearance` local-storage key. Never pass it in the Appearance journey, or the pin overrides the click on the next navigation.
- The served theme is re-read per request from `RAKAZO_THEME`. If colors look like stock Rakazo (ink on white, no gradients), run doctor: its `theme` check fails when the Delera stylesheet is not served.
- The marketing site (`apps/www`) and emails are out of scope for this skill.
- Internal identifiers keep the Rakazo name (`data-rakazo-*`, `rakazo.uiAppearance`, package names). Only user-visible text and images count as branding defects.
