# E-Leave Management System

A full-stack leave and attendance management application for organizations. The project uses a Vue 3/Ionic frontend and a NestJS/Fastify backend with MongoDB.

## Features

- Leave applications, balances, approvals, and request history
- Multi-level leave workflows
- Attendance records and QR-based terminal scanning
- Employee, department, division, region, branch, and organization management
- Roles, permissions, notification preferences, reports, and audit logs
- English and Khmer localization
- Light and dark themes
- Web, Android, and iOS builds through Capacitor

## Project structure

```text
e-leave-management/
├── apps/
│   ├── backend/          # NestJS/Fastify API
│   └── frontend/         # Vue 3/Ionic web and mobile app
├── infrastructure/       # Deployment/configuration resources
├── docker-compose.yml    # MongoDB, backend, and frontend services
├── Dockerfile            # Backend container image
├── package.json          # pnpm workspace scripts
└── pnpm-workspace.yaml
```

## Prerequisites

Choose one setup method:

- **Docker setup:** Docker Engine/Desktop with Docker Compose
- **Local setup:** Node.js 20 or newer, pnpm 10.33.0, and MongoDB 8+
- **Android builds:** Android Studio
- **iOS builds:** macOS and Xcode

Enable the required pnpm version:

```bash
corepack enable
corepack prepare pnpm@10.33.0 --activate
pnpm install
```

## Configuration

Create the local environment file from the example:

```bash
cp .env.example .env
```

Set at least `JWT_SECRET` and `SEED_PASSWORD`:

```dotenv
MONGO_URI=mongodb://127.0.0.1:27017/dayleaf?replicaSet=rs0&directConnection=true
JWT_SECRET=replace-with-a-random-secret-that-is-at-least-32-characters
SEED_PASSWORD=replace-with-a-password-at-least-12-characters
ORIGINS=http://localhost:5173,capacitor://localhost,https://localhost
DEMO=false
PLATFORM_ADMIN_EMAILS=admin@example.test
```

| Variable | Required | Purpose |
| --- | --- | --- |
| `MONGO_URI` | Yes | MongoDB connection URI. Docker Compose overrides this for the backend service. |
| `JWT_SECRET` | Yes | Signs access and refresh tokens. It must contain at least 32 characters. |
| `SEED_PASSWORD` | For seeding | Password assigned to every seeded demo account. It must contain at least 12 characters. |
| `ORIGINS` | Yes | Comma-separated CORS origins. |
| `PLATFORM_ADMIN_EMAILS` | No | Comma-separated emails with platform-administration access. |
| `DEMO` | No | Enables demo behavior in the backend. Keep this `false` in production. |
| `PORT` | No | Backend port; defaults to `3000`. |
| `BIND` | No | Backend bind address; defaults to `127.0.0.1`. |
| `VITE_API_URL` | No | Complete frontend API URL for an external or native build. |
| `VITE_DEMO` | No | Set to `true` to show the frontend demo-role controls. |
| `API_PROXY_TARGET` | No | Vite API proxy target; defaults to `http://127.0.0.1:3000`. |

Never commit `.env` or production credentials.

## Run with Docker Compose

The recommended complete setup starts MongoDB, the backend, and the frontend:

```bash
docker compose up --build
```

Available services:

| Service | Address |
| --- | --- |
| Frontend | http://localhost:5173 |
| Backend | http://localhost:3000 |
| Swagger API docs | http://localhost:3000/api/docs |
| MongoDB | `127.0.0.1:27017` |

Seed demo data while the Docker MongoDB service is running:

```bash
pnpm seed
```

Stop the application:

```bash
docker compose down
```

Reset all local application data, including the MongoDB volume:

```bash
docker compose down -v
```

## Run locally

Start only MongoDB and let Docker initialize its `rs0` replica set:

```bash
docker compose up -d mongo
```

Start both applications from the repository root:

```bash
pnpm dev
```

