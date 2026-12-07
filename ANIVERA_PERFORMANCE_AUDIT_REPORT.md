# ANIVERA (PashuRakshak) — Complete Performance, Navigation, Database & GIS Map Audit Report

> **Audit Scope & Execution Note:** This is a read-only, evidence-based technical audit of the ANIVERA / PashuRakshak repository (`PASHURAKSHAK/frontend` and `PASHURAKSHAK/backend`). All findings, file paths, symbol names, query patterns, and failure mechanisms below were directly verified in source files and the four user-provided browser DevTools console captures. Runtime profiling metrics (`EXPLAIN ANALYZE` query timings, live HTTP waterfalls, Core Web Vitals, and production bundle sizes) are marked as *unmeasured / inferred architectural impacts* because terminal command execution (`run_command`) was unavailable in this session and no source code was modified. No `.env` or secret files were opened or read.

---

## 1. Executive Summary

### High-Level Diagnosis
The ANIVERA platform exhibits **3+ second route transitions**, sluggish initial login hydration, heavy database pressure, and repeated MapLibre GL map resets/errors due to **four compounding bottlenecks** across the frontend and backend:

1. **Zero Client-Side Query Reuse & Global Cache Wipes:** `@tanstack/react-query` (`^5.45.0`) is installed in `frontend/package.json` but **never mounted** (`QueryClientProvider` is absent in `frontend/src/App.tsx`). Instead, the app uses a minimal in-memory `Map` (`frontend/src/utils/apiCache.ts`) that is **bypassed by most DAHO/TAHO, Master, Analytics, FW, and Cooperative endpoints** (`adminService.ts`, `masterService.ts`, `analyticsService.ts`, `coopService.ts`, `fwService.ts`) and **globally cleared (`apiCache.invalidate()`) on every mutation**, including 10-minute GeoJSON caches. Every page uses a blocking `if (isLoading) return <Loading />` pattern that unmounts prior UI and waits on uncached network round-trips.
2. **Severe Backend N+1 Query Loops & Debug SQL Logging:** `backend/app/core/config.py` defaults `DEBUG: bool = True`, causing `backend/app/db/session.py` (`echo=settings.DEBUG`) to print every SQL statement to stdout. Simultaneously, core endpoints iterate row-by-row executing 3–10 sequential `await db.execute(...)` / `await db.get(...)` calls per village or entity:
   - `get_campaign_monitoring` (`backend/app/modules/campaigns/service.py`): **8–10 sequential SQL queries per village**.
   - `get_taho_hierarchy` / `get_taho_overview` (`backend/app/modules/administration/taho_service.py`): **3–4 sequential SQL queries per village plus per-VO/FW loops** (~200–240+ queries per request) while also embedding raw `Taluka.boundary_geojson` JSON payloads inside hierarchy and animal filter responses.
   - `get_dashboard_charts` (`backend/app/modules/administration/super_admin_service.py`): joins 6 tables (`districts -> talukas -> villages -> animals -> animal_events -> disease_reports`) into a multi-way Cartesian join before `COUNT(DISTINCT ...)`.
   - `get_vaccination_analytics` (`backend/app/modules/reports/analytics_service.py`): loads raw `AnimalEvent` rows into Python to compute counts and breakdowns instead of using SQL `GROUP BY`.
3. **Un-indexed Raw `JSONB` Polygons, Uncached Synchronous Disk GeoJSON Reads, and MapLibre Instance Destruction:**
   - Polygon boundaries (`Taluka.boundary_geojson`, `Village.boundary_geojson` in `backend/app/modules/models/geography.py`) are stored as unsimplified `JSONB` blobs rather than PostGIS `geometry` columns with `GIST` spatial indexes and `ST_Simplify`.
   - `backend/app/modules/maps/service.py` reads `gujarat_districts.geojson` synchronously from disk via `json.load()` on every request, recalculates polygon centroids in Python per request, and returns full `village.boundary_geojson` inside `GET /api/v1/maps/layers` even though `GoogleMapViewer` only renders point markers.
   - On the frontend, `GujaratStateMap.tsx` puts `setupAllSourcesAndLayers` in the main `new maplibregl.Map(...)` initialization `useEffect` dependency array (`lines 1254–1316`). Because parent views (`AdminStateMapView.tsx`, `DahoMapsView.tsx`, `TahoMapsView.tsx`, `CoopMapsView.tsx`) pass inline callbacks and rebuild `enrichedVillagesGeoJson` on every selection change, clicking a district/taluka/village **destroys and recreates the entire WebGL map**, resetting zoom, firing `Failed to fetch` cancellations against external OSM / `demotiles.maplibre.org` URLs, and causing `TypeError: Cannot read properties of undefined (reading 'getSource')` at `GujaratStateMap.tsx:761`.
4. **Monolithic Frontend Bundle & Duplicate Auth/Sync Startup Waterfalls:** `frontend/src/router.tsx` statically imports all ~70+ views across 7 role portals with zero `React.lazy()` code splitting and no Vite `manualChunks` (`vite.config.ts`). Login sequentially triggers `/auth/staff/login` -> `/sync/grant` -> **duplicate** `fetchProfileAndScope()` calls (`AuthContext.tsx` lines 326 and 348), each running `GET /auth/me` + `GET /rbac/scope` + uncached TAHO taluka fetch, while FastAPI executes CPU-bound Argon2 password verification synchronously on the async event loop (`authentication/service.py:156`).

### Overall Severity Breakdown
| Category | Primary Finding | Severity |
|---|---|---|
| **Navigation & Frontend Rendering** | Zero route code-splitting (`router.tsx`), unused React Query, blocking spinners, SVG `NaN` crash (`LinearCharts.tsx:44`) | **Critical** |
| **Login & Startup Auth Flow** | Sequential `/sync/grant`, double `fetchProfileAndScope` trigger, per-request DB user lookup (`dependencies/auth.py:67`), sync Argon2 on event loop | **High** |
| **Database & API Performance** | Default `echo=True` SQL logging, 200–4,000+ query N+1 loops (`taho_service.py`, `campaigns/service.py`), 6-table Cartesian join, Python-side analytics aggregation | **Critical** |
| **GIS Map Performance & Stability** | MapLibre destroyed & recreated on every selection (`GujaratStateMap.tsx:1314`), DOM markers instead of WebGL layers, uncached GeoJSON/OSM failures (`Failed to fetch`), `getSource` null race (`line 761`), unsimplified raw JSONB boundaries | **Critical** |

---

## 2. Current Architecture Overview

