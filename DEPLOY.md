# Deploy Bookshelf on Cloudflare Workers with MongoDB

GitHub Pages serves the frontend. The Cloudflare Worker handles the API and connects directly to the existing MongoDB. Workers Free includes SQLite-backed Durable Objects. Bookshelf uses one Durable Object to pool MongoDB connections and verify the existing bcrypt password hashes. The Durable Object's SQLite storage does not contain any Bookshelf records. [MongoDB connections](https://developers.cloudflare.com/workers/databases/third-party-integrations/mongodb/) · [Durable Object limits](https://developers.cloudflare.com/durable-objects/platform/limits/)

Existing accounts, library data, cover colors and share IDs stay in MongoDB. The Worker samples Open Library covers to choose a spine color and uses a preset color if a cover is unavailable. Older books with preset colors refresh in small batches when their shelves load. The Worker supports password sign-in and signup. Email delivery, OTP sign-in and email-based password resets are disabled. Keep access to the configured admin password.

## 1. Deploy and configure the Worker

Run from the Bookshelf repository root in PowerShell.

```powershell
npm.cmd ci
npm.cmd test
npx.cmd wrangler login
npx.cmd wrangler deploy
```

The current Worker is `bookshelf-api-direct` and the following values are already configured. When setting up a fresh Worker, use `npx.cmd wrangler secret put VARIABLE_NAME` for each value and paste it at the prompt.

| Variable | Value |
| --- | --- |
| `MONGODB_URL` | Existing MongoDB connection string. The database user needs read/write access, and the cluster must support replica-set transactions. |
| `MONGODB_DB_NAME` | Existing database name, if the connection string does not already select it. |
| `ADMIN_EMAIL` | The administrator's email address. |
| `ADMIN_PASSWORD_HASH` | The bcrypt hash of the administrator's password. |
| `JWT_SECRET` and `ADMIN_JWT_SECRET` | Two different signing secrets of at least 32 characters each. Generate each with `node -p "require('node:crypto').randomBytes(32).toString('hex')"`. |

The public frontend origin is set in `wrangler.jsonc` as `APP_URL=https://bookletnook.store/`. Keep the database URI, password hash and signing secrets out of Git and GitHub Actions variables.

## 2. Verify the API

```powershell
$workerUrl = 'https://bookshelf-api-direct.bookletnook.workers.dev'
Invoke-RestMethod "$workerUrl/api/v1/health/hello"
```

Expect `database: connected` and `auth: password`. Compare a known shelf at `$workerUrl/library/EXISTING_USER_ID` to confirm you selected the correct MongoDB database. Use existing member and admin credentials to test sign-in. Admin sessions last 30 minutes.

## 3. Configure GitHub Pages

Set the repository variable `VITE_API_BASE_URL` to the Worker origin without `/api/v1` and `VITE_AUTH_MODE` to `worker-password`. Run the Pages workflow after changing either value. That mode hides the email-based password-reset link and redirects old reset links to sign-in.

Verify that `https://bookletnook.store/login` and `/admin` sign in with a password and that an existing shared shelf still opens. Deploy subsequent Worker updates with `npx.cmd wrangler deploy`. Use the Pages workflow for frontend updates.
