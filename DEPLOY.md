# Deploy Bookshelf with your existing MongoDB

GitHub Pages hosts the frontend. Cloudflare Workers provides the public API URL and forwards requests over HTTPS to your Express server. Express runs on a Node.js host and connects to the same MongoDB database you already use. Existing accounts, password hashes, libraries, book IDs and captions stay in MongoDB.

Cloudflare supports the MongoDB driver, but the existing app also uses native bcrypt and Sharp. Keeping those on Node preserves password verification and cover colors while keeping the Worker within the free plan's [CPU limits](https://developers.cloudflare.com/workers/platform/limits/).

## 1. Prepare your Express server

Use your existing HTTPS Express deployment. If you need a Node host, create a Render Web Service with the Free plan, build command `npm ci`, start command `npm start`, and health check path `/api/v1/health/hello`. Render's free service sleeps after inactivity. If the first request times out while it starts, wait and retry. [Render Free plan](https://render.com/docs/free)

1. Keep your existing `MONGODB_URL` and verify it points to the same database name. If the Node host changes, ensure it can reach your MongoDB instance using your existing network access controls.
2. Keep your existing `JWT_SECRET`, `OTP_SECRET`, Resend settings and any admin credentials. Set `APP_URL` to the full public frontend URL. Use `https://YOUR-GITHUB-ACCOUNT.github.io/d/` for the project site or `https://YOUR-DOMAIN/` for a custom domain.
3. Generate a proxy secret in PowerShell with `node -p "require('node:crypto').randomBytes(32).toString('hex')"`. Store it in the Express host's private environment as `PROXY_SECRET`. You'll enter the same value in Cloudflare. Express uses it to trust the client IP supplied by the Worker for login and password-reset rate limits.
4. Deploy the current Express code to your Node host. Check `https://YOUR-EXPRESS-HOST/api/v1/health/hello` and confirm that an existing account can still open its library.

Keep MongoDB credentials and the proxy secret out of GitHub variables and frontend `VITE_` settings.

## 2. Sign in to Cloudflare and publish the Worker

Run these commands in PowerShell from the repository root. Use Node.js 24.

```powershell
Set-Location D:\projects\books\Bookshelf
git submodule update --init --recursive
npm.cmd ci
npm.cmd test
npx.cmd wrangler login
npx.cmd wrangler whoami
npx.cmd wrangler deploy --dry-run
npx.cmd wrangler deploy
```

Authorize Wrangler in the browser and use Workers Free. Wrangler prints your `workers.dev` URL. If `bookshelf-api` already identifies a different Worker in your account, update `name` in `wrangler.jsonc` before deploying.

```powershell
npx.cmd wrangler secret put API_ORIGIN
npx.cmd wrangler secret put APP_URL
npx.cmd wrangler secret put PROXY_SECRET
```

Enter the HTTPS Express origin for `API_ORIGIN`, such as `https://YOUR-EXPRESS-HOST` without a path. Enter the same public frontend URL as the Express `APP_URL`. Enter the same `PROXY_SECRET` used by Express.

```powershell
$workerUrl = 'https://bookshelf-api.YOUR-SUBDOMAIN.workers.dev'
Invoke-RestMethod "$workerUrl/api/v1/health/hello"
```

Expect `Hello world!`. If it returns an error, check the origin URL, the Node service logs and `npx.cmd wrangler tail`.

## 3. Publish the frontend on GitHub Pages

1. Check `git remote -v` and confirm the repository you want to publish. In this checkout, `origin` is `ZahiqIbrahim/d` and the requested pull source is `upstream` at `zahiq-ibrahim/d`.
2. Under **Settings → Pages → Build and deployment**, select **GitHub Actions** as the source.
3. Under **Settings → Secrets and variables → Actions → Variables**, create the repository variable `VITE_API_BASE_URL` with the Worker's HTTPS origin. The Pages workflow uses that variable at build time.
4. Commit and push the reviewed changes to the publishing repository. Under **Actions**, run **Deploy Bookshelf frontend to GitHub Pages** if it did not already start. The workflow reads the Pages base path when it builds.
5. Test with an existing account. Open its library, verify a shared link, and test a password reset using an inbox you control.

[GitHub Pages usage guidance](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) advises against using Pages for sensitive transactions such as sending passwords.

## 4. Connect your custom domain

1. [Verify the domain in your GitHub account](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/verifying-your-custom-domain-for-github-pages). Add it under the publishing repository's **Settings → Pages → Custom domain**.
2. For a subdomain such as `www`, use a DNS CNAME pointing to `YOUR-GITHUB-ACCOUNT.github.io`. For an apex domain, use GitHub's documented A or ALIAS/ANAME records. Follow the [GitHub Pages DNS instructions](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site).
3. Enable **Enforce HTTPS** when GitHub issues the certificate. Update `APP_URL` on the Express host and in the Worker using `npx.cmd wrangler secret put APP_URL`. Use the new URL such as `https://bookletnook.store/` and keep `VITE_API_BASE_URL` pointing at the Worker.
4. Rerun the Pages workflow, then check a hard refresh, sign-in and a newly generated share link.
