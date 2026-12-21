# CivicPulse — Smart Civic Issue Detection & Resolution Platform (PS04)

Centralized, role-based smart civic platform where citizens report issues in under 60 seconds, a YOLOv8 microservice automatically detects road/water/sanitation issues, duplicates merge into prioritized master tickets, and every role operates against live SLA countdowns with auto-escalation.

## Tech Stack
- **Frontend (`apps/web`)**: React 18, Vite, TypeScript, Tailwind CSS, React Router, TanStack Query, Zustand, React-Leaflet + `leaflet.heat`, Recharts, i18next (EN/HI/MR), PWA (`vite-plugin-pwa`)
- **Backend (`apps/api`)**: Node.js 20, Express, TypeScript, Prisma ORM, PostgreSQL 16 + PostGIS, Redis, Socket.io, node-cron, Multer + `sharp`, Zod, Helmet, pino, OpenAPI/Swagger (`/api/docs`)
- **AI Service (`apps/ai-service`)**: Python 3.11, FastAPI, Ultralytics YOLOv8 (with `MOCK_DETECTOR=true` demo mode), centroid tracker, GPX/CSV/fixed-camera GPS resolver
- **Shared Types (`packages/types`)**: Roles, statuses, categories, severity labels, SLA states, response envelopes

## Quick Start (Docker Compose)
```bash
cp .env.example .env
docker compose up --build
```
Services:
- **Web App**: http://localhost:5173
- **API**: http://localhost:4000/api/v1
- **OpenAPI Docs**: http://localhost:4000/api/docs
- **Health Check**: http://localhost:4000/api/v1/health
- **AI Service**: http://localhost:8000/health
- **MinIO Console**: http://localhost:9001

## Local Development (Without Docker)
1. Start PostgreSQL 16 + PostGIS and Redis, configure `.env`.
2. Install & build shared types:
   ```bash
   npm install
   npm run build:types
   ```
3. API:
   ```bash
   npm run prisma:generate
   npx --workspace=apps/api prisma db push
   npm run prisma:seed
   npm run dev:api
   ```
4. Web:
   ```bash
   npm run dev:web
   ```
5. AI Service:
   ```bash
   cd apps/ai-service
   pip install -r requirements.txt
   MOCK_DETECTOR=true uvicorn main:app --reload --port 8000
   ```

## Demo Credentials (password: `CivicPulse@2026`)
| Role | Portal URL | Email |
|---|---|---|
| ADMIN / Commissioner | `/admin/login` | `admin@civicpulse.test` |
| WARD_OFFICER (Ward 12) | `/ward/login` | `ward1@civicpulse.test` |
| WARD_OFFICER (Ward 07) | `/ward/login` | `ward2@civicpulse.test` |
| ENGINEER (Roads/PWD) | `/engineer/login` | `engineer.roads@civicpulse.test` |
| DEPT_HEAD (Water Supply) | `/department/login` | `head.water@civicpulse.test` |
| FIELD_CREW | `/crew/login` | `crew1@civicpulse.test` |
| CONTRACTOR | `/contractor/login` | `contractor1@civicpulse.test` |
| CITIZEN | `/login` | `citizen1@civicpulse.test` |

*(Mock OTP in dev mode: `123456`.)*

## 5-Step Hackathon Demo Script (PRD §10)
1. **Citizen reports pothole near a school**: Sign in at `/login` (`citizen1@civicpulse.test`), open *Report an issue*, upload a photo, keep pin near *St. Xavier Public School*, describe `"Deep pothole near school gate"`, submit. Observe **High/Critical severity**, **ReviewStateBanner** (*Not yet reviewed — review due in …*), and live **SlaTimer**.
2. **Duplicate merge & priority boost**: Report the same issue within 50 m (or click **Support** in the duplicate suggestion sheet) — ticket merges into the master ticket, `reportCount` increments, and severity/SLA recalculate automatically.
3. **AI waterlogging detection + hybrid leak rule**: Sign in at `/admin/login` → **AI Detection Console**, upload an MP4 video near a water-leak report. `apps/ai-service` posts to `/api/v1/detections`, triggering `isSuspectedLeak=true` and escalating to **CRITICAL** in **Water Supply**.
4. **Ward assign → Crew geofenced repair → Engineer approve → Citizen verify**:
   - `/ward/login`: verify & assign ticket to `crew1` or `Metro Roads Infra`.
   - `/crew/login`: open job, tap *Demo: Simulate On-Site* (or use real GPS within 50 m), upload BEFORE & AFTER photos, tap *Submit Resolved*.
   - `/engineer/login`: inspect with the **BeforeAfterSlider**, add estimate, approve work.
   - `/login`: citizen verifies fix or re-opens within 7 days.
5. **SLA Breach Simulation & Commissioner Analytics**: In `/admin`, click **Demo: Simulate SLA Breach** to force `slaWatcher` auto-escalation (L2/Dept Head) and inspect live trends, department comparison, contractor scorecards, hotspots, and CSV export.

## Tests & Checks
```bash
npm run build        # Builds @civicpulse/types, apps/api, and apps/web (incl. PWA)
npm test             # Runs Vitest unit + Supertest RBAC integration tests (apps/api)
npm run test:e2e     # Runs Playwright smoke tests across all 7 portals (requires running app)
python -m unittest discover -s apps/ai-service/tests -v
```
See `apps/ai-service/README.md` for instructions on fine-tuning YOLOv8 and swapping `models/best.pt`.
