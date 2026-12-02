# GB Electricity Grid Map — Technical Specification & Roadmap

> Workspace rules and GB market domain invariants live in [../GEMINI.md](../GEMINI.md).

## 1. Overview & Goal

Build a live, interactive web map of Great Britain's electricity transmission and generation system inspired by Hazard Watch UK ("Britain's electricity now"), hosted for £0/month on GitHub Pages with expanded station, storage, curtailment, outage, and regional carbon layers.

## 2. Target Repository Layout

```text
uk-grid-map/
├── GEMINI.md
├── docs/SPEC.md
├── .gitignore
├── .github/workflows/deploy.yml
├── data/manual_bmu_overrides.json
├── requirements-dev.txt
├── scripts/
│   ├── build_static.py
│   ├── fetch_grid.py
│   └── utils/settlement.py
└── site/
    ├── index.html
    ├── css/styles.css
    ├── js/
    │   ├── main.js
    │   ├── layers.js
    │   └── panels.js
    ├── static/        (committed once: stations.json, grid_lines.geojson, boundaries.geojson)
    └── data/          (git-ignored: live.json, optional history.json)
```

## 3. Data Sources & Endpoints

### Static Pre-Bake (`scripts/build_static.py` — offline only)
- **Stations & BMUs:** OSUKED Power Station Dictionary (maps Elexon Settlement BMU IDs & NGC BMU IDs to site name, fuel, lat/lon) + UK REPD (installed capacities & newer renewables) + `data/manual_bmu_overrides.json` (for brand-new wind farms/BESS) → `site/static/stations.json`.
- **Transmission Grid & Interconnectors:** OpenStreetMap (Overpass / Geofabrik GB, ODbL): `power=line` and `power=cable` with `voltage` `400000` or `275000`, HVDC links (`frequency=0`, Western Link, Eastern Green Link, cross-border interconnectors), and `construction:power=line`. Simplify geometry (Douglas-Peucker ~`0.001`–`0.002` deg) so `site/static/grid_lines.geojson` stays under ~1–2 MB.
- **Constraint Boundaries & DNO Regions:** Simplified NESO constraint boundary polylines (`B6` Scotland–England, `B4`, `B7a`, `EC5`) and 14 GB DNO region polygons → `site/static/boundaries.geojson`.

### Live Telemetry (`scripts/fetch_grid.py` — public, keyless, Python 3.12 stdlib only)

**Elexon Insights Base URL:** `https://data.elexon.co.uk/bmrs/api/v1`

| Feed | Endpoint |
| :--- | :--- |
| Fuel mix & interconnectors | `GET /generation/outturn/current` |
| Per-unit planned output | `GET /datasets/PN` |
| Live balancing & curtailment | `GET /balancing/acceptances/all` (or `/datasets/BOALF`) |
| Verified metered output (optional backfill) | `GET /datasets/B1610/stream` |
| Live outages | `GET /datasets/REMIT` (active window, latest revision per `mRID`) |
| Grid frequency (60 min) | `GET /datasets/FREQ` (or `/system/frequency`) |
| De-rated margin & warnings | `GET /datasets/LOLPDRM` and `GET /system/warnings` |
| Imbalance price | `GET /balancing/settlement/system-prices/{date}` |

**Additional Public APIs:**
- **NESO boundary flows/limits (B6 etc.) & embedded solar/wind:** `GET https://api.neso.energy/api/3/action/datastore_search`
- **Regional carbon intensity (14 DNO regions):** `GET https://api.carbonintensity.org.uk/regional`

### Target `site/data/live.json` Schema (~100–250 KB at full maturity)
Top-level keys:
- `updated_utc` — ISO-8601 UTC timestamp
- `settlement_date` — `YYYY-MM-DD` in `Europe/London`
- `settlement_period` — integer `1..50` in `Europe/London`
- `system` — frequency, 60-minute trace, de-rated margin, imbalance price, warnings, embedded solar/wind
- `fuel_mix` — generation mix & interconnector flows (preserving negative values for exports/charging/pumping)
- `boundaries` — NESO thermal constraint boundary flows & limits
- `dno_carbon` — 14 GB DNO regional carbon intensity readings
- `stations` — array of `{ id, name, fuel, lat, lon, capacity_mw, mw, fpn_mw, curtailed_mw, capacity_factor, status, outage_mw, outage_reason, outage_end_utc, bmus }`
- `meta` — `{ source_status, unmapped_bmus_over_20mw }`

## 4. Frontend Design

