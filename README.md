# GB Electricity Grid Map

A live, interactive map of Great Britain's electricity transmission network, power stations, interconnectors, wind curtailment, REMIT outages, constraint boundaries, and regional carbon intensity — hosted for **£0/month** on GitHub Pages using 100% keyless open data.

## Features

- **Live System Telemetry Strip:** Grid frequency (`Hz`) with a 60-minute sparkline, near-term De-rated Margin (`LOLPDRM`), System Imbalance Price (`£/MWh`), GB average carbon intensity, and NESO 3-step margin/capacity warning status.
- **Per-Station Live Output (`PN` + `BOALF`):** Linearly interpolates Elexon Physical Notifications (`PN`) at current UTC time and overlays active Bid-Offer Acceptances (`BOALF`, highest `acceptanceNumber` wins on overlapping segments) rather than relying on lagged `B1610` metering. Includes a right-hand station inspector drawer with per-BMU tables.
- **GB Transmission Network & Directional Interconnectors:** Pre-baked, Douglas-Peucker simplified OpenStreetMap (ODbL) 400 kV, 275 kV, domestic HVDC (Western Link, Caithness–Moray, Shetland), under-construction corridors, and all 10 cross-border HVDC interconnectors with live signed import/export directional arrows and offshore MW badges.
- **Curtailment, Constraints & REMIT Outages:** Highlights wind farms curtailed for thermal constraints (`BOALF` `soFlag=true`), overlays NESO thermal constraint boundaries (`B6` Scotland–England, `B4`, `B7a`, `EC5`) and embedded solar/wind forecasts, and displays active Elexon REMIT unit outages (latest revision per `mRID`).
- **Storage & Regional Carbon Choropleth:** Distinct BESS/pumped-storage discharging vs. charging/pumping styling and a toggleable 14-region GB DNO Carbon Intensity choropleth (off by default).
- **Resilient Zero-Cost CI/CD:** Runs on Python 3.12 stdlib only (`0` pip installs in CI), deploys via GitHub Pages artifacts without committing live JSON back to Git, falls back per section to the previously published `live.json` on upstream timeouts/5xx, and maintains a rolling 24-hour `history.json`.

## Repository Layout

```text
├── GEMINI.md                     # Hard architectural & GB market domain rules
├── docs/SPEC.md                  # Full technical specification & 6-milestone roadmap
├── .github/workflows/deploy.yml  # Artifact-based GitHub Pages CI/CD (15-min off-peak cron)
├── data/manual_bmu_overrides.json # Authoritative overrides for newer wind farms & BESS
├── requirements-dev.txt          # Offline-only GIS/data deps for build_static.py
├── scripts/
│   ├── build_static.py           # Offline pre-baker -> site/static/*
│   ├── fetch_grid.py             # Stdlib-only live telemetry fetcher -> site/data/*
│   └── utils/settlement.py       # Europe/London 46/48/50-period DST settlement utilities
├── tests/
│   ├── test_settlement.py        # GMT/BST/DST settlement unit tests
│   └── test_bmu_interpolation.py # PN/BOALF, FUELINST, REMIT, warnings, fallback & history tests
└── site/
    ├── index.html
    ├── css/styles.css
    ├── js/{main,layers,panels}.js
    ├── static/                   # Pre-baked once: stations.json, grid_lines.geojson, boundaries.geojson
    └── data/                     # Git-ignored: generated fresh in CI (live.json, history.json)
```

## Local Development

### 1. Fetch Live Telemetry & Preview (Stdlib Only)

```bash
python scripts/fetch_grid.py
python -m http.server 8000 --directory site
```

Then open [http://localhost:8000](http://localhost:8000).

### 2. Run Unit Tests

```bash
python -m unittest discover -s tests -v
```

### 3. Rebuild Pre-Baked Static Files (Offline Only)

Only needed occasionally when adding new power stations to `data/manual_bmu_overrides.json` or refreshing OSM grid geometry / NESO DNO polygons:

```bash
python -m venv .venv
# Activate .venv, then:
pip install -r requirements-dev.txt
python scripts/build_static.py            # Rebuilds stations.json, grid_lines.geojson, boundaries.geojson
# Or selectively:
python scripts/build_static.py --only-stations
python scripts/build_static.py --only-grid
python scripts/build_static.py --only-boundaries
```

Active unmapped generation BMUs exceeding 20 MW are logged by `scripts/fetch_grid.py` and recorded under `meta.unmapped_bmus_over_20mw` in `site/data/live.json` so they can be added to `data/manual_bmu_overrides.json`.

## GitHub Pages Deployment & Operational Notes

1. Push the repository to GitHub with default branch `main`.
2. In **Settings → Pages → Build and deployment**, set **Source** to **GitHub Actions**.
3. Trigger the **Deploy GB Electricity Grid Map** workflow manually (`workflow_dispatch`) or push to `main`. Subsequent runs execute automatically every 15 minutes at off-peak offsets (`2,17,32,47 * * * *`).
4. **GitHub Actions 60-Day Scheduled Workflow Pause:** GitHub automatically disables `schedule` triggers in public repositories that have no repository activity (commits) for **60 consecutive days**. To keep updates running continuously:
   - Either make a periodic commit (e.g. updating `data/manual_bmu_overrides.json` with newly commissioned wind farms/BESS and rebuilding `site/static/stations.json`), **or**
   - Re-enable the workflow via the **Actions** tab (or trigger it via `gh workflow enable` / `workflow_dispatch`) whenever GitHub sends the 60-day inactivity notice.

## Open Data Sources & Attribution

- **Elexon Insights Solution (BMRS):** Live fuel outturn, `FUELINST`, `PN`, `BOALF`, `REMIT`, `FREQ`, `LOLPDRM`, system warnings, system prices, and BMU reference data (public, keyless).
- **NESO Open Data:** Day-ahead thermal constraint boundary flows/limits, embedded wind/solar forecasts, and 2024 GB DNO Licence Area boundaries.
- **Carbon Intensity API (NESO / EDF / WWF / University of Oxford):** Regional 14-DNO and national carbon intensity forecasts.
- **OSUKED Power Station Dictionary & DESNZ REPD:** Open power station BMU mappings, coordinates, and renewable installed capacities.
- **OpenStreetMap contributors (ODbL) & OpenFreeMap:** Dark vector basemap and simplified 400 kV / 275 kV / HVDC transmission geometry.
