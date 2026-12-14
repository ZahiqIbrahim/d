# Bookshelf

Bookshelf is a personal library app. Search Open Library, add books to your shelf, track what you’ve read, and share a read-only view of your collection. Books appear as colored spines on off-white shelves.

## Project structure

| Path | Contents |
| --- | --- |
| `src/` | Express API, authentication, and MongoDB models |
| `frontend/bookshelf-nook-library/` | React frontend with TanStack Start and Vite, tracked as a Git submodule |

## Run locally

You’ll need Git, Node.js 22.18 or later with npm, and a running MongoDB instance. The commands below use PowerShell. On macOS or Linux, use `npm` in place of `npm.cmd`.

### 1. Get both parts

```powershell
git clone --recurse-submodules https://github.com/zahiq-ibrahim/d.git Bookshelf
cd Bookshelf
```

If you already cloned the repository, run `git submodule update --init --recursive` from the project root.

### 2. Start the API

Create a `.env` file in the project root with your own JWT secret and a development database connection.

```dotenv
PORT=3000
MONGODB_URL=mongodb://127.0.0.1:27017/bookshelf
JWT_SECRET=replace-with-a-long-random-secret
APP_URL=http://localhost:8080
```

Install the backend dependencies and start the API from the project root.

```powershell
npm.cmd ci
npm.cmd run dev
```

The API is ready when [its health endpoint](http://localhost:3000/api/v1/health/hello) returns `{"message":"Hello world!"}`.

### 3. Start the frontend

Put the local API URL in `frontend/bookshelf-nook-library/.env.local`.

```dotenv
VITE_API_BASE_URL=http://localhost:3000
```

Open a second terminal at the project root to start the frontend.

```powershell
cd frontend/bookshelf-nook-library
npm.cmd ci
npm.cmd run dev -- --configLoader native --port 8080 --strictPort
```

Open [localhost:8080](http://localhost:8080) and sign up. The API’s local CORS configuration allows this exact frontend origin. If you change the frontend port or hostname, update the allowed origin in [src/app.js](src/app.js).

## Accounts and sharing

- Sign up and log in with your email and password.
- Password recovery uses an emailed one-time code. To enable it, set `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, and `OTP_SECRET` in the backend’s `.env`.
- **Share library** copies a read-only link from the frontend you’re using. Localhost links work on your computer. To share with others, deploy the frontend and API, then copy the link from the deployed frontend.
- For a deployment, set `VITE_API_BASE_URL` to the public API origin and `APP_URL` to the public frontend origin. Allow the frontend origin in the API’s CORS configuration.

## Deploy to Cloudflare Workers and GitHub Pages

Follow the [deployment guide](DEPLOY.md) to run the API directly on Cloudflare Workers using your existing MongoDB database and publish the frontend on GitHub Pages.

## Admin dashboard

Open `/admin` on the frontend to sign in as the configured administrator. The dashboard lists libraries by name and shows total, read, and unread books across all libraries and for each library.

The Worker and legacy Express API use `ADMIN_EMAIL` and the bcrypt `ADMIN_PASSWORD_HASH` for password sign-in. Both use a separate `ADMIN_JWT_SECRET` and issue 30-minute admin sessions. The Worker uses no email-based password resets.

## Checks

Run `npm.cmd test` at the project root to check the Node admin API and Worker routes.
Run the frontend checks from `frontend/bookshelf-nook-library/`.

```powershell
npm.cmd test
npm.cmd run build -- --configLoader native
```
