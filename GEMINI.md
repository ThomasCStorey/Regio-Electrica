# GB Electricity Grid Map — Workspace Rules (`GEMINI.md`)

> See [docs/SPEC.md](docs/SPEC.md) for the full technical specification, repository layout, data endpoints, frontend design, and 6-milestone roadmap.

## 1. Hard Architectural Rules

- **Artifact-based GitHub Pages only:** Deploy via `.github/workflows/deploy.yml` using `actions/configure-pages`, `actions/upload-pages-artifact`, and `actions/deploy-pages`. Never commit live telemetry back to Git.
- **Keep live data untracked:** `site/data/` must remain in `.gitignore`. Generate `site/data/live.json` (and later rolling `site/data/history.json`) fresh during each GitHub Actions run.
- **Off-peak cron:** Schedule GitHub Actions every 15 minutes offset from `:00` (`2,17,32,47 * * * *`) to reduce runner queue delays. Always include `push` (on `main`) and `workflow_dispatch`.
- **Pre-bake static geography:** Never query Overpass or process large GIS files inside `scripts/fetch_grid.py`. Static files (`stations.json`, `grid_lines.geojson`, `boundaries.geojson`) are generated offline by `scripts/build_static.py` and committed once into `site/static/`.
- **Fast CI runtime:** Keep `scripts/fetch_grid.py` on the **Python 3.12 standard library only** (no `pip install` in the scheduled workflow). Heavy GIS/data packages (`shapely`, `pandas`, etc.) belong only in offline `scripts/build_static.py` with a separate `requirements-dev.txt`.
- **Open data licensing only:** Use OpenStreetMap (ODbL) for 400 kV / 275 kV lines, HVDC cables, and substations. Never use National Grid's restricted non-commercial GIS shapefiles. Include **Elexon BMRS**, **NESO Open Data**, and **OpenStreetMap (ODbL)** attribution in the UI footer.

## 2. GB Electricity Market Domain Rules

- **Settlement periods:** Always compute `settlementDate` and `settlementPeriod` in `Europe/London` (`zoneinfo.ZoneInfo("Europe/London")`), never UTC. Handle 46-period (spring forward) and 50-period (autumn fallback) DST days cleanly.
- **Live station output:** Do not rely on `B1610` for real-time values (it lags ~30–60 minutes). Derive live BMU output by linearly interpolating `PN` (`timeFrom`/`levelFrom` → `timeTo`/`levelTo`) at current UTC time and overlaying active `BOALF` acceptances. Where multiple `BOALF` acceptances overlap a BMU at timestamp `t`, the highest/latest acceptance number overrides earlier ones for that segment.
- **Network curtailment:** Identify wind curtailment from `BOALF` negative bid deltas on wind BMUs where `soFlag == true` (separating system thermal constraints from commercial turn-downs).
- **Sign conventions:** Preserve negative values for interconnector exports (`INT*`), battery charging, and pumped-storage pumping (`PS`). Do not fold negative loads into generation percentages.
- **Unmapped BMU tracking:** Log any active unmapped BMU exceeding 20 MW during `fetch_grid.py` runs so it can be added to `data/manual_bmu_overrides.json`.
- **Resilient polling:** If an upstream endpoint times out or returns 5xx, fall back to the corresponding section from the currently published `live.json` on GitHub Pages rather than failing the deployment.
