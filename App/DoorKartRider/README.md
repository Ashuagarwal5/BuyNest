# DoorKart Rider

The app for DoorKart's delivery staff: today's deliveries and pickups, recording each one (Start, Delivered, Couldn't
deliver, Picked up, Couldn't pick up), the cash they hold, and what they have done.
Android, Expo SDK 58. It talks only to the rider API (`/api/v1/rider`, see `Backend/docs/rider-app.md`).

With a server older than `api.version` 3 it only shows work, and points the rider to My day (the admin panel).

## At the door

"Delivered" shows only the steps an order needs (`src/features/record/door-model.ts`): the customer's delivery code,
the look at open-box items, the cash, and one last look.

- **The code** works only online. It is never kept on the phone, and the app never receives it: the customer reads it out.
- **Without signal or an account,** the shop confirms by phone. With signal, "Check again" (or returning to the app)
  shows it. Without signal, the shop records the delivery and its cash itself.
- **Optional codes** can be skipped; required ones cannot.
- **Refused open-box items** are recorded with a reason and no cash, and the shop checks the goods.

## Unfinished updates

What a rider records is an "update" (`src/features/operations`). Its rules:

- **Saved first, then sent.** If the phone cannot save it, nothing is sent.
- **Repeats are identical:** the same request key, attempt key and body, built from the saved record alone. The server
  recognises them, so cash is never recorded twice.
- **No answer is not a no.** The update waits as "Waiting for confirmation". The app repeats it after about 2 s, 10 s,
  30 s, 2 min and 5 min while it is open and online, and checks once when the signal returns or the app is opened.
- **Money is never asked for twice:** while an update with cash is unfinished, its task says "Do not collect again".
- **Without signal** an update can be saved as not sent. Only the rider sends it, after the app has checked that the
  task is unchanged.
- **Refused with cash** ("Needs the shop"): "Send to the shop" puts it in the admin panel. It leaves the phone only when
  the shop closes it, or when the server says it was recorded after all.
- **Each update belongs to one rider.** Signing out keeps it; another rider on the phone sees only a number.
- **At most 20 per rider,** and none is removed to make room. Time removes only a reminder without cash that was never
  sent, after 7 days.
- **If the phone's storage cannot be read,** nothing new can be recorded in the app and nothing is deleted.

Uninstalling the app, or clearing its data, deletes unfinished updates. Finish them first.

## Run it on a phone (Expo Go)

1. Copy `.env.example` to `.env.local` and put this computer's LAN IP address in it.
2. Start the backend. The phone and the computer must be on the same Wi-Fi network.
3. In this folder: `npm install`, then `npx expo start --port 8082` (the customer app uses 8081).
4. Scan the QR code with Expo Go. Restart Expo after changing `.env.local`.

Checks: `npm run typecheck` and `npm run lint`. The plain logic is tested by the backend's suite
(`Backend/tests/rider-app-*.test.ts`, `rider-api-compat.test.ts`), so those files use relative imports only and never
import React Native or a package:
`rider-errors.ts`, `parse.ts`, `rider-parse.ts`, `request-lifecycle.ts`, `today-model.ts`, `expiry.ts`, `api-version.ts`,
`strings.ts`, `types/rider.ts`, `money.ts`, `date.ts`, `links.ts`, `request-id.ts`, `record-model.ts`, `door-model.ts`, and in
`features/operations`: `operation-model.ts`, `operation-store-protocol.ts`, `operation-sender.ts`, `applied-tasks.ts`,
`pending-text.ts`.

## What is kept on the phone

| Where | What |
|---|---|
| Secure store | The sign-in: token, when it ends, the rider's own name and email |
| Secure store | Unfinished updates: request and attempt key, task, order or return number, amount, reason, receipt number, note; no customer names, phones or addresses |
| AsyncStorage | The theme, and the last email that signed in |
| Memory only | The list, customer names, phones, addresses, pins, notes, cash records and history |

Signing out, or a sign-in the server has ended, takes down every signed-in screen and the data with it. Unfinished
updates stay, under the rider's id. Nothing about a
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
