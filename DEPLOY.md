# Deploy Bookshelf directly to Cloudflare with MongoDB

The direct Worker runs the Bookshelf API and connects to your existing MongoDB. GitHub Pages serves the frontend. Resend delivers one-time sign-in codes for members and the administrator. Existing accounts, library data, colors, and share IDs stay in MongoDB. New books receive colors from a palette.

The Worker uses a Durable Object to reuse its MongoDB connection. Its Cloudflare storage backend is enabled for Workers Free and stores no Bookshelf records. MongoDB must be reachable from Cloudflare and support replica-set transactions for book updates. Use the existing database name and a database user with read/write access, including permission to create the sign-in-code TTL index. Cloudflare's [MongoDB connection guide](https://developers.cloudflare.com/workers/databases/third-party-integrations/mongodb/) explains Atlas connectivity.

## 1. Set Worker secrets

Run these from the Bookshelf repository root. Paste each value at Wrangler's private prompt.

```powershell
npm.cmd ci
npm.cmd test
npx.cmd wrangler login
npx.cmd wrangler deploy
npx.cmd wrangler secret put MONGODB_URL
npx.cmd wrangler secret put RESEND_API_KEY
npx.cmd wrangler secret put RESEND_FROM_EMAIL
npx.cmd wrangler secret put ADMIN_EMAIL
```

- **MONGODB_URL** is the existing MongoDB connection string. If it has no database name or names a different database, run `npx.cmd wrangler secret put MONGODB_DB_NAME` and enter the exact existing name. Using the wrong name can make existing libraries appear missing.
- **RESEND_FROM_EMAIL** is an address on your verified Resend domain. **RESEND_API_KEY** is your send-capable key. See [send email with Resend](https://resend.com/docs/api-reference/emails/send-email).
- **ADMIN_EMAIL** is the email inbox the administrator controls. Admin sign-in works independently of whether that address has a member account.
- JWT_SECRET, OTP_SECRET, and ADMIN_JWT_SECRET are already configured on the staging Worker. For a fresh deployment, generate each independently with `node -p "require('node:crypto').randomBytes(32).toString('hex')"` and set it with Wrangler. The staging Worker uses a new JWT_SECRET, so members sign in again after switching.
- The frontend origin is set in `wrangler.jsonc` as `APP_URL=https://bookletnook.store/`. Change it before deploying if the frontend moves.

Secrets belong in Cloudflare. GitHub Actions variables and frontend .env entries are public configuration.

## 2. Verify the Worker before changing the live site

```powershell
$workerUrl = 'https://bookshelf-api-direct.bookletnook.workers.dev'
Invoke-RestMethod "$workerUrl/api/v1/health/hello"
```

Expect `database: connected` and `auth: email-code`. A successful ping does not identify the database. Compare a known existing public share at `$workerUrl/library/EXISTING_USER_ID`, then use a local build against the Worker to test code delivery and verification for one existing member and the administrator. Check that an existing shelf loads and a test book can be added, edited and removed. Use a test account for writes.

You can verify an admin code from PowerShell before switching the frontend. Set your address and complete the prompts on your own machine.

```powershell
$adminEmail = Read-Host 'Admin email'
$adminRequest = @{email=$adminEmail} | ConvertTo-Json -Compress
Invoke-RestMethod "$workerUrl/api/v1/admin/code" -Method Post -ContentType 'application/json' -Body $adminRequest
$adminCode = Read-Host 'Code received by email'
$adminVerify = @{email=$adminEmail;code=$adminCode} | ConvertTo-Json -Compress
$adminSession = Invoke-RestMethod "$workerUrl/api/v1/admin/verify-code" -Method Post -ContentType 'application/json' -Body $adminVerify
Invoke-RestMethod "$workerUrl/api/v1/admin/stats" -Headers @{Authorization="Bearer $($adminSession.data.token)"}
```

## 3. Publish the frontend and switch GitHub Pages

1. The frontend changes are in your frontend fork. The parent repository's `cloudflare-email-code` branch pins that frontend commit. Keep the old deployment available while you verify the direct Worker.
2. Open **Settings → Secrets and variables → Actions → Variables** in `ZahiqIbrahim/d`. Set **VITE_API_BASE_URL** to the Worker origin without `/api/v1` and **VITE_AUTH_MODE** to `email-code`.
3. Merge the parent repository's `cloudflare-email-code` branch into `main` and check the Pages workflow. If the parent commit was already published, dispatch the workflow manually after changing the variables.
4. Verify that `https://bookletnook.store/login` and `/admin` each show a Send code button and that both methods sign in. Confirm that a bookmarked shared library still works. Backend changes are deployed with `npx.cmd wrangler deploy`.

The code expires after ten minutes and works once. Existing passwords remain in MongoDB for the prior Express deployment. Accounts created using email codes alone have no password for the legacy login route.