The frontend is served at http://localhost:5173 and proxies `/api` to `http://127.0.0.1:3000` by default.

Run a package separately when needed:

```bash
pnpm --filter backend dev
pnpm --filter frontend dev
```

Seed or reset demo data locally:

```bash
pnpm seed
```

The seed command is development-only. It refuses to run when `NODE_ENV=production`.

## Sign in and demo accounts

After seeding, open http://localhost:5173 and sign in with an account email and the value configured in `SEED_PASSWORD`.

Example accounts:

| Email | Role |
| --- | --- |
| `dara@example.test` | Employee |
| `sok@example.test` | Unit Manager |
| `vannak@example.test` | Department Head |
| `chea@example.test` | Division Head |
| `nary@example.test` | HR Officer |
| `lina@example.test` | HR Manager |
| `ceo@example.test` | CEO |
| `admin@example.test` | System Administrator |
| `rithy@example.test` | Auditor |

Set `DEMO=true` and `VITE_DEMO=true` only in development to use demo-role switching. Do not enable demo authentication in production.

## Using the application

1. Sign in with a seeded account or an account created in the employee directory.
2. Open **Dashboard** to view balances, requests, attendance, and notifications.
3. Submit leave requests and attach supporting files when required.
4. Approvers open their inbox and approve or reject pending requests.
5. Administrators configure policies, roles, permissions, employees, locations, and organizations.
6. Use the Settings page to change language and theme.
7. Features are shown according to the signed-in user's role rights.

The backend health endpoints are:

- `GET /health` - basic process health
- `GET /ready` - verifies MongoDB replica-set readiness
- `GET /api/docs` - Swagger documentation

## Build

Build every workspace package:

```bash
pnpm build
```

Build one package:

```bash
pnpm --filter backend build
pnpm --filter frontend build
```

The web build is written to `apps/frontend/dist`.

## Tests and linting

Run all workspace tests:

```bash
pnpm test
```

Run package-specific tests:

```bash
pnpm --filter backend test
pnpm --filter frontend test
```

Run lint and formatting checks:

```bash
pnpm lint
```

Format source files:

```bash
pnpm format
```

End-to-end tests require the frontend and backend to be running:

```bash
pnpm e2e
```

Use another running preview URL when needed:

```bash
PREVIEW_URL=http://localhost:5173 pnpm e2e
```

## Android

Build the web assets and synchronize the Android project:

```bash
pnpm build:android:simulator
```

Open it in Android Studio:

```bash
cd apps/frontend
npx cap open android
```

The Android emulator uses `10.0.2.2:3000` to reach the backend host. The simulator URL is configured in `apps/frontend/.env.android-simulator`.

## iOS

Build the web assets and synchronize the iOS project:

```bash
pnpm build:ios:simulator
```

Open it in Xcode:

```bash
cd apps/frontend
npx cap open ios
```

The iOS simulator uses `localhost:3000` for the backend. The simulator URL is configured in `apps/frontend/.env.ios-simulator`.

## Troubleshooting

**Backend exits with `Set JWT_SECRET`:**

- Ensure `JWT_SECRET` is set in `.env`.
- Use a value of at least 32 characters.

**MongoDB connection fails:**

- Confirm MongoDB is running with a replica set.
- For local development, run `docker compose up -d mongo`.
- Use the Docker URI `mongodb://mongo:27017/dayleaf?replicaSet=rs0` inside containers.

**Frontend cannot reach the API:**

- Confirm the backend is running at http://localhost:3000.
- Confirm `API_PROXY_TARGET` points to the backend.
- For a custom frontend build, set `VITE_API_URL` to the complete URL ending in `/api/v1`.

**Ports are already in use:**

Stop any process using ports `3000`, `5173`, or `27017`, or change the host mappings in `docker-compose.yml`.

**Seed command rejects the password:**

- Set `SEED_PASSWORD` in `.env`.
- Use at least 12 characters.
- Do not run seeding with `NODE_ENV=production`.