### Frontend Stack (`PASHURAKSHAK/frontend`)
- **Framework & Build:** React `18.3.1`, TypeScript, Vite `5.3.1`, `vite-plugin-pwa` `^0.20.0`, Tailwind CSS.
- **Routing:** `react-router-dom` `6.23.1` (`frontend/src/router.tsx`) covering 7 role trees (`ADMIN`, `DAHO`, `TAHO`, `VO`, `FW`, `COOP`, plus inference/analytics views), wrapped in `BrowserRouter -> LanguageProvider -> AuthProvider -> AppRoutes` (`App.tsx`).
- **State & Caching:**
  - `AuthContext.tsx` holds session, profile, RBAC scope, and district/taluka filter context.
  - `@tanstack/react-query` `^5.45.0` is declared in `package.json`, **but unused**.
  - Custom `apiCache` (`frontend/src/utils/apiCache.ts`) provides a single process-memory `Map` with TTL and in-flight deduplication, wrapped inconsistently via `cachedJsonFetch` in parts of `adminService.ts` and `voService.ts`.
- **Offline Storage & Sync:** Dexie `^4.0.7` (`frontend/src/db/offlineDb.ts` — `PashuRakshakBotadOfflineDB`) stores `queued_events`, `queued_media`, `queued_locations`, and reference snapshots (`cached_villages`, `cached_farmers`, `cached_animals`, `cached_qr_tokens`). Background managers (`useSyncStatus.ts`, `networkSyncManager.ts`, `referenceSyncService.ts`, `locationTrackingService.ts`) handle offline push/pull and GPS heartbeats.
- **Maps & Charts:** `maplibre-gl` `^4.3.2` powers two distinct map components:
  - `GujaratStateMap.tsx` (hierarchical State -> District -> Taluka -> Village choropleth/boundary + pin map for Admin/DAHO/TAHO/Coop).
  - `GoogleMapViewer.tsx` (village dot/status + live Field Worker radar map used by `VoMapsView.tsx` and FW views).
  - Custom inline SVG charts (`frontend/src/components/charts/LinearCharts.tsx`).

### Backend Stack (`PASHURAKSHAK/backend`)
- **Framework & Runtime:** FastAPI (`app/main.py`) on Python async ASGI with SQLAlchemy Async (`create_async_engine` + `asyncpg` in `backend/app/db/session.py`, `pool_size=10`, `max_overflow=20`, `pool_pre_ping=True`).
- **Modular Structure (`backend/app/modules/`):**
  - `authentication`: Argon2/passlib hashing, HMAC-SHA256 stateless JWT + device binding (`core/security.py`).
  - `authorization`: Multi-table RBAC + geographical/dairy/programme scope resolution (`authorization/service.py`) with a process-local 60s dict cache (`_SCOPE_CACHE`).
  - `geography` / `maps`: `District`, `Taluka`, `Village` tables (`models/geography.py`) + `/api/v1/maps/*` (`maps/endpoints.py`, `maps/service.py`) + static GeoJSON assets.
  - `administration`: Super Admin, DAHO, TAHO, and Cooperative portals (`administration/*`).
  - `campaigns`, `animals`, `vaccinations`, `disease_surveillance`, `reports`, `sync`: Core domain APIs, analytics, and offline sync engine.

---

## 3. Navigation and Page Loading Findings

### 3.1 Zero Route-Level Code Splitting & Monolithic Vite Chunking
- **Evidence:** `frontend/src/router.tsx` (lines 1–100+) uses top-level static `import` statements for every page across all 7 roles (e.g., `AdminDashboard`, `InferenceAnalyticsDashboard`, `GujaratStateMap` / `AdminStateMapView`, `DahoCampaignsView`, `TahoAnimalsView`, `CoopMapsView`, QR scanner views pulling `html5-qrcode`, etc.).
- **Evidence:** `frontend/vite.config.ts` configures `VitePWA` (`devOptions: { enabled: true }`) and calls `ensurePngIcon(..., true)` (`force = true` on every startup), but defines **no `build.rollupOptions.output.manualChunks`** for heavy vendor libraries (`maplibre-gl`, `dexie`, `html5-qrcode`, `lucide-react`).
- **Impact:** First load downloads and parses the entire application's JavaScript across all roles at once, increasing main-thread parse/compile overhead. Additionally, enabling Workbox PWA registration in Vite dev (`devOptions.enabled: true`) adds service worker interception overhead during local testing.

### 3.2 React Query Installed (`@tanstack/react-query`) But Completely Unmounted
- **Evidence:** `frontend/package.json` includes `"@tanstack/react-query": "^5.45.0"`, yet `frontend/src/App.tsx` (lines 1–21) wraps only `<BrowserRouter><LanguageProvider><AuthProvider><AppRoutes /></AuthProvider></LanguageProvider></BrowserRouter>` without `<QueryClientProvider>`.
- **Impact:** Navigating back to previously visited routes (`Dashboard -> Animals -> Map -> Dashboard`) provides no `stale-while-revalidate` UX, no window-focus/route-prefetch management, and no scoped query-key invalidation.

### 3.3 Full-Screen Loading Gates & Blocking Waterfalls Inside Views
- **Evidence:**
  - `frontend/src/views/taho/TahoAnimalsView.tsx` (lines 28–45): Calls `Promise.all([adminService.listTahoAnimals(...), adminService.getTahoHierarchy(apiBaseUrl)])` inside `loadData()` — **re-fetching the entire TAHO village hierarchy (including `boundary_geojson`!) on every search keystroke, filter change, or page turn**, with zero search debouncing.
  - `frontend/src/views/vo/VoAnimalsView.tsx`: Fetches unpaginated/fixed `limit=150` without debounced server search.
  - `frontend/src/views/vo/VoMapsView.tsx` (lines 65–85): Calls `await locationTrackingService.getDeviceCoordinates()` **before** completing `loadLayers()` and clearing `isLoading`! Because `locationTrackingService.ts` waits up to `8s` (`enableHighAccuracy: true`) + `15s` fallback (`maximumAge: 0`), GPS latency directly blocks map rendering for up to **23 seconds** (matching the prior user-reported timeout log: `GPS લોકેશન મેળવવામાં સમય સમાપ્ત થઈ ગયો`).
  - `frontend/src/components/common/ProtectedRoute.tsx` (lines 22–40): Renders a full-screen blocker whenever `AuthContext.isLoading` is `true`.
  - `frontend/src/layouts/WebSidebarLayout.tsx`: Mounts `NotificationBell` (polling `/notifications/unread-count` every 30s) and `ReferenceDataStatusChip` (polling Dexie every 60s), while `RoleLayoutWrappers.tsx` mounts `useSyncStatus` (polling Dexie every 20s).

