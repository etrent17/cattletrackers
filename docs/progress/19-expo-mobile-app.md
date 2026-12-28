# 19 · Expo iPhone app

| Branch | Phase | Status | Owner | Depends on |
|---|---|---|---|---|
| `feature/expo-mobile-app` | 6 | Not started | | API docs complete |

## Goal
An iPhone app built with Expo (React Native) that talks to the existing Express REST API, so cattle records can be viewed and edited from a phone in the field.

## Background
The backend is complete and tested: Express 5, PostgreSQL, session auth, and 12 route modules (`routes/`) documented in `docs/api.md`. The web UI is vanilla JS and does not port to React Native; the app rebuilds the screens in React. Development and testing happen on a physical iPhone through the Expo Go dev app (QR code, LAN or tunnel); no Mac or Xcode is needed. Builds and App Store submission go through EAS (Expo's cloud build and submit), which handles signing and certificates.

## Decisions needed before starting
- [ ] Auth for mobile: keep cookie-based `express-session` (works with a cookie jar in React Native) or add a token-based flow (cleaner for mobile, matches the "API access" roadmap goal).
- [ ] Which API base URL the app targets during development: a LAN instance via `docker-compose.yml` (server must bind `0.0.0.0`) or the staging deployment behind the Cloudflare Tunnel.
- [ ] Offline support: the web app's service-worker offline mode does not exist on iOS. Options: a simple mutation queue in app storage, or SQLite (e.g. WatermelonDB/expo-sqlite). Decide whether the MVP ships online-only.
- [ ] MVP scope: proposed as login, herd list with search, animal detail, add/edit cow, and dashboard. Everything else follows in later passes.
- [ ] Where the Expo project lives: a `mobile/` directory in this repo (shared CI, one history) or a separate repository.
- [ ] Apple Developer account ($99/year) and App Store listing details (privacy policy URL, screenshots) before any TestFlight or submission step.

## Tasks
### Prerequisites
- [ ] Finish `docs/api.md` against the actual routes (the README lists API documentation as missing); fill gaps the app will hit
- [ ] Decide auth approach above; if tokens, add the API and tests on the server first

### MVP
- [ ] Scaffold the Expo project (TypeScript, `expo-router` or similar) in the chosen location
- [ ] API client with session/token handling and error surfacing
- [ ] Login and first-run screens
- [ ] Dashboard: herd statistics, upcoming calvings, treatments due
- [ ] Cattle list: search and filter by health status
- [ ] Animal detail and add/edit cow
- [ ] Test on a physical iPhone through Expo Go

### Later passes (each its own milestone on this sheet)
- [ ] Calving records, including adding the calf as a new animal
- [ ] Medical records: treatments, vaccinations, vet visits, follow-ups
- [ ] Breeding records and pregnancy checks
- [ ] Weight tracking: history, batch entry, chart, average daily gain
- [ ] Financial records and reports
- [ ] Offline mutation queue (if decided in scope)
- [ ] EAS preview build to TestFlight; real-device testing (backgrounding, cellular)
- [ ] App Store submission: listing, screenshots, privacy answers, export compliance; `eas submit`

## Acceptance
- [ ] A user can sign in on an iPhone and see their herd.
- [ ] A user can add and edit a cow from the phone and see the change in the web app.
- [ ] One user never sees another user's records.
- [ ] The app survives app switching and a flaky connection with a clear error, not a crash.
- [ ] A TestFlight build is installable on the owner's phone (before any App Store step).

## Notes
- Update only this sheet on this branch. The Status column in `docs/roadmap.md` is changed on `main` when the branch is merged.
- No backend behaviour changes for the MVP beyond the auth decision; the app is a pure API client.
- Expo Go covers everything planned here; a development build (EAS dev client) is only needed if a native module outside Expo Go is ever required.
- Rough sizing recorded at planning time: MVP about 1 to 2 weeks of focused work; full parity with the web app about 6 to 10 weeks.

## Progress log
| Date | Who | Note |
|---|---|---|
| 2026-12-28 | | Sheet created. Row 19 (Phase 6: Mobile) added to the roadmap; "a mobile app" removed from Not planned. |