- **Basemap:** MapLibre GL JS over OpenFreeMap dark vector basemap (`https://tiles.openfreemap.org/styles/dark`), centred on Great Britain (`[-2.5, 54.8]`, zoom `5.3`).
- **Toggleable Vector Layers:**
  - 400 kV transmission lines
  - 275 kV transmission lines
  - HVDC links & cross-border interconnectors with directional flow indicators
  - Under-construction transmission corridors
  - Scaled station circles (with curtailment halo, REMIT outage ring, and BESS/PS charge vs. discharge styling)
  - B6 boundary flow/limit callout
  - Optional DNO Carbon Intensity choropleth (off by default)
- **UI Architecture:**
  - **Top status strip:** Grid frequency + 60m sparkline, de-rated margin, system imbalance price, NESO warnings, live timestamp.
  - **Left panel:** Clickable fuel-mix filter bars, interconnectors (imports/exports separated from domestic generation), embedded solar/wind, and layer toggles.
  - **Right station inspector drawer:** Live MW vs. FPN, curtailment delta, per-BMU breakdown table, and REMIT outage text.
  - **Attribution footer:** Elexon BMRS, NESO Open Data, and OpenStreetMap (ODbL).

## 5. Phased Milestones

### Milestone 1 — Skeleton & CI/CD
1. Create `GEMINI.md` and `docs/SPEC.md`.
2. Create `.gitignore` ignoring `site/data/`, Python caches, and local env files.
3. Create `scripts/fetch_grid.py` (Python 3.12 stdlib only) fetching Elexon's `generation/outturn/current` endpoint and writing `site/data/live.json` with a UTC timestamp.
4. Create `site/index.html`, `site/css/styles.css`, and `site/js/main.js` rendering MapLibre GL JS over OpenFreeMap's dark basemap centred on Great Britain (`[-2.5, 54.8]`, zoom `5.3`), with a clean live generation mix overlay panel (separating generation from interconnector imports/exports) that refreshes every 5 minutes and includes an open-data attribution footer (Elexon BMRS, NESO Open Data, OpenStreetMap ODbL).
5. Create `.github/workflows/deploy.yml` for artifact-based GitHub Pages deployment on push to `main`, `workflow_dispatch`, and cron `2,17,32,47 * * * *`.

**Milestone 1 Verification:**
- Run `python scripts/fetch_grid.py` locally and confirm `site/data/live.json` populates cleanly with live GB MW figures.
- Serve `site/` locally (`python -m http.server 8000 --directory site`) and verify in the browser that the map loads centred on Great Britain, displays the live fuel mix panel, and has zero console errors.

### Milestone 2 — Live Stations & Settlement Utilities
- `scripts/utils/settlement.py` (`Europe/London` settlement date/period calculations with 46/48/50-period DST unit tests).
- `scripts/build_static.py` + `requirements-dev.txt` + `data/manual_bmu_overrides.json` joining OSUKED + REPD into `site/static/stations.json`.
- `PN` linear interpolation + `BOALF` acceptance overlay in `scripts/fetch_grid.py` (plus logging unmapped BMUs > 20 MW).
- Scaled station markers (`site/js/layers.js`) and right-hand station inspector drawer (`site/js/panels.js`).

### Milestone 3 — Transmission Network & Interconnectors
- OpenStreetMap 400 kV / 275 kV / HVDC / under-construction extraction and Douglas-Peucker simplification into `site/static/grid_lines.geojson`.
- Zoom-responsive line styling and live interconnector directional flow indicators.

### Milestone 4 — Curtailment, Constraints & Outages
- Wind curtailment (`BOALF` negative bids with `soFlag=true`).
- NESO B6 boundary flows/limits & embedded solar/wind + `site/static/boundaries.geojson`.
- `/datasets/REMIT` active outage badges, rings, and reason text.

### Milestone 5 — System Telemetry, Storage & Carbon Choropleth
- Grid frequency sparkline (`FREQ`), de-rated margin (`LOLPDRM`), NESO 3-step warnings, and imbalance price.
- BESS / pumped-storage charge vs. discharge styling.
- Toggleable 14-region DNO Carbon Intensity choropleth (off by default).

### Milestone 6 — Resilience, History & Polish
- Per-section fallback to the currently published GitHub Pages `live.json` on upstream timeout/5xx.
- Optional rolling 24h `site/data/history.json`.
- Mobile polish and `README.md` operational notes (including GitHub Actions' 60-day scheduled-workflow inactivity pause).
