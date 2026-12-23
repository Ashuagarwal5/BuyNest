# DoorKart Rider

The app for DoorKart's delivery staff: today's deliveries and pickups, the cash they hold, and what they have done.
Android, Expo SDK 58. It talks only to the rider API (`/api/v1/rider`, see `Backend/docs/rider-app.md`).

**Today it only shows.** Riders still record deliveries and pickups in My day (the admin panel) until the app's
actions are built (rider plan, Phase 3).

## Run it on a phone (Expo Go)

1. Copy `.env.example` to `.env.local` and put this computer's LAN IP address in it.
2. Start the backend. The phone and the computer must be on the same Wi-Fi network.
3. In this folder: `npm install`, then `npx expo start --port 8082` (the customer app uses 8081).
4. Scan the QR code with Expo Go. Restart Expo after changing `.env.local`.

Checks: `npm run typecheck` and `npm run lint`. The plain logic is tested by the backend's suite
(`Backend/tests/rider-app-logic.test.ts`, `rider-app-errors.test.ts`, `rider-api-compat.test.ts`), so those files use
relative imports only and never import React Native or a package:
`rider-errors.ts`, `parse.ts`, `rider-parse.ts`, `request-lifecycle.ts`, `today-model.ts`, `expiry.ts`, `api-version.ts`,
`strings.ts`, `types/rider.ts`, `money.ts`, `date.ts`, `links.ts`.

## What is kept on the phone

| Where | What |
|---|---|
| Secure store | The sign-in: token, when it ends, the rider's own name and email |
| AsyncStorage | The theme, and the last email that signed in |
| Memory only | The list, customer names, phones, addresses, pins, notes, cash records and history |

Signing out, or a sign-in the server has ended, takes down every signed-in screen and the data with it. Nothing about a
request or an answer is logged.

## Copied from the customer app (`App/BuyNest`)

Fixes in one app should be checked in the other:

- `scripts/check-cwd-case.js`, `src/services/api/config.ts`, `src/services/api/request-lifecycle.ts`,
  `src/hooks/use-theme.ts`, `src/hooks/use-color-scheme.ts`, `src/features/theme/*`
- UI: `app-text`, `screen`, `section-card`, `empty-state`, `loading-state`, `form-field`, `status-badge`
- Changed here:
  - `client.ts`: a token option, the wait time from `Retry-After`, no app-version header
  - `parse.ts`: times
  - `storage.ts`: settings only
  - `use-api-data.ts`: a failed refresh keeps the list on screen
  - `primary-button`: taller
  - `theme.ts`: strong text is full bold
  - `error-state`, `icon`, `date.ts` (always shop time), `money.ts` (minus sign)
- `rider-errors.ts` replaces the customer app's `api-error.ts`.

The images are the customer app's for now; the rider app gets its own icon before its first build.