### 3.4 Global Cache Clearing (`apiCache.invalidate()`) & Bypassed Services
- **Evidence:** `frontend/src/utils/apiCache.ts` supports prefix invalidation `invalidate(pattern?: string)`, but:
  - `adminService.ts` (lines 202–204), `voService.ts` (lines 42–44), and `masterService.ts` (lines 35–37) call `apiCache.invalidate()` **with no arguments** inside mutation helpers, wiping the **entire** cache (including 600s GeoJSON layers, master species/programmes, and dashboard aggregates) on any `POST/PUT/PATCH/DELETE`.
  - Worse, major read endpoints completely **bypass `cachedJsonFetch`** and call `authFetch` directly:
    - `adminService.ts` (lines 817–852+): `getDistrictTalukasGeoJson`, `listTahoAnimals`, `listTahoFarmers`, `listTahoVaccinations`, `listTahoCampaigns`, `getDahoAnimals`, `getDahoDistrictOverview`, `listTahoAssignedTalukas`.
    - `masterService.ts`, `analyticsService.ts`, `coopService.ts`, `fwService.ts`: zero reads use `apiCache`.

### 3.5 Verified Chart Crash & Missing i18n Key from DevTools Screenshots
- **Evidence (Screenshots 1 & 2):**
  - `Warning: Received NaN for the 'x' attribute` / `'cx' attribute` and `Error: <path> attribute d: Expected number, "M NaN 151.8 L NaN ..."` originating at `LinearAreaChart` (`frontend/src/components/charts/LinearCharts.tsx:20:3`) called from `InferenceAnalyticsDashboard.tsx:47:78`.
  - **Root Cause (`LinearCharts.tsx:44`):**
    ```ts
    const x = paddingX + (index / (data.length - 1)) * chartWidth;
    ```
    When `data.length === 1` (single time-series point), `data.length - 1 === 0`, yielding `0 / 0 = NaN` for every SVG `x`, `cx`, and Bezier path `d` coordinate.
  - **Evidence (Screenshot 2):** `[i18n] Missing translation key: nav.overview for language gu` (`LanguageContext.tsx:66`) due to an unmapped Gujarati sidebar navigation label.

---

## 4. Login and Initial Data Loading Findings

### 4.1 Duplicate Profile & RBAC Scope Waterfall After Login
Inspecting `frontend/src/services/authService.ts` and `frontend/src/context/AuthContext.tsx` shows an unnecessary 5-request sequential + duplicated startup chain on login:
1. `authService.loginStaff` (`authService.ts:111`) sends `POST /api/v1/auth/staff/login`.
   - Backend `AuthenticationService._issue_token_response` (`backend/app/modules/authentication/service.py:750`) **already calls `get_user_profile_data(user)`** and returns user details in the login payload.
