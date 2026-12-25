# Smart Medical Store

A multi-tenant pharmacy-management application with a React interface, local IndexedDB storage, Firebase Authentication/Firestore account infrastructure, and a PWA shell.

## Included modules

- Store registration and approval workflow
- Email/password and Google sign-in, plus password reset
- Store overview and dashboard
- Medicines and inventory batches
- Sales and purchases
- Sales returns and purchase returns
- Customer and supplier directories
- Customer receipts, supplier payments, opening balances and payment ledger
- Expenses, reports and audit logs
- Staff invitations and role-based page permissions
- Backup and restore (including return and payment-ledger records)
- Light, dark and system theme modes
- Responsive app shell and service-worker asset caching

## Requirements

- Node.js 20.19+ or 22.12+
- npm
- VS Code (recommended)

## Local setup (Windows PowerShell)

```powershell
npm install
Copy-Item .env.example .env
```

Fill the Firebase web-app values in `.env`:

```dotenv
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_APP_ID=
```

Then run:

```powershell
npm run dev
```

Open the local URL printed by Vite.

## Verification

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
```

## Local Firebase Emulator Suite (optional)

`firebase.json` is configured with local emulators (Auth `9099`, Firestore `8080`, Hosting `5000`, Emulator UI `4000`) and does **not** touch production Firebase data. To run locally with Firebase CLI installed:

```powershell
npx firebase emulators:start
```

Set `VITE_USE_FIREBASE_EMULATORS=true` in your local `.env.local` (never commit `.env` or `.env.local`) while running `npm run dev`. See `docs/PHASE-0-CHANGES.md` for full Phase 0 details and Dexie migration notes.

## Important architecture and release limitations

- Pharmacy transactions are currently stored in the browser's IndexedDB database.
- The app has an offline-capable shell and local offline data access on the same device after the app and data have been loaded.
- **Automatic Firestore synchronization and cross-device transaction sync are not implemented/enabled.** The sync queue is currently a local contract, not a working sync worker. Do not assume that sales, purchases, stock, returns or payments entered on one device will appear on another device.
- Firestore is currently used for authentication, store membership/approval and settings infrastructure. The local pharmacy transaction database is not automatically mirrored to Firestore.
- Firebase rules and tenant provisioning must be reviewed and emulator-tested before any real deployment.
- Free Firebase/hosting plans have quotas and limits. Do not promise unlimited free operation.
- This source package is not a production deployment. Complete sync implementation, Firestore rules tests, backup/restore drill, browser/device testing and security review before using it for real pharmacy operations.

## Data safety

- Do not delete the browser's IndexedDB data unless a verified backup exists.
- Export a store backup before replacing the application or testing restore.
- Keep `.env` files private. Never include `.env.local` or populated `.env` files in shared ZIPs.