2. `authService.loginStaff` (`authService.ts:158`) then **sequentially awaits** `POST /api/v1/sync/grant`.
3. `authService.persistSession` (`authService.ts:177`) calls `notifyListeners()`, which synchronously triggers the subscription listener in `AuthContext.tsx:326` -> calling `fetchProfileAndScope(newSession)` (**Call #1**).
4. Next line in `AuthContext.tsx:348`, `loginStaff` **explicitly awaits `await fetchProfileAndScope(newSession)` again** (**Call #2**).
5. Each `fetchProfileAndScope` fires `Promise.all([GET /auth/me, GET /rbac/scope])` and for TAHO users additionally triggers uncached `adminService.listTahoAssignedTalukas` (`AuthContext.tsx:142`).

### 4.2 Synchronous CPU-Bound Password Hashing on FastAPI Event Loop
- **Evidence:** `backend/app/modules/authentication/service.py:156` invokes `verify_password(password, user.password_hash)` directly inside `async def authenticate_staff(...)`. `backend/app/core/security.py` uses `passlib` (`CryptContext` with Argon2id/bcrypt).
- **Impact:** Argon2id password verification is intentionally CPU/memory-intensive. Executing it synchronously on the async Uvicorn worker event loop **blocks all concurrent HTTP requests** on that worker for the duration of every login attempt.

### 4.3 Redundant Per-Request DB Lookups in Auth & Cold RBAC Scope Fanout
- **Evidence:**
  - `backend/app/dependencies/auth.py:67`: `get_current_user` executes `await repo.get_user_by_id(user_id)` on the database for **every single authenticated API request**, even though JWT claims carry user identity and `status`/`token_version` rarely change.
  - `backend/app/modules/authorization/service.py:78–84`: When `_SCOPE_CACHE` (a 60s process-local dictionary) misses, `get_user_scope` executes **7 sequential `await self.repo.*` database queries** (role permissions, district assignments, taluka assignments, village assignments, dairy memberships, programme assignments, audit/delegations). Because `_SCOPE_CACHE` is process-local, multi-worker Uvicorn deployments multiply cold misses across workers.

### 4.4 Offline Sync Storage Loops (IndexedDB / Dexie)
- **Evidence:** `frontend/src/services/referenceSyncService.ts` writes synced villages/farmers/animals/QR tokens using **sequential `await offlineDb.<table_name>.put(...)` inside `for` loops** rather than `bulkPut()`.
- **Impact:** Each sequential `put()` creates an individual IndexedDB transaction commit, degrading post-login background sync speed for Field Workers and VOs with hundreds/thousands of assigned animals.
- **Note on `offlineDb.ts`:** Indexes exist on `[userId+id]`, `userId`, `villageId`, `talukaId`, `animalCode`, and `tag12` (`offlineDb.ts:202–214`), which is good, so the primary bottleneck in offline reference caching is transaction batching (`bulkPut`) and backend `get_reference_data` / `get_campaign_monitoring` latency.

---

## 5. Database and API Performance Findings

### 5.1 Production Anti-Pattern: `DEBUG = True` & SQLAlchemy `echo=True`
- **Evidence:** `backend/app/core/config.py:31` sets `DEBUG: bool = True` by default, and `backend/app/db/session.py:15` sets `echo=settings.DEBUG`.
- **Impact:** When endpoints trigger 100–4,000 SQL queries, SQLAlchemy formats and prints every full parameterized SQL statement synchronously to stdout, consuming substantial CPU, I/O, and memory on every request.

### 5.2 Severe N+1 Query Loops in Critical Endpoints (Verified in Code)

| Endpoint / Method | Location | Verified Query Behavior | Scaling Impact |
|---|---|---|---|
| `get_campaign_monitoring` | `backend/app/modules/campaigns/service.py:1927–2060` | Loops `for v_id in villages:` and inside each iteration runs **8–10 sequential `await db.get` / `await db.execute` queries** (Village, Taluka, District, VO assignment, campaign assignment fallback, eligible animal count, vaccinated distinct count, FW assignments, submitted user, verified user). | $N$ villages $\rightarrow$ ~$9N$ queries (e.g., 500 villages $\approx$ **4,500 sequential SQL round-trips**). |
| `get_taho_overview` | `backend/app/modules/administration/taho_service.py:296–342, 439–472` | Loops over every village in the taluka executing **3 sequential SQL queries per village** (total animals, vaccinated animals, pending disease reports) + **1 query per VO/FW**. | 60 villages + 20 staff $\approx$ **200+ sequential queries per dashboard load**. |
| `get_taho_hierarchy` | `backend/app/modules/administration/taho_service.py:563–612` | Loops over every village executing **4 SQL queries per village** AND embeds raw `taluka.boundary_geojson` in the JSON payload. | ~**240+ queries per request** plus multi-hundred-KB GeoJSON payload even when called by `TahoAnimalsView` only for a filter dropdown! |
| `get_overview` (Super Admin) | `backend/app/modules/administration/super_admin_service.py` | Runs ~13 sequential `await self.db.execute(...)` counts/aggregates instead of combining single-table KPIs or running bounded parallel/CTEs. | High cold-load latency on `/admin/overview`. |
| `get_dashboard_charts` (Super Admin) | `backend/app/modules/administration/super_admin_service.py:534–553` | `dist_query` joins **6 tables simultaneously** (`District -> Taluka -> Village -> Animal -> AnimalEvent -> DiseaseReport`) in a single query before `COUNT(DISTINCT ...)`. | Creates a **multi-way Cartesian fanout** ($M_{\text{animals}} \times M_{\text{events}} \times M_{\text{reports}}$ per village) causing heavy temporary hash/sort spill in PostgreSQL. |
| `get_vaccination_analytics` | `backend/app/modules/reports/analytics_service.py:369` | Executes `vax_rows = (await self.db.execute(vax_event_stmt)).fetchall()`, streaming **all matching `AnimalEvent` ORM rows into Python** to build breakdowns in loops. | Memory growth and serialization/iteration cost scaling linearly ($O(N)$) with historical vaccination volume. |
| `get_map_layers` & GeoJSON endpoints | `backend/app/modules/maps/service.py:139, 301, 378` | Returns full `boundaryGeojson` per village inside `/maps/layers` (unneeded by `GoogleMapViewer`), reads `gujarat_districts.geojson` synchronously from disk via `json.load()` on every request, and recalculates polygon centroids in Python on every call. | Repeated synchronous disk I/O blocking the event loop + redundant CPU geometry math + inflated HTTP response payloads. |

### 5.3 Missing Spatial Types, Indexes, & Precomputed Rollups
- **Evidence (`backend/app/modules/models/geography.py`):** `Taluka.boundary_geojson` and `Village.boundary_geojson` are defined as PostgreSQL `JSONB` columns, not PostGIS `Geometry(MultiPolygon, 4326)` with `GIST` spatial indexes or pre-simplified `ST_Simplify` variants (`high`/`medium`/`low` detail per zoom level).
- **Evidence (`animals/models.py`, `vaccinations/models.py`, `disease_surveillance/models.py`):** Aggregation endpoints repeatedly scan and distinct-count across `animals`, `animal_events`, `vaccination_details`, and `disease_reports` for village/taluka/district KPIs on every page visit without pre-aggregated/composite covering indexes or summary rollups for historical trends.

---

## 6. GIS Map Performance and Functional Findings

### 6.1 Root Cause of Map Destruction, Zoom Reset, and `getSource` Errors (`GujaratStateMap.tsx`)
All four DevTools screenshots and the reported map instability trace directly to the React `useEffect` architecture inside `frontend/src/components/maps/GujaratStateMap.tsx`:

1. **Map Destroyed on Every Selection Change (`lines 1254–1316`):**
   - `setupAllSourcesAndLayers` is wrapped in `useCallback` with 12 dependencies (`filteredGeoJson`, `filteredTalukasGeoJson`, `filteredVillagesGeoJson`, `selectedDistrictId`, `selectedTalukaId`, `selectedVillageId`, `effectiveViewLevel`, `isDrawingMode`, `onDistrictSelect`, `onTalukaSelect`, `onVillageSelect`, `applyLayerVisibilities`, `updateLayerStyles`).
   - The main map-creation `useEffect` (`lines 1271–1316`) depends on `[setupAllSourcesAndLayers, isDrawingMode]`, and its cleanup runs:
     ```ts
     return () => {
       mapInstanceRef.current?.remove();
       mapInstanceRef.current = null;
     };
     ```
   - **Result:** Every time `selectedDistrictId`, `selectedTalukaId`, `selectedVillageId`, or an inline parent callback (`onVillageSelect={(vp) => ...}`) changes, React **tears down the entire WebGL context (`map.remove()`) and creates a brand-new `maplibregl.Map` instance**, wiping zoom/pan state, flickering white, and restarting all GeoJSON layers + tile fetches!
2. **Unstable Inline Props & Derived GeoJSON in Every Map View:**
   - `TahoMapsView.tsx` (`lines 181, 219, 805`): `enrichedVillagesGeoJson` depends on `selectedVillage?.village_id` AND passes inline `onVillageSelect={(vp) => setSelectedVillage(vp)}`. Clicking **one village** rebuilds `enrichedVillagesGeoJson` -> recreates `setupAllSourcesAndLayers` -> **destroys and recreates the entire MapLibre map**.
   - `DahoMapsView.tsx` (`lines 609–615`): passes inline `onTalukaSelect` and `onVillageSelect` lambdas directly in JSX.
   - `CoopMapsView.tsx` (`lines 162, 203`) and `AdminStateMapView.tsx` (`line 574`): similarly put `selectedVillage` / `selectedVillageId` inside the GeoJSON `useMemo` dependencies.
3. **`getSource` Race Condition (`Screenshot 3` -> `GujaratStateMap.tsx:761`):**
   - Screenshot 3 captures: `Auto-fetch villages note: TypeError: Cannot read properties of undefined (reading 'getSource')` at `GujaratStateMap.tsx:761`.
   - Inside `handleSwitchLevel` (`lines 735–765`), an async `await adminService.getTalukaVillagesGeoJson(...)` executes while selection/state transitions tear down `mapInstanceRef.current` (or `map` becomes `undefined` / uninitialized), causing `map.getSource('taluka-villages-source')` (`line 744`) to throw and jump to `line 761`.
4. **Hundreds of `TypeError: Failed to fetch` inside `maplibre-gl.js:365` (`Screenshots 1–4`):**
   - `FREE_OSM_STYLE` (`GujaratStateMap.tsx:25–45`) fetches external glyphs from `https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf` and raster tiles from `https://tile.openstreetmap.org/{z}/{x}/{y}.png`.
   - Every map destroy/recreate aborts dozens of in-flight tile & glyph requests, plus rate-limited/blocked external tile hosts emit unhandled `Failed to fetch` errors into DevTools (174+ in Screenshot 1, 111+ in Screenshot 4).
5. **Hundreds of Raw DOM Markers Instead of WebGL Symbol Layers (`lines 450–606`):**
   - `GujaratStateMap.tsx` loops over all 226+ talukas and all village features and calls `new maplibregl.Marker({ element: el })` for each label/badge. Moving hundreds of DOM elements on every pan/zoom frame degrades frame rate compared to native MapLibre GeoJSON `symbol` / `circle` WebGL layers.
6. **Aggressive Auto-Fetch of All 226 Statewide Talukas (`lines 201–211`):**
   - Whenever `!talukasGeoJson || talukasGeoJson.features.length < 50`, `GujaratStateMap` automatically fetches all statewide talukas, even when a TAHO/DAHO/Coop view intentionally scopes to 1 district or 1 taluka.
7. **Village Boundary Payload Bloat for Point-Only `GoogleMapViewer`:**
   - `backend/app/modules/maps/service.py:139` serializes `boundaryGeojson` for every village in `/api/v1/maps/layers`, even though `GoogleMapViewer.tsx` renders only `[village.lng, village.lat]` markers and never consumes polygon coordinates (`VoMapsView` / FW maps). `GoogleMapViewer.tsx` (`lines 410–419`) does guard `fitBounds` with `hasFittedBoundsRef.current`, preventing repeated zoom resets there, though DOM markers (`new maplibregl.Marker`) still rebuild on every `selectedVillage` change (`line 420`).

---

## 7. Root Cause Analysis Table

| Issue | Root Cause | Relevant File | Priority | Recommended Solution |
|---|---|---|---|---|
| **1. Map resets zoom, flickers & leaks WebGL on click** | `setupAllSourcesAndLayers` depends on selection state & inline callbacks, inside `new maplibregl.Map()` `useEffect` whose cleanup calls `map.remove()`. | `frontend/src/components/maps/GujaratStateMap.tsx` (lines 1254–1316); `AdminStateMapView.tsx`, `DahoMapsView.tsx`, `TahoMapsView.tsx`, `CoopMapsView.tsx` | **P0 (Critical)** | Initialize `maplibregl.Map` **once** (`[]` / `[apiBaseUrl]` only); store callbacks in refs; update GeoJSON via `source.setData(...)` and selection styling via `setPaintProperty` / `setFeatureState`. |
| **2. `TypeError: Cannot read properties of undefined (reading 'getSource')`** | Async `handleSwitchLevel` awaits `getTalukaVillagesGeoJson` while parent prop change triggers map unmount/remount or undefined map ref. | `frontend/src/components/maps/GujaratStateMap.tsx` (lines 735–765) | **P0 (Critical)** | Add cancellation/mounted ref guard + `if (!map \|\| !map.isStyleLoaded()) return;` check after async `await` and decouple map lifecycle from selection props. |
| **3. Massive `Failed to fetch` spam in `maplibre-gl.js`** | Rapid map teardown aborts external `tile.openstreetmap.org` & `demotiles.maplibre.org` font requests, and Workbox has no tile/font caching or offline fallback. | `frontend/src/components/maps/GujaratStateMap.tsx` (lines 25–45); `frontend/vite.config.ts` | **P1 (High)** | Keep map instance alive (eliminates abort spam), self-host minimal PBF font glyphs / fallback empty glyph source in `public/`, and cache tiles via Workbox or backend proxy if offline-first is required. |
| **4. 200–4,500 N+1 SQL queries per request** | Synchronous per-village loops calling `db.get` & `db.execute` for hierarchy, counts, assignments, and verification rows. | `backend/app/modules/campaigns/service.py` (lines 1927–2060); `backend/app/modules/administration/taho_service.py` (lines 296–612) | **P0 (Critical)** | Replace per-village loops with batched `GROUP BY village_id` aggregate queries, `selectinload` / `JOIN`s, and `IN (village_ids)` bulk dictionary lookups (reduce 4,500 queries to ~5–6 queries). |
| **5. `DEBUG=True` / `echo=True` SQL stdout logging** | `core/config.py` defaults `DEBUG = True` directly wired to `create_async_engine(..., echo=settings.DEBUG)`. | `backend/app/core/config.py` (line 31); `backend/app/db/session.py` (line 15) | **P0 (Critical)** | Set `SQL_ECHO: bool = False` explicitly separate from `DEBUG`, defaulting `echo=False` unless SQL tracing is explicitly enabled. |
| **6. Route switches feel slow (~3s) & wipe cache** | `@tanstack/react-query` is not mounted; `adminService`, `masterService`, `voService`, `coopService`, `analyticsService` skip cache or wipe all keys via `apiCache.invalidate()`. | `frontend/src/App.tsx`; `frontend/src/utils/apiCache.ts`; `adminService.ts`, `masterService.ts`, `voService.ts`, `analyticsService.ts`, `coopService.ts`, `fwService.ts` | **P0 (Critical)** | Mount `QueryClientProvider` in `App.tsx` with route-specific `staleTime`, `gcTime`, prefix-scoped invalidation (`invalidateQueries({ queryKey: [...] })`), and `keepPreviousData`. |
| **7. TAHO Animals filter reloads full hierarchy GeoJSON** | `TahoAnimalsView` calls `getTahoHierarchy` (including `boundary_geojson`) inside every `loadData()` filter/search/page render without debouncing. | `frontend/src/views/taho/TahoAnimalsView.tsx` (lines 28–45); `backend/app/modules/administration/taho_service.py` (line 612) | **P1 (High)** | Fetch dropdown hierarchy **once** on mount (without polygons via `?include_geometry=false`), debounce search inputs (300ms), and cache animal pages cleanly. |
| **8. `LinearAreaChart` throws SVG `NaN` errors** | `index / (data.length - 1)` divides `0 / 0` when `data.length === 1`. | `frontend/src/components/charts/LinearCharts.tsx` (line 44); `InferenceAnalyticsDashboard.tsx` (line 47) | **P1 (High)** | Guard `const denom = Math.max(data.length - 1, 1);` (or center single point at `width / 2`) before computing coordinates. |
| **9. 6-table Cartesian join & Python-row analytics** | `dist_query` joins 6 tables before `COUNT(DISTINCT)`; `get_vaccination_analytics` fetches every `AnimalEvent` row into Python. | `backend/app/modules/administration/super_admin_service.py` (lines 534–553); `backend/app/modules/reports/analytics_service.py` (line 369) | **P1 (High)** | Split `dist_query` into independent `GROUP BY district_id` subqueries joined on `district_id`; rewrite vaccination analytics using SQL `GROUP BY` / `CASE WHEN` counts. |
| **10. GeoJSON disk reads, unsimplified JSONB, bloated `/maps/layers`** | `maps/service.py` synchronously reads disk `json.load()` per request, recomputes centroids in Python, and embeds village polygons unused by `GoogleMapViewer`. | `backend/app/modules/maps/service.py` (lines 139, 301, 378); `backend/app/modules/models/geography.py` | **P1 (High)** | Cache district GeoJSON + precomputed centroids in memory at startup (`@lru_cache`), strip `boundaryGeojson` from `/maps/layers` unless requested, and store PostGIS `geometry` + simplified geometries + `ETag`/`Cache-Control`. |
| **11. Duplicate login scope waterfall & sync Argon2 blocking** | `loginStaff` awaits `/sync/grant`, triggers `fetchProfileAndScope` twice (`AuthContext.tsx:326` & `348`); backend runs sync `verify_password` on event loop + DB lookup per request. | `frontend/src/context/AuthContext.tsx` (lines 326, 348); `authService.ts` (line 158); `authentication/service.py` (line 156); `dependencies/auth.py` (line 67) | **P1 (High)** | Deduplicate `fetchProfileAndScope` (return profile+scope from login or invoke once), background `/sync/grant` for non-offline web portals, offload `verify_password` via `asyncio.to_thread()`, and add short TTL user cache in `get_current_user` + single JOIN/batch in `get_user_scope`. |
| **12. `VoMapsView` blocked up to 23s by GPS + DOM marker lag** | `VoMapsView.loadLayers` awaits `getDeviceCoordinates()` (8s+15s timeout) before `setIsLoading(false)`; both maps spawn hundreds of DOM `Marker` instances. | `frontend/src/views/vo/VoMapsView.tsx` (lines 65–85); `locationTrackingService.ts`; `GujaratStateMap.tsx` (lines 450–606); `GoogleMapViewer.tsx` | **P1 (High)** | Load map layers and GPS coordinates concurrently (non-blocking GPS pin update), use `maximumAge: 60000` cached GPS first, and migrate static village/taluka pins/labels to MapLibre WebGL `symbol` / `circle` layers. |
| **13. No route code-splitting & sequential Dexie `put()`** | 70+ views statically imported in `router.tsx`; no `manualChunks` in Vite; `referenceSyncService.ts` awaits `put()` per item in loops; Vite regenerates PNGs on every start. | `frontend/src/router.tsx`; `frontend/vite.config.ts`; `frontend/src/services/referenceSyncService.ts`; `i18n` (`LanguageContext.tsx`) | **P2 (Medium)** | Add `React.lazy()` + `Suspense` per role route tree, configure `manualChunks` (`vendor-react`, `vendor-maplibre`, `vendor-offline`), switch Dexie sync writes to `offlineDb.*.bulkPut()`, disable dev PWA overhead unless testing offline, and add missing `nav.overview` Gujarati translation. |

---

## 8. Recommended Optimized Architecture

Keeping strictly within the existing stack (**React + TypeScript + Vite + `@tanstack/react-query` + Dexie + MapLibre GL + FastAPI + SQLAlchemy Async + PostgreSQL/PostGIS**):

```
[Browser / PWA]
  ├── Route Code Splitting (React.lazy per Role & Heavy View: MapLibre, QR, Analytics)
  ├── TanStack QueryClientProvider (staleTime per domain + placeholderData: keepPreviousData)
  │     ├── ['geo', 'districts'|'talukas'|'villages', parentId]  -> staleTime: 30m, ETag
  │     ├── ['master', ...]                                       -> staleTime: 60m
  │     ├── ['dashboard', role, filters]                          -> staleTime: 60s
  │     └── Mutations -> targeted invalidateQueries({ queryKey: [domain] }) ONLY
  ├── Persistent MapLibre Controller (Single Map Instance; Ref-bound callbacks; WebGL Symbol Layers;
  │     source.setData() updates instead of map.remove(); Self-hosted glyphs / cached basemap)
  └── Dexie Offline Sync (bulkPut transactions; non-blocking background GPS + /sync/grant)
          │
          ▼  HTTP/2 + GZip/Brotli + ETag / Cache-Control
[FastAPI Async Workers]
  ├── Non-blocking Auth: asyncio.to_thread(verify_password) + Single-Query RBAC Scope Batching
  ├── Zero N+1 Services: SQL GROUP BY CTEs + WHERE id IN (...) Batch Maps
  ├── Analytics & Dashboards: SQL-native GROUP BY aggregations (no Python row streaming)
  └── In-memory GeoJSON / Topology Cache + PostGIS Geometry + ST_Simplify + GIST Spatial Index
```

---

## 9. Prioritized Improvement Roadmap

### Phase 1: Quick Wins (Immediate Console Fixes & Low-Risk Speedups)
1. **Disable `echo=True` SQL logging** (`backend/app/db/session.py` / `core/config.py`): decouple `SQL_ECHO` from `DEBUG` (`echo=settings.SQL_ECHO` defaulting to `False`).
2. **Fix SVG `NaN` crash** (`frontend/src/components/charts/LinearCharts.tsx:44`): handle `data.length === 1` cleanly (`const denom = data.length > 1 ? data.length - 1 : 1`). Add missing `nav.overview` key in Gujarati i18n dictionary.
3. **Stop global `apiCache.invalidate()` wipes** (`adminService.ts`, `voService.ts`, `masterService.ts`): pass explicit prefix strings (e.g., `apiCache.invalidate('/campaigns')`) until TanStack Query migration completes, and wire `masterService`, `analyticsService`, `coopService`, and missing `adminService` reads into cache.
4. **Decouple GPS from `VoMapsView` loading spinner** (`VoMapsView.tsx`): start map data fetch immediately without awaiting `getDeviceCoordinates()`; render live GPS dot asynchronously when coordinates arrive.
5. **Prevent `TahoAnimalsView` from re-fetching geometry hierarchy on every search/filter** (`TahoAnimalsView.tsx`): load `getTahoHierarchy` once, add 300ms search debounce, and omit polygons from filter dropdown endpoints.

### Phase 2: GIS Map Stability & Render Optimization
1. **Refactor `GujaratStateMap.tsx` to preserve the MapLibre instance:**
   - Initialize `new maplibregl.Map(...)` in a mount-only effect (no selection/callback dependencies in the creation `useEffect`).
   - Store `onDistrictSelect`, `onTalukaSelect`, `onVillageSelect` inside `useRef`s updated cleanly without re-creating sources.
   - Update GeoJSON sources in-place via `map.getSource(...).setData(...)` and update active highlight styles via `map.setPaintProperty(...)` / `setFilter(...)`.
   - Remove unnecessary `selectedVillage` dependencies from `enrichedVillagesGeoJson` `useMemo` hooks in `TahoMapsView.tsx`, `DahoMapsView.tsx`, `CoopMapsView.tsx`, and `AdminStateMapView.tsx`.
   - Guard all async map updates (`handleSwitchLevel`) with `isMountedRef` + `if (!mapInstanceRef.current) return`.
2. **Convert DOM Markers to WebGL MapLibre Layers:** Replace the 226+ taluka and village `new maplibregl.Marker(...)` DOM nodes with MapLibre GeoJSON `symbol` / `circle` layers (`GujaratStateMap.tsx` & `GoogleMapViewer.tsx`).
3. **Fix External Tile/Font Failure Noise & GeoJSON Bloat:**
   - Avoid auto-fetching all 226 statewide talukas when a view explicitly provides a scoped district/taluka subset (`GujaratStateMap.tsx:201–211`).
   - Strip `boundaryGeojson` from `GET /api/v1/maps/layers` (`maps/service.py:139`) or gate behind `?include_geometry=false` (default `false` for point views).
   - Cache `gujarat_districts.geojson` and precomputed centroids in backend process memory at startup (`maps/service.py:301, 378`) + return `Cache-Control` / `ETag` headers; self-host minimal map font PBFs locally in `frontend/public/fonts` so offline/firewalled sessions never throw `Failed to fetch`.

### Phase 3: Backend N+1 Elimination & Query Optimization
1. **Eliminate `get_campaign_monitoring` 9x-per-village N+1 (`campaigns/service.py:1927–2060`):**
   - Fetch all `Village`, `Taluka`, `District` rows via `WHERE id IN (...)`.
   - Fetch eligible animal counts (`GROUP BY village_id`), distinct vaccinated counts (`GROUP BY village_id`), VO assignments (`GROUP BY village_id`), and FW assignments (`GROUP BY village_id`) in 4 bulk aggregate queries instead of per-village loops.
2. **Eliminate `get_taho_overview` & `get_taho_hierarchy` N+1 (`administration/taho_service.py`):**
   - Replace per-village and per-worker queries with single grouped SQL aggregates per `village_id` and `user_id`; add `include_geometry: bool = False` on hierarchy endpoints.
3. **Fix 6-table Cartesian join & Python-side analytics:**
   - Refactor `dist_query` in `super_admin_service.py:534–553` into independent `GROUP BY district_id` CTEs/subqueries joined on `district.id`.
   - Refactor `get_vaccination_analytics` (`analytics_service.py:369`) to use SQL `GROUP BY` / `func.count` / `CASE WHEN` instead of pulling ORM event rows into Python.

### Phase 4: Frontend Navigation, TanStack Query & Startup Flow
1. **Activate `@tanstack/react-query`:** Mount `QueryClientProvider` in `App.tsx`, migrate page data hooks cleanly by portal so navigation switches show cached data instantly (`staleTime` 30s–30m depending on domain, `placeholderData: keepPreviousData`) and mutations invalidate only affected keys.
2. **Code Splitting & Build Tuning (`router.tsx` & `vite.config.ts`):** Lazy-load all role view trees and heavy modals (`React.lazy` + `Suspense`), configure Vite `manualChunks` (`maplibre-gl`, `dexie`, `html5-qrcode`, `react-router-dom`), stop regenerating PNG icons when files already exist (`force = false`), and disable `devOptions.enabled` for PWA unless explicitly testing SW locally.
3. **Streamline Login & Auth:**
   - Remove the duplicate `fetchProfileAndScope` invocation in `AuthContext.tsx` (lines 326 vs 348) and reuse profile fields returned by `/auth/staff/login`.
   - Run `/sync/grant` asynchronously in the background for online web users instead of blocking login completion.
   - Offload `verify_password` in `authentication/service.py:156` via `await asyncio.to_thread(...)`.
   - Batch RBAC scope queries in `authorization/service.py` and add a lightweight short-TTL user-status cache in `dependencies/auth.py` (invalidated on password/role/logout changes).
   - Replace sequential `await offlineDb.*.put(...)` loops with `bulkPut(...)` in `referenceSyncService.ts`.

### Phase 5: Database Schema, PostGIS & Infrastructure Hardening
1. **Adopt PostGIS Geometry + Simplified Layers:** Store `MultiPolygon` `geometry` columns with `GIST` spatial indexes alongside `ST_SimplifyPreserveTopology` levels (`state`, `district`, `taluka`) so map tiles/GeoJSON endpoints drop from megabytes to compact payloads.
2. **Add Targeted Composite Indexes:** Index hot aggregation keys (e.g., `(village_id, status, species_code)` on `animals`; `(village_id, event_type, event_date)` on `animal_events`; `(campaign_id, event_id)` on `vaccination_details`; `(village_id, status)` on `disease_reports`) after verifying query plans via `EXPLAIN ANALYZE`.

---

## 10. Expected Results and Risks

| Change Area | Expected Architectural Impact *(Unmeasured in Runtime)* | Key Risks & Mitigations |
|---|---|---|
| **Eliminate N+1 loops + `echo=False`** | Orders-of-magnitude reduction in SQL round-trips per call (e.g., ~4,500 -> ~6 queries in campaign monitoring; ~240 -> ~5 in TAHO hierarchy) and CPU savings from silenced stdout logging. | **Risk:** Subtle count mismatches in edge cases (null `campaign_id` fallback date filters). **Mitigation:** Side-by-side response diffing against existing endpoints before switchover. |
| **Fix 6-table join + SQL analytics** | Prevents exponential row fanout and avoids OOM/slow loops as vaccination records scale. | **Risk:** Aggregate filtering drift (`ACTIVE` animals vs historical events). **Mitigation:** Unit-test each CTE against sample seeded data. |
| **Persistent MapLibre + WebGL symbols** | Zero zoom resets or WebGL flashes on click; eliminates aborted tile fetches & `getSource` null races; smoother 60fps pan/zoom. | **Risk:** Stale event-handler closures over selected IDs/filters. **Mitigation:** Store interactive callbacks in `useRef` and inspect `features[0].properties` on click events. |
| **TanStack Query + `React.lazy` + Auth dedup** | Instant repeat navigation (stale-while-revalidate), smaller initial JS payload, non-blocking login worker threads, and single-pass RBAC/profile load. | **Risk:** Stale data shown after edits if query keys aren't invalidated accurately. **Mitigation:** Centralize hierarchical query keys (`['taho', 'animals', filters]`, etc.) and invalidate by domain prefix on mutation success. |

---

## 11. Files That Need Modification

### Frontend (`PASHURAKSHAK/frontend/src/` & `vite.config.ts`)
- `frontend/vite.config.ts` (chunk splitting, conditional PNG generation, dev SW flag, font caching rules)
- `frontend/src/App.tsx` (mount `QueryClientProvider`)
- `frontend/src/router.tsx` (convert static imports to `React.lazy` + `Suspense`)
- `frontend/src/context/AuthContext.tsx` & `frontend/src/services/authService.ts` (remove duplicate `fetchProfileAndScope`, background `/sync/grant`)
- `frontend/src/utils/apiCache.ts`, `services/adminService.ts`, `services/voService.ts`, `services/masterService.ts`, `services/analyticsService.ts`, `services/coopService.ts`, `services/fwService.ts` (prefix invalidation / TanStack Query hooks + cache uncached endpoints)
- `frontend/src/components/maps/GujaratStateMap.tsx` & `frontend/src/components/maps/GoogleMapViewer.tsx` (single-init MapLibre lifecycle, ref callbacks, mounted guards, WebGL symbol layers, no blind 226-taluka fetch)
- `frontend/src/views/admin/AdminStateMapView.tsx`, `views/daho/DahoMapsView.tsx`, `views/taho/TahoMapsView.tsx`, `views/coop/CoopMapsView.tsx`, `views/vo/VoMapsView.tsx` (memoized stable callbacks, strip `selectedVillage` from GeoJSON `useMemo`, non-blocking GPS)
- `frontend/src/views/taho/TahoAnimalsView.tsx` & `views/vo/VoAnimalsView.tsx` (decouple hierarchy fetch, add search debounce)
- `frontend/src/components/charts/LinearCharts.tsx` (fix `data.length === 1` `NaN` division-by-zero)
- `frontend/src/i18n/LanguageContext.tsx` / translation dictionaries (add `nav.overview` Gujarati translation)
- `frontend/src/services/referenceSyncService.ts` & `services/locationTrackingService.ts` (`bulkPut()`, `maximumAge` GPS cache)

### Backend (`PASHURAKSHAK/backend/app/`)
- `backend/app/core/config.py` & `backend/app/db/session.py` (separate `SQL_ECHO` from `DEBUG`)
- `backend/app/dependencies/auth.py` & `backend/app/modules/authentication/service.py` (offload `verify_password` via `asyncio.to_thread`, lightweight user cache)
- `backend/app/modules/authorization/service.py` & `repository.py` (combine/parallelize 7 RBAC scope queries)
- `backend/app/modules/campaigns/service.py` (bulk aggregate queries in `get_campaign_monitoring`)
- `backend/app/modules/administration/taho_service.py` (bulk village/staff aggregates in `get_taho_overview` and `get_taho_hierarchy`, optional `include_geometry` flag)
- `backend/app/modules/administration/super_admin_service.py` (split 6-table `dist_query` fanout into CTEs, batch overview KPIs)
- `backend/app/modules/reports/analytics_service.py` (move `get_vaccination_analytics` breakdowns from Python loops to SQL `GROUP BY`)
- `backend/app/modules/maps/service.py` & `models/geography.py` (cache static district GeoJSON & centroids in memory, omit village polygons from point layers, add PostGIS/simplified geometry migration)

---

## 12. Testing and Verification Checklist

Use this checklist after implementing fixes to verify both functional parity and actual runtime improvements:

- [ ] **Console Error Zeroing:** Open `InferenceAnalyticsDashboard` with 0, 1, and multi-point datasets; confirm zero `NaN` SVG errors in `LinearAreaChart` and zero missing `nav.overview` i18n warnings in Gujarati mode.
- [ ] **GIS Map Stability & Selection:** In `AdminStateMapView`, `DahoMapsView`, `TahoMapsView`, and `CoopMapsView`, click districts -> talukas -> villages rapidly and toggle layers; verify in React DevTools Profiler & WebGL context logs that `new maplibregl.Map()` runs **once per page mount**, zoom level is preserved across village selections, and `GujaratStateMap.tsx:761` (`getSource`) never fires.
- [ ] **Offline / External Tile Resilience:** Throttle network or block external tile hosts in DevTools Network tab; verify zero cascading `Failed to fetch` abort floods and working self-hosted glyphs.
- [ ] **Login & Startup Waterfall:** Trace `/auth/staff/login` in DevTools Network tab; confirm `/auth/me` and `/rbac/scope` are called at most once (not twice) and login does not block waiting for `/sync/grant`. Verify concurrent load test against `/auth/staff/login` does not stall unrelated `/api/v1/*` endpoints.
- [ ] **Navigation Speed & Query Caching:** Switch `Dashboard -> Maps -> Animals -> Campaigns -> Dashboard`; confirm instant cached render with background revalidation, and verify mutations (e.g., creating a campaign or animal) do **not** trigger re-fetches of `/maps/layers` or `/master/*`.
- [ ] **Database Query Count & Plan Audit:** Enable temporary SQL query counting in tests on `GET /campaigns/{id}/monitoring`, `GET /taho/overview`, `GET /taho/hierarchy`, `GET /admin/dashboard/charts`, and `GET /reports/vaccinations`; assert constant-bounded query counts ($\le 10$ queries per request regardless of village count) and run `EXPLAIN (ANALYZE, BUFFERS)` on the refactored `dist_query` and campaign queries.
- [ ] **VO Map Startup Time:** Simulate GPS permission denied / indoors timeout in `VoMapsView`; confirm village pins and boundaries render immediately without waiting 23 seconds for GPS fallback timeout.
- [ ] **Bundle & Chunk Audit:** Run Vite production build (`npm run build`) and verify `router.tsx` splits portal chunks and isolates `maplibre-gl` / `html5-qrcode` from the main initial entry bundle.
