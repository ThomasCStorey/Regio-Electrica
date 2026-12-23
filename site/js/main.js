/**
 * Main application orchestrator for the GB Electricity Grid Map.
 */

import {
  dismissMapHoverPopup,
  getBoundaryFocusPoint,
  getBoundaryMetadata,
  getDnoRegionMetadata,
  getFuelColor,
  getInterconnectorMidpoint,
  getPrimaryIdsByUpstreamHub,
  getPrimaryUpstreamHub,
  getStationSpurMetadata,
  getStationSpursForTarget,
  initGridAndStationLayers,
  setGridLayerVisibility,
  setNodeFlowIsolation,
  setSelectedBoundaryOnMap,
  setSelectedDsoRegionOnMap,
  setSelectedEtysSubOnMap,
  setSelectedGspOnMap,
  setSelectedIslandFeatureOnMap,
  setSelectedPrimarySubOnMap,
  setSelectedStationOnMap,
  setStatic132kvLines,
  setStaticBoundaries,
  setStaticEtysSubs,
  setStaticFlowModel,
  setStaticGridLines,
  setStaticGspRegions,
  setStaticGsps,
  setStaticIslandGrids,
  setStaticPrimarySubs,
  setStaticStationSpurs,
  setStaticSubtxInferred,
  setStationFilters,
  update132kvFlows,
  updateBoundaryFlows,
  updateCorridorFlows,
  updateDnoCarbonLayer,
  updateEtysSubsLayer,
  updateGspDemandLayer,
  updateGspRegionsLayer,
  updateInterconnectorFlows,
  updateStationData,
  updateUserLocationOnMap,
} from "./layers.js";
import {
  getEuropeStationById,
  getEuropeZoneCenter,
  initEuropeLayers,
  setEuropeLayerState,
  setSelectedEuropeStationOnMap,
  setSelectedEuropeZoneOnMap,
  setStaticEuropeAssets,
  updateEuropeLiveData,
} from "./europe_layers.js";
import {
  appendLiveHistoryPoint,
  fetchBrowserLiveOverlay,
  syncLiveIrelandFlow,
} from "./live_browser.js";
import {
  initWeatherLayers,
  sampleWeatherAt,
  setWeatherOverlayState,
} from "./weather_layer.js";
import { createSchematicController } from "./schematic.js";
import {
  closeStationDrawer,
  formatRelativeTime,
  formatUtcStamp,
  renderBoundaryDrawer,
  renderDsoDrawer,
  renderEtysSubDrawer,
  renderEuropeLeftPanel,
  renderEuropeStationDrawer,
  renderEuropeStatusStrip,
  renderEuropeZoneDrawer,
  renderFtlBottomDock,
  renderGspDrawer,
  renderIslandDrawer,
  renderLeftPanel,
  renderPrimarySubDrawer,
  renderStationDrawer,
  renderStatusStrip,
  renderUserLocationDrawer,
} from "./panels.js";

const LIVE_DATA_URL = "./data/live.json";
const HISTORY_DATA_URL = "./data/history.json";
const EUROPE_LIVE_URL = "./data/europe_live.json";
const STATIONS_STATIC_URL = "./static/stations.json";
const STATION_SPURS_URL = "./static/station_spurs.geojson";
const GRID_LINES_URL = "./static/grid_lines.geojson";
const SUBTX_132KV_URL = "./static/subtransmission_132kv.geojson";
const SUBTX_INFERRED_URL = "./static/subtx_inferred.geojson";
const BOUNDARIES_URL = "./static/boundaries.geojson";
const GSPS_URL = "./static/gsps.json";
const ETYS_SUBS_URL = "./static/etys_substations.json";
const PRIMARY_SUBS_URL = "./static/primary_substations.json";
const FLOW_MODEL_URL = "./static/flow_model.json";
const ISLAND_GRIDS_URL = "./static/island_grids.geojson";
const GSP_REGIONS_URL = "./static/gsp_regions.geojson";
const EU_ZONES_URL = "./static/europe_zones.geojson";
const EU_BORDERS_URL = "./static/europe_borders.geojson";
const EU_GRID_URL = "./static/europe_grid.geojson";
const EU_STATIONS_URL = "./static/europe_stations.json";
const AUTO_REFRESH_MS = 2 * 60 * 1000;
const BROWSER_LIVE_MAX_AGE_MS = 90 * 1000;
const GB_CENTER = [-2.5, 54.8];
const GB_ZOOM = 5.3;
const EU_CENTER = [9.5, 51.2];
const EU_ZOOM = 3.85;

const state = {
  viewMode: "gb", // "gb" | "europe"
  liveData: null,
  historyData: null,
  europeLiveData: null,
  staticStationsData: null,
  stationSpursGeoJson: null,
  gridGeoJson: null,
  subtx132GeoJson: null,
  subtxInferredGeoJson: null,
  boundariesGeoJson: null,
  gspsData: null,
  etysSubsData: null,
  primarySubsData: null,
  flowModelData: null,
  euZonesGeoJson: null,
  euBordersGeoJson: null,
  euGridGeoJson: null,
  euStationsData: null,
  stationsById: new Map(),
  gspsById: new Map(),
  etysSubsById: new Map(),
  primarySubsById: new Map(),
  primarySubsByGsp: new Map(),
  primarySubsByBsp: new Map(),
  spotlightDim: true,
  activeFuel: null,
  specialFilter: null,
  showOffline: true,
  gridLayers: {
    kv400: true,
    kv275: true,
    kv132: true,
    gsps: true,
    etysSubs: true,
    primarySubs: true,
    hvdc: true,
    construction: true,
    boundaries: true,
    dsoMode: "off", // "off" | "carbon" | "demand" | "balance"
    weatherMode: "off", // "off" | "wind" | "solar" | "both"
    animateFlows: true,
  },
  euLayers: {
    mode: "price", // "price" | "carbon" | "balance"
    showBorders: true,
    showGrid: true,
    showStations: true,
    animateFlows: true,
  },
  selectedStationId: null,
  selectedDsoRegionId: null,
  selectedGspId: null,
  selectedEtysSubId: null,
  selectedPrimarySubId: null,
  selectedBoundaryId: null,
  selectedIslandFeatureId: null,
  selectedEuropeZoneId: null,
  selectedEuropeStationId: null,
  userLocation: null,
  userLocationDrawerOpen: false,
  mapLoaded: false,
};

const statusStripContentEl = document.getElementById("status-strip-content");
const ftlBottomDockEl = document.getElementById("ftl-bottom-dock");
const locateMeBtn = document.getElementById("locate-me-btn");
const panelEl = document.getElementById("panel");
const panelTitleEl = document.getElementById("panel-title");
const panelBodyEl = document.getElementById("panel-body");
const updatedLabelEl = document.getElementById("updated-label");
const settlementStampEl = document.getElementById("settlement-stamp");
const utcStampEl = document.getElementById("utc-stamp");
const liveDotEl = document.getElementById("live-dot");
const refreshBtn = document.getElementById("refresh-btn");
const toggleBtn = document.getElementById("toggle-btn");
const toggleIcon = document.getElementById("toggle-icon");
const modeGbBtn = document.getElementById("mode-gb-btn");
const modeEuBtn = document.getElementById("mode-eu-btn");
const canvasMapBtn = document.getElementById("canvas-map-btn");
const canvasSchematicBtn = document.getElementById("canvas-schematic-btn");
const schematicViewEl = document.getElementById("schematic-view");
const themeBtns = Array.from(document.querySelectorAll("[data-theme-choice]"));
const drawerEl = document.getElementById("station-drawer");
const drawerContentEl = document.getElementById("station-drawer-content");

const THEME_STORAGE_KEY = "regio-electrica-theme";
const DEFAULT_THEME = "ftl";
const VALID_THEMES = ["standard", "ftl", "ftl-hud", "lcars"];

function getActiveThemeChoice() {
  if (document.documentElement.dataset.ftlStyle === "hud") return "ftl-hud";
  return document.documentElement.dataset.theme || DEFAULT_THEME;
}

function applyTheme(themeName, persist = true) {
  const next = VALID_THEMES.includes(themeName) ? themeName : DEFAULT_THEME;
  const baseTheme = next === "ftl-hud" ? "ftl" : next;
  document.documentElement.dataset.theme = baseTheme;
  document.documentElement.dataset.ftlStyle = next === "ftl-hud" ? "hud" : "";
  for (const btn of themeBtns) {
    const active = btn.dataset.themeChoice === next;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  }
  if (persist) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage quota or privacy-mode errors
    }
  }
  try {
    window.AndroidBridge?.onThemeChanged?.(baseTheme);
  } catch {
    // Ignore bridge errors outside Android WebView
  }
}

window.__regioApplyTheme = (themeName) => applyTheme(themeName, true);

function initThemeSwitcher() {
  let initial = getActiveThemeChoice();
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (VALID_THEMES.includes(saved)) {
      initial = saved;
    }
  } catch {
    // Ignore storage read errors
  }
  applyTheme(initial, false);

  for (const btn of themeBtns) {
    btn.addEventListener("click", () => {
      const choice = btn.dataset.themeChoice || DEFAULT_THEME;
      applyTheme(choice, true);
      if (!window.matchMedia("(max-width: 780px)").matches) {
        setPanelCollapsed(choice === "ftl-hud");
      }
    });
  }
}

initThemeSwitcher();

const schematic = createSchematicController(schematicViewEl, {
  onSelectEtysSub: (siteId) => selectEtysSub(siteId),
  onSelectGsp: (gspId) => selectGsp(gspId),
  onSelectStation: (stationId) => selectStation(stationId),
  onSelectPrimarySub: (subId) => selectPrimarySub(subId),
  onSelectDsoRegion: (regionId) => selectDsoRegion(regionId),
  onClearSelection: () => {
    selectStation(null);
    selectGsp(null);
    selectEtysSub(null);
    selectPrimarySub(null);
    selectDsoRegion(null);
  },
  onExitSchematic: () => setCanvasMode("map"),
});

function isGbMapVisible() {
  return state.viewMode === "gb" && !schematic.isVisible();
}

function setCanvasMode(mode) {
  const showSchematic = mode === "schematic";
  if (showSchematic && state.viewMode !== "gb") {
    setViewMode("gb");
  }
  document.body.classList.toggle("schematic-active", showSchematic);
  if (showSchematic) {
    dismissMapHoverPopup();
    if (window.matchMedia("(max-width: 780px)").matches) {
      setPanelCollapsed(true);
    }
  }
  if (showSchematic) {
    syncSchematicData();
  }
  schematic.setVisible(showSchematic);
  if (state.mapLoaded) {
    const gbVis = isGbMapVisible();
    setGridLayerVisibility(map, { ...state.gridLayers, gbActive: gbVis });
    setWeatherOverlayState(map, {
      mode: state.gridLayers.weatherMode,
      gbActive: gbVis,
      animate: state.gridLayers.animateFlows,
    });
  }
  canvasMapBtn?.classList.toggle("active", !showSchematic);
  canvasMapBtn?.setAttribute("aria-pressed", String(!showSchematic));
  canvasSchematicBtn?.classList.toggle("active", showSchematic);
  canvasSchematicBtn?.setAttribute("aria-pressed", String(showSchematic));
  if (showSchematic) {
    schematic.focusSelection();
  }
}

function syncSchematicData() {
  schematic.setData({
    etysSites: state.etysSubsData?.sites || null,
    flowModel: state.flowModelData || null,
    gspsList: state.gspsData?.gsps || null,
    staticStations: state.staticStationsData || null,
    spursGeoJson: state.stationSpursGeoJson || null,
    primarySubsData: state.primarySubsData || null,
    liveData: state.liveData || null,
  });
}

function openNodeInSchematic() {
  setCanvasMode("schematic");
}

canvasMapBtn?.addEventListener("click", () => setCanvasMode("map"));
canvasSchematicBtn?.addEventListener("click", () => setCanvasMode("schematic"));

const map = new maplibregl.Map({
  container: "map",
  style: "https://tiles.openfreemap.org/styles/dark",
  center: GB_CENTER,
  zoom: GB_ZOOM,
  minZoom: 3,
  maxZoom: 14,
  attributionControl: true,
});

map.addControl(
  new maplibregl.NavigationControl({ showCompass: false }),
  "top-right"
);
map.addControl(
  new maplibregl.ScaleControl({ maxWidth: 110, unit: "metric" }),
  "bottom-right"
);

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildEtysIsolationLinks(site, corridorFlows) {
  if (!site || !Array.isArray(site.circuits)) return [];
  const flows = corridorFlows || {};
  const links = [];
  for (const c of site.circuits) {
    const peer = state.etysSubsById.get(c.peer_site_id);
    if (!peer || typeof peer.lon !== "number" || typeof peer.lat !== "number") continue;
    const rawMw = Number(flows[String(c.edge_id)] ?? 0);
    const outMw = rawMw * Number(c.sign || 1); // positive = leaving this substation
    const absMw = Math.abs(outMw);
    const capMw = Math.max(1, Number(c.cap_mw || 1800));
    const loadPct = Math.round((absMw / capMw) * 100);
    const kvStr = c.hvdc ? "HVDC" : `${c.kv} kV · ${c.circuits}×`;

    if (outMw < -0.5) {
      links.push({
        dir: "in",
        edge_id: Number(c.edge_id),
        kv: Number(c.kv || 400),
        raw_flow_mw: rawMw,
        from: [peer.lon, peer.lat],
        to: [site.lon, site.lat],
        mw: absMw,
        label: `⬅ +${Math.round(absMw).toLocaleString("en-GB")} MW`,
        title: `${peer.name} → ${site.name}`,
        mw_label: `+${Math.round(absMw).toLocaleString("en-GB")} MW (${loadPct}%)`,
        sub: `${kvStr} · Upstream Supergrid inflow`,
      });
    } else if (outMw > 0.5) {
      links.push({
        dir: "out",
        edge_id: Number(c.edge_id),
        kv: Number(c.kv || 400),
        raw_flow_mw: rawMw,
        from: [site.lon, site.lat],
        to: [peer.lon, peer.lat],
        mw: absMw,
        label: `➡ ${Math.round(absMw).toLocaleString("en-GB")} MW`,
        title: `${site.name} → ${peer.name}`,
        mw_label: `${Math.round(absMw).toLocaleString("en-GB")} MW (${loadPct}%)`,
        sub: `${kvStr} · Downstream Supergrid outflow`,
      });
    } else {
      links.push({
        dir: "idle",
        edge_id: Number(c.edge_id),
        kv: Number(c.kv || 400),
        raw_flow_mw: 0,
        from: [site.lon, site.lat],
        to: [peer.lon, peer.lat],
        mw: 0,
        title: `${site.name} ↔ ${peer.name}`,
        mw_label: "0 MW",
        sub: `${kvStr} · Balanced / idle link`,
      });
    }
  }
  return links;
}

function buildConnectedStationSpurs(targetIds, nodeName) {
  const spurs = getStationSpursForTarget(targetIds);
  if (!spurs.length) return { links: [], stations: [] };

  const links = [];
  const stations = [];
  for (const spur of spurs) {
    const live = state.stationsById.get(spur.station_id) || null;
    const mw = Number(live?.mw ?? 0);
    const absMw = Math.abs(mw);
    const capMw = Number(live?.capacity_mw ?? 0);
    const name = live?.name || spur.station_name || spur.station_id;
    const fuel = live?.fuel || spur.fuel || "OTHER";
    const isGenerating = mw > 0.5;
    const isCharging = mw < -0.5;
    const dir = isGenerating ? "in" : isCharging ? "out" : "idle";

    stations.push({
      id: spur.station_id,
      name,
      fuel,
      mw,
      capacity_mw: capMw,
      dist_km: spur.dist_km,
      target_kv: spur.target_kv,
      lat: live?.lat ?? spur.coordinates?.[0]?.[1] ?? null,
      lon: live?.lon ?? spur.coordinates?.[0]?.[0] ?? null,
    });

    if (Array.isArray(spur.coordinates) && spur.coordinates.length >= 2) {
      // station_spurs.geojson is oriented station -> substation; reverse when charging/pumping
      const coords = isCharging ? [...spur.coordinates].reverse() : spur.coordinates;
      const roundedMw = Math.round(absMw).toLocaleString("en-GB");
      links.push({
        dir,
        coords,
        mw: absMw,
        label: isGenerating
          ? `⬅ +${roundedMw} MW`
          : isCharging
            ? `➡ −${roundedMw} MW`
            : "",
        title: isCharging ? `${nodeName} → ${name}` : `${name} → ${nodeName}`,
        mw_label: isGenerating
          ? `+${roundedMw} MW`
          : isCharging
            ? `−${roundedMw} MW (charging/pumping)`
            : "0 MW (offline / standby)",
        sub: `${fuel} · ${spur.target_kv || 132} kV generator connection (${spur.dist_km ?? "?"} km)`,
      });
    }
  }

  stations.sort((a, b) => Math.abs(b.mw) - Math.abs(a.mw) || (b.capacity_mw || 0) - (a.capacity_mw || 0));
  return { links, stations };
}

function getMapSafePadding(drawerExpected = true) {
  const w = window.innerWidth || 1280;
  const h = window.innerHeight || 720;
  const isMobile = w <= 780;
  const stripEl = document.querySelector(".status-strip");
  const stripRect = stripEl ? stripEl.getBoundingClientRect() : null;
  let top = stripRect && stripRect.height > 0 ? Math.ceil(stripRect.bottom) + 10 : 62;
  let bottom = 36;
  let left = 20;
  let right = 20;

  const panelRect = panelEl ? panelEl.getBoundingClientRect() : null;
  const panelCollapsed = panelEl?.classList.contains("collapsed");

  if (isMobile) {
    if (panelRect && panelRect.height > 0) {
      top = Math.max(top, Math.ceil(panelRect.bottom) + 10);
    }
    if (drawerExpected) {
      // Measure settled layout height (independent of slide-in CSS transform)
      const drStyle = drawerEl ? getComputedStyle(drawerEl) : null;
      const bottomOffset = drStyle ? parseFloat(drStyle.bottom) || 54 : 54;
      const measuredH = drawerEl && drawerEl.offsetHeight > 60 ? drawerEl.offsetHeight : Math.round(h * 0.46);
      const estDrawerH = Math.ceil(measuredH + bottomOffset) + 12;
      bottom = Math.max(bottom, Math.min(Math.round(h * 0.64), estDrawerH));
    }
  } else {
    if (!panelCollapsed && panelRect && panelRect.width > 0) {
      left = Math.max(left, Math.ceil(panelRect.right) + 16);
    }
    if (drawerExpected) {
      // Measure settled layout width (independent of slide-in CSS transform)
      const drStyle = drawerEl ? getComputedStyle(drawerEl) : null;
      const rightOffset = drStyle ? parseFloat(drStyle.right) || 56 : 56;
      const measuredW = drawerEl && drawerEl.offsetWidth > 80 ? drawerEl.offsetWidth : 370;
      const estDrawerW = Math.ceil(measuredW + rightOffset) + 16;
      right = Math.max(right, Math.min(Math.round(w * 0.52), estDrawerW));
    }
    const dockRect = ftlBottomDockEl ? ftlBottomDockEl.getBoundingClientRect() : null;
    if (dockRect && dockRect.height > 20) {
      bottom = Math.max(bottom, Math.ceil(h - dockRect.top) + 16);
    }
  }
  return { top, bottom, left, right };
}

function getMapSafeOffset(drawerExpected = true) {
  const w = window.innerWidth || 1280;
  const h = window.innerHeight || 720;
  const pad = getMapSafePadding(drawerExpected);
  const safeCenterX = (pad.left + Math.max(pad.left + 20, w - pad.right)) / 2;
  const safeCenterY = (pad.top + Math.max(pad.top + 20, h - pad.bottom)) / 2;
  return [Math.round(safeCenterX - w / 2), Math.round(safeCenterY - h / 2)];
}

function ensureTargetVisibleOnMap(lon, lat) {
  if (!state.mapLoaded || schematic.isVisible()) return;
  if (typeof lon !== "number" || typeof lat !== "number") return;
  const w = window.innerWidth || 1280;
  const h = window.innerHeight || 720;
  if (w <= 780 && panelEl && !panelEl.classList.contains("collapsed")) {
    setPanelCollapsed(true);
  }
  const pad = getMapSafePadding(true);
  const pt = map.project([lon, lat]);
  const margin = w <= 780 ? 28 : 40;
  const clearLeft = pad.left + margin;
  const clearRight = Math.max(clearLeft + 40, w - pad.right - margin);
  const clearTop = pad.top + margin;
  const clearBottom = Math.max(clearTop + 40, h - pad.bottom - margin);
  const obscured = pt.x < clearLeft || pt.x > clearRight || pt.y < clearTop || pt.y > clearBottom;
  if (obscured) {
    const safeCenterX = (pad.left + Math.max(pad.left + 20, w - pad.right)) / 2;
    const safeCenterY = (pad.top + Math.max(pad.top + 20, h - pad.bottom)) / 2;
    const dx = Math.round(pt.x - safeCenterX);
    const dy = Math.round(pt.y - safeCenterY);
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
      map.panBy([dx, dy], { duration: 420 });
    }
  }
}

function flyToAndSelectStation(stationId) {
  const st = stationId ? state.stationsById.get(stationId) || null : null;
  if (st && typeof st.lon === "number" && typeof st.lat === "number") {
    map.flyTo({
      center: [st.lon, st.lat],
      zoom: Math.max(map.getZoom(), 9.2),
      offset: getMapSafeOffset(true),
      duration: 650,
    });
  }
  selectStation(stationId, { fromRefresh: false, skipEnsureVisible: true });
}

function getUpstreamFeedersForSite(site, corridorFlows) {
  if (!site || !Array.isArray(site.circuits)) return [];
  const flows = corridorFlows || {};
  return site.circuits
    .map((c) => {
      const rawMw = Number(flows[String(c.edge_id)] ?? 0);
      const outMw = rawMw * Number(c.sign || 1);
      return { ...c, outMw, absMw: Math.abs(outMw) };
    })
    .filter((c) => c.outMw < -0.5)
    .sort((a, b) => b.absMw - a.absMw);
}

function toggleNodeSpotlight() {
  state.spotlightDim = !state.spotlightDim;
  if (state.selectedEtysSubId) {
    selectEtysSub(state.selectedEtysSubId, { fromRefresh: true });
  } else if (state.selectedGspId) {
    selectGsp(state.selectedGspId, { fromRefresh: true });
  } else if (state.selectedPrimarySubId != null) {
    selectPrimarySub(state.selectedPrimarySubId, { fromRefresh: true });
  }
}

function selectStation(stationId, { fromRefresh = false, skipEnsureVisible = false } = {}) {
  state.selectedStationId = stationId;
  state.selectedDsoRegionId = null;
  state.selectedGspId = null;
  state.selectedPrimarySubId = null;
  state.selectedBoundaryId = null;
  setSelectedDsoRegionOnMap(map, null);
  setSelectedGspOnMap(map, null);
  setSelectedEtysSubOnMap(map, null);
  setSelectedPrimarySubOnMap(map, null, null);
  setSelectedBoundaryOnMap(null);
  setSelectedIslandFeatureOnMap(map, null);
  setNodeFlowIsolation(map, null);
  state.selectedEtysSubId = null;
  const station = stationId ? state.stationsById.get(stationId) || null : null;
  setSelectedStationOnMap(map, station ? station.id : null);
  const gridConnection = station ? getStationSpurMetadata(station.id) : null;
  if (station) {
    let hostSiteId = null;
    if (gridConnection?.target_id) {
      if (state.etysSubsById.has(gridConnection.target_id)) hostSiteId = gridConnection.target_id;
      else if (state.gspsById.has(gridConnection.target_id)) hostSiteId = state.gspsById.get(gridConnection.target_id)?.etys_site_id || null;
    }
    if (!hostSiteId && state.flowModelData?.station_bus?.[station.id] != null) {
      const b = state.flowModelData.buses?.[state.flowModelData.station_bus[station.id]];
      if (b?.[4]) hostSiteId = b[4];
    }
    const hostSite = hostSiteId ? state.etysSubsById.get(hostSiteId) : null;
    schematic.setSelection(
      {
        kind: "station",
        id: station.id,
        siteId: hostSiteId,
        label: station.name,
        chainText: hostSite
          ? `⚡ ${station.name} (${Math.round(Number(station.mw || 0))} MW) → ${hostSite.name} (${hostSite.max_kv} kV)`
          : `⚡ ${station.name}`,
      },
      !fromRefresh && schematic.isVisible()
    );
  } else {
    schematic.setSelection(null, false);
  }
  const localWeather = station ? sampleWeatherAt(station.lat, station.lon) : null;
  renderStationDrawer(drawerEl, drawerContentEl, station, {
    onClose: () => selectStation(null),
    gridConnection,
    localWeather,
    onOpenInSchematic: openNodeInSchematic,
    onSelectGridConnection: (conn) => {
      if (!conn) return;
      if ((conn.target_kind === "gsp" || conn.target_kind === "line_tap") && state.gspsById.has(conn.target_id)) {
        const g = state.gspsById.get(conn.target_id);
        map.flyTo({ center: [g.lon, g.lat], zoom: Math.max(map.getZoom(), 9.0), offset: getMapSafeOffset(true), duration: 650 });
        selectGsp(g.id, { skipEnsureVisible: true });
      } else if ((conn.target_kind === "etys" || conn.target_kind === "line_tap") && state.etysSubsById.has(conn.target_id)) {
        flyToAndSelectEtysSite(conn.target_id);
      } else if ((conn.target_kind === "bsp" || conn.target_kind === "line_tap") && state.primarySubsById.has(Number(conn.target_id))) {
        const b = state.primarySubsById.get(Number(conn.target_id));
        map.flyTo({ center: [b.lon, b.lat], zoom: Math.max(map.getZoom(), 9.8), offset: getMapSafeOffset(true), duration: 650 });
        selectPrimarySub(b.id, { skipEnsureVisible: true });
      }
    },
  });
  if (station && !fromRefresh && !skipEnsureVisible) {
    ensureTargetVisibleOnMap(station.lon, station.lat);
  }
}

function selectPrimarySub(subId, { fromRefresh = false, skipEnsureVisible = false } = {}) {
  state.selectedPrimarySubId = subId;
  state.selectedStationId = null;
  state.selectedDsoRegionId = null;
  state.selectedGspId = null;
  state.selectedEtysSubId = null;
  state.selectedBoundaryId = null;
  setSelectedStationOnMap(map, null);
  setSelectedDsoRegionOnMap(map, null);
  setSelectedGspOnMap(map, null);
  setSelectedEtysSubOnMap(map, null);
  setSelectedBoundaryOnMap(null);
  setSelectedIslandFeatureOnMap(map, null);

  const sub = subId != null ? state.primarySubsById.get(Number(subId)) || null : null;
  const resolvedHub = sub?.tier === "primary" ? getPrimaryUpstreamHub(sub.id) : null;
  let parentBsp = null;
  let directEtysHub = null;
  if (sub?.tier === "primary") {
    if (resolvedHub?.kind === "bsp") {
      parentBsp = state.primarySubsById.get(Number(resolvedHub.id)) || null;
    } else if (resolvedHub?.kind === "etys") {
      directEtysHub = state.etysSubsById.get(resolvedHub.id) || null;
    } else if (!resolvedHub && sub.parent_bsp_id != null) {
      parentBsp = state.primarySubsById.get(Number(sub.parent_bsp_id)) || null;
    }
    // When resolvedHub.kind === "gsp", parentBsp stays null (fed directly from the GSP).
  }
  const resolvedGspId =
    resolvedHub?.kind === "gsp"
      ? resolvedHub.gspId || resolvedHub.id
      : resolvedHub?.kind === "etys"
        ? null
        : parentBsp?.gsp_id || sub?.gsp_id || null;
  const parentGsp = resolvedGspId ? state.gspsById.get(resolvedGspId) || null : null;
  if (!directEtysHub && resolvedHub?.isIslandHub && !parentGsp && resolvedHub.gspId) {
    directEtysHub = state.etysSubsById.get(resolvedHub.gspId) || null;
  }
  setSelectedPrimarySubOnMap(map, sub, null);

  if (!sub) {
    setNodeFlowIsolation(map, null);
    schematic.setSelection(null, false);
    closeStationDrawer(drawerEl);
    return;
  }

  const parentGspDemand = parentGsp ? state.liveData?.gsp_demand?.[parentGsp.id] ?? 0 : 0;
  const dsoData = sub.dno_id
    ? state.liveData?.dno_carbon?.[String(sub.dno_id)] || null
    : null;
  const corridorFlows = state.liveData?.corridor_flows || {};
  const parentEtysSite =
    directEtysHub ||
    (parentGsp?.etys_site_id ? state.etysSubsById.get(parentGsp.etys_site_id) || null : null);
  const parentGspTopFeeders = getUpstreamFeedersForSite(parentEtysSite, corridorFlows).slice(0, 3);

  let childPrimaries = [];
  if (sub.tier === "bsp") {
    const resolvedIds = getPrimaryIdsByUpstreamHub("bsp", sub.id);
    const seenChildIds = new Set();
    for (const cid of resolvedIds) {
      const c = state.primarySubsById.get(Number(cid));
      if (c && !seenChildIds.has(c.id)) {
        seenChildIds.add(c.id);
        childPrimaries.push(c);
      }
    }
    for (const c of state.primarySubsByBsp.get(sub.id) || []) {
      const chHub = getPrimaryUpstreamHub(c.id);
      if (
        !seenChildIds.has(c.id) &&
        (!chHub || (chHub.kind === "bsp" && Number(chHub.id) === Number(sub.id)))
      ) {
        seenChildIds.add(c.id);
        childPrimaries.push(c);
      }
    }
  }

  // Build live map flow isolation chain: Upstream (Green) -> Selected -> Downstream (Amber)
  const isoLinks = [];
  const tapPoint = resolvedHub?.tap ? [resolvedHub.tap.lon, resolvedHub.tap.lat] : null;

  if (parentBsp) {
    isoLinks.push({
      dir: "in",
      kv: Number(sub.kv || 33),
      from: [parentBsp.lon, parentBsp.lat],
      to: [sub.lon, sub.lat],
      tapPoint,
      straightFeeder: !tapPoint,
      mw: 40,
      label: `⬅ ${sub.kv} kV`,
      title: `${parentBsp.name} (132 kV BSP) → ${sub.name}`,
      mw_label: `${parentBsp.v_label || "132 kV"} → ${sub.v_label}`,
      sub: "Upstream 132 kV Bulk Supply Point",
    });
  } else if (resolvedHub?.isIslandHub) {
    isoLinks.push({
      dir: "in",
      kv: Number(sub.kv || 33),
      from: [resolvedHub.lon, resolvedHub.lat],
      to: [sub.lon, sub.lat],
      straightFeeder: true,
      mw: 15,
      label: `⬅ ${sub.kv} kV`,
      title: `${resolvedHub.name} → ${sub.name}`,
      mw_label: sub.v_label || `${sub.kv} kV`,
      sub: "Island 33 kV subsea landing hub",
    });
    if (Array.isArray(resolvedHub.cable) && resolvedHub.cable.length >= 2) {
      isoLinks.push({
        dir: "in",
        coords: resolvedHub.cable,
        mw: 25,
        label: "⬅ 33 kV Subsea",
        title: `${resolvedHub.fromName || "Mainland GSP"} → ${resolvedHub.name}`,
        mw_label: "33 kV Subsea Cable",
        sub: "SSEN Island subsea distribution link",
      });
    }
  } else if (directEtysHub) {
    isoLinks.push({
      dir: "in",
      kv: Number(sub.kv || 33),
      from: [directEtysHub.lon, directEtysHub.lat],
      to: [sub.lon, sub.lat],
      tapPoint,
      straightFeeder: !tapPoint && !sub.traced,
      mw: 40,
      label: `⬅ ${sub.kv} kV`,
      title: `${directEtysHub.name} (${directEtysHub.max_kv || 132} kV ETYS) → ${sub.name}`,
      mw_label: `${directEtysHub.max_kv || 132} kV → ${sub.v_label}`,
      sub: "Direct upstream 132 kV transmission substation",
    });
  }

  if (parentGsp && !resolvedHub?.isIslandHub) {
    const gspTarget = parentBsp || sub;
    const isDirectPrimary = !parentBsp && sub.tier === "primary";
    isoLinks.push({
      dir: "in",
      kv: isDirectPrimary ? Number(sub.kv || 33) : 132,
      from: [parentGsp.lon, parentGsp.lat],
      to: [gspTarget.lon, gspTarget.lat],
      tapPoint: isDirectPrimary ? tapPoint : null,
      straightFeeder: isDirectPrimary && !tapPoint && !sub.traced,
      mw: Math.max(50, Number(parentGspDemand || 50)),
      label: isDirectPrimary
        ? `⬅ ${sub.kv} kV (~${Math.round(parentGspDemand).toLocaleString("en-GB")} MW GSP)`
        : `⬅ ~${Math.round(parentGspDemand).toLocaleString("en-GB")} MW GSP`,
      title: `${parentGsp.name} GSP → ${gspTarget.name}`,
      mw_label: `~${Math.round(parentGspDemand).toLocaleString("en-GB")} MW GSP load`,
      sub: isDirectPrimary
        ? `Direct ${sub.v_label || `${sub.kv} kV`} feeder from Grid Supply Point`
        : sub.traced
          ? "Wire-traced 132 kV feeder from GSP"
          : "Nearest upstream Grid Supply Point",
    });
  }

  const supergridHubNode = parentGsp || directEtysHub;
  if (supergridHubNode) {
    for (const feeder of parentGspTopFeeders.slice(0, 2)) {
      const peer = state.etysSubsById.get(feeder.peer_site_id);
      if (peer) {
        isoLinks.push({
          dir: "in",
          kv: Number(feeder.kv || 400),
          edge_id: Number(feeder.edge_id),
          raw_flow_mw: Number(corridorFlows[String(feeder.edge_id)] ?? 0),
          from: [peer.lon, peer.lat],
          to: [supergridHubNode.lon, supergridHubNode.lat],
          mw: feeder.absMw,
          label: `⬅ +${Math.round(feeder.absMw).toLocaleString("en-GB")} MW`,
          title: `${peer.name} → ${supergridHubNode.name}${parentGsp ? " GSP" : ""}`,
          mw_label: `+${Math.round(feeder.absMw).toLocaleString("en-GB")} MW`,
          sub: `${feeder.kv} kV upstream Supergrid feeder`,
        });
      }
    }
  }

  for (const child of childPrimaries.slice(0, 24)) {
    const childHub = getPrimaryUpstreamHub(child.id);
    const childTap = childHub?.tap ? [childHub.tap.lon, childHub.tap.lat] : null;
    isoLinks.push({
      dir: "out",
      kv: Number(child.kv || 33),
      from: [sub.lon, sub.lat],
      to: [child.lon, child.lat],
      tapPoint: childTap,
      straightFeeder: !childTap,
      mw: 20,
      title: `${sub.name} → ${child.name}`,
      mw_label: child.v_label || `${child.kv} kV`,
      sub: "Downstream 66/33 kV Primary Substation",
    });
  }
  const { links: stationLinks, stations: connectedStations } = buildConnectedStationSpurs(
    [String(sub.id)],
    sub.name
  );
  isoLinks.push(...stationLinks);
  setNodeFlowIsolation(map, { dimBackground: state.spotlightDim, links: isoLinks });
  schematic.setSelection(
    {
      kind: "primary",
      id: sub.id,
      siteId: parentEtysSite?.id || null,
      label: sub.name,
      chainText: [
        sub.name,
        parentBsp ? `← ${parentBsp.name} (132 kV BSP)` : null,
        parentGsp ? `← ${parentGsp.name} GSP` : directEtysHub ? `← ${directEtysHub.name} (${directEtysHub.max_kv || 132} kV)` : null,
        parentEtysSite && parentGsp ? `(${parentEtysSite.max_kv} kV Supergrid)` : null,
      ]
        .filter(Boolean)
        .join(" "),
    },
    !fromRefresh && schematic.isVisible()
  );

  renderPrimarySubDrawer(drawerEl, drawerContentEl, sub, parentGsp, parentGspDemand, dsoData, {
    onClose: () => selectPrimarySub(null),
    parentBsp,
    directEtysHub,
    parentGspTopFeeders,
    childPrimaries,
    connectedStations,
    onSelectStation: flyToAndSelectStation,
    onOpenInSchematic: openNodeInSchematic,
    spotlightDim: state.spotlightDim,
    onToggleSpotlight: toggleNodeSpotlight,
    onSelectBsp: (bid) => {
      const b = state.primarySubsById.get(Number(bid));
      if (b) {
        map.flyTo({ center: [b.lon, b.lat], zoom: Math.max(map.getZoom(), 9.8), offset: getMapSafeOffset(true), duration: 650 });
      }
      selectPrimarySub(bid, { skipEnsureVisible: true });
    },
    onSelectPrimarySub: (cid) => {
      const c = state.primarySubsById.get(Number(cid));
      if (c) {
        map.flyTo({ center: [c.lon, c.lat], zoom: Math.max(map.getZoom(), 11.0), offset: getMapSafeOffset(true), duration: 650 });
      }
      selectPrimarySub(cid, { skipEnsureVisible: true });
    },
    onSelectGsp: (gid) => {
      const g = state.gspsById.get(gid);
      if (g) {
        map.flyTo({ center: [g.lon, g.lat], zoom: Math.max(map.getZoom(), 9.2), offset: getMapSafeOffset(true), duration: 650 });
      }
      selectGsp(gid, { skipEnsureVisible: true });
    },
    onSelectEtysSub: (peerId) => flyToAndSelectEtysSite(peerId),
    onSelectDsoRegion: (rid) => selectDsoRegion(rid),
  });
  if (!fromRefresh && !skipEnsureVisible) {
    ensureTargetVisibleOnMap(sub.lon, sub.lat);
  }
}

function flyToAndSelectEtysSite(siteId) {
  const site = siteId ? state.etysSubsById.get(siteId) || null : null;
  if (!site) return;
  map.flyTo({
    center: [site.lon, site.lat],
    zoom: Math.max(map.getZoom(), site.max_kv >= 275 ? 7.4 : 8.4),
    offset: getMapSafeOffset(true),
    duration: 650,
  });
  if (site.is_gsp && Array.isArray(site.gsp_ids) && site.gsp_ids.length && state.gspsById.has(site.gsp_ids[0])) {
    selectGsp(site.gsp_ids[0], { skipEnsureVisible: true });
  } else {
    selectEtysSub(site.id, { skipEnsureVisible: true });
  }
}

function selectEtysSub(siteId, { fromRefresh = false, skipEnsureVisible = false } = {}) {
  state.selectedEtysSubId = siteId;
  state.selectedStationId = null;
  state.selectedDsoRegionId = null;
  state.selectedGspId = null;
  state.selectedPrimarySubId = null;
  state.selectedBoundaryId = null;
  setSelectedStationOnMap(map, null);
  setSelectedDsoRegionOnMap(map, null);
  setSelectedGspOnMap(map, null);
  setSelectedPrimarySubOnMap(map, null, null);
  setSelectedBoundaryOnMap(null);
  setSelectedIslandFeatureOnMap(map, null);

  const site = siteId ? state.etysSubsById.get(siteId) || null : null;
  setSelectedEtysSubOnMap(map, site ? site.id : null);

  if (!site) {
    setNodeFlowIsolation(map, null);
    schematic.setSelection(null, false);
    closeStationDrawer(drawerEl);
    return;
  }

  const siteFlow = state.liveData?.etys_site_flows?.[site.id] || null;
  const corridorFlows = state.liveData?.corridor_flows || {};
  const dsoMeta =
    site.dno_region_id != null ? getDnoRegionMetadata(site.dno_region_id) : null;

  const isoLinks = buildEtysIsolationLinks(site, corridorFlows);
  const { links: stationLinks, stations: connectedStations } = buildConnectedStationSpurs(
    [site.id, ...(Array.isArray(site.gsp_ids) ? site.gsp_ids : [])],
    site.name
  );
  isoLinks.push(...stationLinks);
  const etysPrimaryIds = getPrimaryIdsByUpstreamHub("etys", site.id);
  for (const pid of etysPrimaryIds.slice(0, 24)) {
    const child = state.primarySubsById.get(Number(pid));
    if (!child) continue;
    const childHub = getPrimaryUpstreamHub(child.id);
    const childTap = childHub?.tap ? [childHub.tap.lon, childHub.tap.lat] : null;
    isoLinks.push({
      dir: "out",
      kv: Number(child.kv || 33),
      from: [site.lon, site.lat],
      to: [child.lon, child.lat],
      tapPoint: childTap,
      straightFeeder: !childTap && !child.traced,
      mw: 20,
      title: `${site.name} → ${child.name}`,
      mw_label: child.v_label || `${child.kv} kV`,
      sub: "Downstream 66/33 kV Primary Substation",
    });
  }
  setNodeFlowIsolation(map, { dimBackground: state.spotlightDim, links: isoLinks });
  schematic.setSelection(
    {
      kind: "etys",
      id: site.id,
      siteId: site.id,
      label: site.name,
      chainText: `⬡ ${site.name} (${site.max_kv} kV ETYS · ${site.circuits?.length || 0} circuits${connectedStations.length ? ` · ${connectedStations.length} plants` : ""})`,
    },
    !fromRefresh && schematic.isVisible()
  );

  renderEtysSubDrawer(drawerEl, drawerContentEl, site, siteFlow, corridorFlows, dsoMeta, {
    onClose: () => selectEtysSub(null),
    onSelectEtysSub: (peerId) => flyToAndSelectEtysSite(peerId),
    onSelectDsoRegion: (rid) => selectDsoRegion(rid),
    connectedStations,
    onSelectStation: flyToAndSelectStation,
    onOpenInSchematic: openNodeInSchematic,
    spotlightDim: state.spotlightDim,
    onToggleSpotlight: toggleNodeSpotlight,
  });
  if (!fromRefresh && !skipEnsureVisible) {
    ensureTargetVisibleOnMap(site.lon, site.lat);
  }
}

function selectGsp(gspId, { fromRefresh = false, skipEnsureVisible = false } = {}) {
  state.selectedGspId = gspId;
  state.selectedStationId = null;
  state.selectedDsoRegionId = null;
  state.selectedEtysSubId = null;
  state.selectedPrimarySubId = null;
  state.selectedBoundaryId = null;
  setSelectedStationOnMap(map, null);
  setSelectedDsoRegionOnMap(map, null);
  setSelectedEtysSubOnMap(map, null);
  setSelectedPrimarySubOnMap(map, null, null);
  setSelectedBoundaryOnMap(null);
  setSelectedIslandFeatureOnMap(map, null);
  const gsp = gspId ? state.gspsById.get(gspId) || null : null;
  setSelectedGspOnMap(map, gsp ? gsp.id : null);

  if (!gsp) {
    setNodeFlowIsolation(map, null);
    schematic.setSelection(null, false);
    closeStationDrawer(drawerEl);
    return;
  }

  const demandMw = state.liveData?.gsp_demand?.[gsp.id] ?? 0;
  const dsoData =
    gsp.dno_region_id != null
      ? state.liveData?.dno_carbon?.[String(gsp.dno_region_id)] || null
      : null;
  const childSubs = state.primarySubsByGsp.get(gsp.id) || [];
  const etysSite = gsp.etys_site_id ? state.etysSubsById.get(gsp.etys_site_id) || null : null;
  const etysSiteFlow = etysSite ? state.liveData?.etys_site_flows?.[etysSite.id] || null : null;
  const corridorFlows = state.liveData?.corridor_flows || {};

  // Isolate real OSM ETYS transmission lines (green in / amber out) + real wire-traced 132 kV
  // feeders from this GSP, plus downstream buried BSPs and directly-fed 66/33 kV primaries.
  const isoLinks = buildEtysIsolationLinks(etysSite, corridorFlows);
  const { links: stationLinks, stations: connectedStations } = buildConnectedStationSpurs(
    [gsp.id, gsp.etys_site_id],
    `${gsp.name} GSP`
  );
  isoLinks.push(...stationLinks);

  const downstreamBsps = [...childSubs]
    .filter((c) => !c.traced && c.tier === "bsp")
    .slice(0, 12);

  // Include 66/33 kV primaries fed directly by this GSP (matching the map's feeder cones)
  const directPrimaries = [];
  const seenDirectIds = new Set();
  for (const pid of getPrimaryIdsByUpstreamHub("gsp", gsp.id)) {
    const p = state.primarySubsById.get(Number(pid));
    if (p && !seenDirectIds.has(p.id)) {
      seenDirectIds.add(p.id);
      directPrimaries.push(p);
    }
  }
  for (const c of childSubs) {
    if (c.tier !== "primary" || c.parent_bsp_id != null || seenDirectIds.has(c.id)) continue;
    const chHub = getPrimaryUpstreamHub(c.id);
    if (!chHub || (chHub.kind === "gsp" && (chHub.gspId === gsp.id || chHub.id === gsp.id))) {
      seenDirectIds.add(c.id);
      directPrimaries.push(c);
    }
  }

  // Allocate the GSP's actual live demand proportionally across downstream distribution links
  // instead of injecting hardcoded dummy MW values.
  const effectiveGspMw =
    etysSite && Array.isArray(etysSite.gsp_ids) && etysSite.gsp_ids.length === 1 && Array.isArray(etysSiteFlow)
      ? Math.max(0, Number(etysSiteFlow[1] || 0))
      : Math.max(0, Number(demandMw || 0));
  const totalDownstreamCount = Math.max(1, downstreamBsps.length + directPrimaries.slice(0, 28).length);
  const estDownstreamShareMw = Math.max(1, effectiveGspMw / totalDownstreamCount);

  for (const child of downstreamBsps) {
    isoLinks.push({
      dir: "out",
      kv: Number(child.kv || 132),
      from: [gsp.lon, gsp.lat],
      to: [child.lon, child.lat],
      mw: estDownstreamShareMw,
      title: `${gsp.name} GSP → ${child.name}`,
      mw_label: `Est. ~${Math.round(estDownstreamShareMw)} MW (${child.v_label || `${child.kv} kV`})`,
      sub: "Downstream 132 kV / subsea BSP feeder",
    });
  }

  for (const child of directPrimaries.slice(0, 28)) {
    const childHub = getPrimaryUpstreamHub(child.id);
    const childTap = childHub?.tap ? [childHub.tap.lon, childHub.tap.lat] : null;
    isoLinks.push({
      dir: "out",
      kv: Number(child.kv || 33),
      from: [gsp.lon, gsp.lat],
      to: [child.lon, child.lat],
      tapPoint: childTap,
      straightFeeder: !childTap && !child.traced,
      mw: estDownstreamShareMw,
      title: `${gsp.name} GSP → ${child.name}`,
      mw_label: `Est. ~${Math.round(estDownstreamShareMw)} MW (${child.v_label || `${child.kv} kV`})`,
      sub: "Downstream 66/33 kV Primary Substation (direct GSP feeder)",
    });
  }

  // Merge any dynamically cone-linked direct primaries into the drawer list too
  const drawerChildSubs = [...childSubs];
  const drawerChildIds = new Set(drawerChildSubs.map((c) => c.id));
  for (const dp of directPrimaries) {
    if (!drawerChildIds.has(dp.id)) {
      drawerChildIds.add(dp.id);
      drawerChildSubs.push(dp);
    }
  }

  setNodeFlowIsolation(map, {
    dimBackground: state.spotlightDim,
    links: isoLinks,
    gspId: gsp.id,
    gspName: gsp.name,
  });
  schematic.setSelection(
    {
      kind: "gsp",
      id: gsp.id,
      siteId: gsp.etys_site_id || null,
      label: `${gsp.name} GSP`,
      chainText: `◆ ${gsp.name} GSP (~${Math.round(Number(demandMw || 0))} MW demand${etysSite ? ` · ${etysSite.max_kv} kV` : ""})`,
    },
    !fromRefresh && schematic.isVisible()
  );

  renderGspDrawer(drawerEl, drawerContentEl, gsp, demandMw, dsoData, {
    onClose: () => selectGsp(null),
    onSelectDsoRegion: (rid) => selectDsoRegion(rid),
    childSubs: drawerChildSubs,
    etysSite,
    etysSiteFlow,
    corridorFlows,
    connectedStations,
    onSelectStation: flyToAndSelectStation,
    onOpenInSchematic: openNodeInSchematic,
    spotlightDim: state.spotlightDim,
    onToggleSpotlight: toggleNodeSpotlight,
    onSelectEtysSub: (peerId) => flyToAndSelectEtysSite(peerId),
    onSelectPrimarySub: (sid) => {
      const sub = state.primarySubsById.get(Number(sid));
      if (sub) {
        const targetZoom = sub.tier === "bsp" ? 9.5 : 11.2;
        map.flyTo({
          center: [sub.lon, sub.lat],
          zoom: Math.max(map.getZoom(), targetZoom),
          offset: getMapSafeOffset(true),
          duration: 650,
        });
      }
      selectPrimarySub(sid, { skipEnsureVisible: true });
    },
  });
  if (!fromRefresh && !skipEnsureVisible) {
    ensureTargetVisibleOnMap(gsp.lon, gsp.lat);
  }
}

function selectDsoRegion(regionId) {
  state.selectedDsoRegionId = regionId;
  state.selectedStationId = null;
  state.selectedGspId = null;
  state.selectedEtysSubId = null;
  state.selectedPrimarySubId = null;
  state.selectedBoundaryId = null;
  setSelectedStationOnMap(map, null);
  setSelectedGspOnMap(map, null);
  setSelectedEtysSubOnMap(map, null);
  setSelectedPrimarySubOnMap(map, null, null);
  setSelectedBoundaryOnMap(null);
  setSelectedIslandFeatureOnMap(map, null);
  setNodeFlowIsolation(map, null);
  setSelectedDsoRegionOnMap(map, regionId);
  schematic.setSelection(null, false);
  schematic.setSelectedDno(regionId);

  if (regionId == null || !state.liveData) {
    closeStationDrawer(drawerEl);
    return;
  }

  const dsoData = state.liveData.dno_carbon?.[String(regionId)] || null;
  const dsoMeta = getDnoRegionMetadata(regionId);
  const regionStations = (state.liveData.stations || []).filter(
    (s) => Number(s.dno_region_id) === Number(regionId)
  );
  const regionGsps = (state.gspsData?.gsps || []).filter(
    (g) => Number(g.dno_region_id) === Number(regionId)
  );
  renderDsoDrawer(drawerEl, drawerContentEl, dsoData, dsoMeta, regionStations, {
    onClose: () => selectDsoRegion(null),
    onSelectStation: (sid) => selectStation(sid),
    regionGsps,
    gspDemand: state.liveData.gsp_demand || {},
    onSelectGsp: (gid) => {
      const g = state.gspsById.get(gid);
      if (g) {
        map.flyTo({ center: [g.lon, g.lat], zoom: Math.max(map.getZoom(), 8.5), offset: getMapSafeOffset(true), duration: 700 });
      }
      selectGsp(gid, { skipEnsureVisible: true });
    },
  });
}

function selectBoundary(boundaryId, { fly = false } = {}) {
  state.selectedBoundaryId = boundaryId;
  state.selectedStationId = null;
  state.selectedDsoRegionId = null;
  state.selectedGspId = null;
  state.selectedEtysSubId = null;
  state.selectedPrimarySubId = null;
  setSelectedStationOnMap(map, null);
  setSelectedDsoRegionOnMap(map, null);
  setSelectedGspOnMap(map, null);
  setSelectedEtysSubOnMap(map, null);
  setSelectedPrimarySubOnMap(map, null, null);
  setSelectedBoundaryOnMap(boundaryId);
  setSelectedIslandFeatureOnMap(map, null);
  setNodeFlowIsolation(map, null);
  schematic.setSelection(null, false);
  schematic.setSelectedDno(null);

  if (!boundaryId) {
    closeStationDrawer(drawerEl);
    return;
  }

  const meta = getBoundaryMetadata(boundaryId) || {};
  const live = state.liveData?.boundaries?.[boundaryId] || {};
  const merged = {
    ...meta,
    ...live,
    id: boundaryId,
    name: meta.name || live.name || boundaryId,
  };

  const focusPt = getBoundaryFocusPoint(boundaryId);
  if (fly && focusPt) {
    map.flyTo({ center: focusPt, zoom: Math.max(map.getZoom(), 6.6), offset: getMapSafeOffset(true), duration: 700 });
  }

  renderBoundaryDrawer(drawerEl, drawerContentEl, merged, {
    onClose: () => selectBoundary(null),
  });
  if (!fly && focusPt) {
    ensureTargetVisibleOnMap(focusPt[0], focusPt[1]);
  }
}

function selectIslandFeature(featureId) {
  state.selectedIslandFeatureId = featureId || null;
  state.selectedStationId = null;
  state.selectedDsoRegionId = null;
  state.selectedGspId = null;
  state.selectedEtysSubId = null;
  state.selectedPrimarySubId = null;
  state.selectedBoundaryId = null;
  state.userLocationDrawerOpen = false;
  setSelectedStationOnMap(map, null);
  setSelectedDsoRegionOnMap(map, null);
  setSelectedGspOnMap(map, null);
  setSelectedEtysSubOnMap(map, null);
  setSelectedPrimarySubOnMap(map, null, null);
  setSelectedBoundaryOnMap(null);
  setSelectedIslandFeatureOnMap(map, featureId || null);
  setNodeFlowIsolation(map, null);
  schematic.setSelection(null, false);
  schematic.setSelectedDno(null);

  if (!featureId) {
    closeStationDrawer(drawerEl);
    return;
  }
  const item = state.islandFeaturesById?.get(featureId) || null;
  if (!item) {
    closeStationDrawer(drawerEl);
    return;
  }
  renderIslandDrawer(drawerEl, drawerContentEl, item, {
    onClose: () => selectIslandFeature(null),
  });
  if (typeof item.lon === "number" && typeof item.lat === "number") {
    ensureTargetVisibleOnMap(item.lon, item.lat);
  }
}

function selectEuropeZone(zoneId) {
  state.selectedEuropeZoneId = zoneId;
  state.selectedEuropeStationId = null;
  setSelectedEuropeStationOnMap(map, null);
  setSelectedEuropeZoneOnMap(map, zoneId);
  if (!zoneId || !state.europeLiveData) {
    closeStationDrawer(drawerEl);
    return;
  }
  const zone = state.europeLiveData.zones?.[zoneId] || null;
  renderEuropeZoneDrawer(drawerEl, drawerContentEl, zone, {
    onClose: () => selectEuropeZone(null),
    onSwitchToGb: () => setViewMode("gb"),
  });
}

function selectEuropeStation(stationId) {
  state.selectedEuropeStationId = stationId;
  state.selectedEuropeZoneId = null;
  setSelectedEuropeZoneOnMap(map, null);
  setSelectedEuropeStationOnMap(map, stationId);
  if (!stationId) {
    closeStationDrawer(drawerEl);
    return;
  }
  const st = getEuropeStationById(stationId);
  if (!st) {
    closeStationDrawer(drawerEl);
    return;
  }
  const zones = Object.values(state.europeLiveData?.zones || {});
  const stCc = String(st.cc || "").toUpperCase();
  const mappedCc = stCc === "LU" ? "DE" : stCc;
  const matchingZones = zones.filter(
    (z) => String(z.country_code || "").toUpperCase() === mappedCc
  );
  let parentZone = matchingZones[0] || null;
  if (matchingZones.length > 1 && typeof st.lat === "number" && typeof st.lon === "number") {
    let bestD = Infinity;
    for (const z of matchingZones) {
      const c = getEuropeZoneCenter(z.zone_id);
      if (!c) continue;
      const d = Math.hypot((c[0] - st.lon) * Math.cos((st.lat * Math.PI) / 180), c[1] - st.lat);
      if (d < bestD) {
        bestD = d;
        parentZone = z;
      }
    }
  }
  renderEuropeStationDrawer(drawerEl, drawerContentEl, st, parentZone, {
    onClose: () => selectEuropeStation(null),
    onSelectZone: (zid) => {
      const c = getEuropeZoneCenter(zid);
      if (c) map.flyTo({ center: c, zoom: Math.max(map.getZoom(), 4.8), duration: 650 });
      selectEuropeZone(zid);
    },
  });
}

function setViewMode(mode) {
  if (mode !== "gb" && mode !== "europe") return;
  if (state.viewMode === mode) return;
  state.viewMode = mode;
  document.body.classList.toggle("europe-active", mode === "europe");
  if (mode === "europe" && schematic.isVisible()) {
    setCanvasMode("map");
  }

  // Clear active drawer selection on view switch
  state.selectedStationId = null;
  state.selectedDsoRegionId = null;
  state.selectedGspId = null;
  state.selectedEtysSubId = null;
  state.selectedPrimarySubId = null;
  state.selectedBoundaryId = null;
  state.selectedEuropeZoneId = null;
  state.selectedEuropeStationId = null;
  setSelectedStationOnMap(map, null);
  setSelectedDsoRegionOnMap(map, null);
  setSelectedGspOnMap(map, null);
  setSelectedEtysSubOnMap(map, null);
  setSelectedPrimarySubOnMap(map, null, null);
  setSelectedBoundaryOnMap(null);
  setSelectedIslandFeatureOnMap(map, null);
  setNodeFlowIsolation(map, null);
  setSelectedEuropeZoneOnMap(map, null);
  setSelectedEuropeStationOnMap(map, null);
  schematic.setSelection(null, false);
  schematic.setSelectedDno(null);
  closeStationDrawer(drawerEl);

  modeGbBtn?.classList.toggle("active", mode === "gb");
  modeEuBtn?.classList.toggle("active", mode === "europe");
  if (panelTitleEl) {
    panelTitleEl.textContent = mode === "europe" ? "European Grid" : "GB Electricity Grid";
  }

  if (state.mapLoaded) {
    map.flyTo({
      center: mode === "europe" ? EU_CENTER : GB_CENTER,
      zoom: mode === "europe" ? EU_ZOOM : GB_ZOOM,
      duration: 850,
    });
  }

  syncHeaderSubtitle();
  if (mode === "europe") {
    const euMs = Date.parse(state.europeLiveData?.updated_utc || "");
    if (!state.europeLiveData || !Number.isFinite(euMs) || Date.now() - euMs > 3 * 60 * 1000) {
      refreshEuropeSnapshot();
    }
  }
  if (state.mapLoaded) {
    const isGb = state.viewMode === "gb";
    setGridLayerVisibility(map, { ...state.gridLayers, gbActive: isGb });
    setWeatherOverlayState(map, {
      mode: state.gridLayers.weatherMode,
      gbActive: isGb,
      animate: state.gridLayers.animateFlows,
    });
    setEuropeLayerState(map, { ...state.euLayers, active: !isGb });
  }
  syncUI({ refreshMap: true });
}

function syncHeaderSubtitle() {
  if (state.viewMode === "europe") {
    if (!state.europeLiveData) {
      updatedLabelEl.textContent = "Loading European telemetry…";
      utcStampEl.textContent = "—";
      settlementStampEl.textContent = "European Grid · Keyless";
      return;
    }
    const gw =
      state.europeLiveData.summary?.total_generation_mw != null
        ? `${(Number(state.europeLiveData.summary.total_generation_mw) / 1000).toFixed(0)} GW · `
        : "";
    updatedLabelEl.textContent = `${gw}${formatRelativeTime(state.europeLiveData.updated_utc)}`;
    utcStampEl.textContent = formatUtcStamp(state.europeLiveData.updated_utc);
    settlementStampEl.textContent = `${state.europeLiveData.summary?.countries_reporting || 0} EU countries · Keyless`;
    return;
  }
  const data = state.liveData;
  if (!data) return;
  const supplyGw =
    data.fuel_mix?.summary?.total_supply_mw != null
      ? `${(Number(data.fuel_mix.summary.total_supply_mw) / 1000).toFixed(1)} GW · `
      : "";
  updatedLabelEl.textContent = `${supplyGw}${formatRelativeTime(data.updated_utc)}`;
  utcStampEl.textContent = formatUtcStamp(data.updated_utc);
  if (data.settlement_date && data.settlement_period) {
    settlementStampEl.textContent = `${data.settlement_date} · SP ${data.settlement_period}`;
  } else {
    settlementStampEl.textContent = "Auto-refresh: 2 min";
  }
}

function buildCrownDependencyStations(liveData) {
  const supplyMw = Number(liveData?.fuel_mix?.summary?.total_supply_mw || 31000);
  const demandFactor = Math.max(0.55, Math.min(1.55, supplyMw / 31000));
  const priceGbp =
    liveData?.system?.imbalance_price_gbp_mwh != null
      ? Number(liveData.system.imbalance_price_gbp_mwh)
      : null;

  // Isle of Man (Manx Utilities): ~360 GWh/yr (~41 MW avg demand) + 87 MW Pulrose CCGT
  const iomDemandMw = Math.round(41 * demandFactor);
  let iomMwToGb = -Math.max(4, Math.round(6 * demandFactor));
  if (priceGbp != null && priceGbp >= 95) {
    iomMwToGb = Math.min(36, Math.round(14 + (priceGbp - 95) * 0.1));
  } else if (priceGbp != null && priceGbp <= 45) {
    iomMwToGb = -Math.min(35, Math.round(18 * demandFactor));
  }
  const pulroseMw = Math.max(0, Math.min(87, Math.round(iomDemandMw + iomMwToGb)));

  // Guernsey (GEL): ~365 GWh/yr (~42 MW avg demand), GJ1 capped at 58–60 MW; Vale peaks above cap
  const guernseyDemandMw = Math.round(42 * demandFactor);
  const guernseyCableMw = Math.min(58, Math.max(18, Math.round(38 * demandFactor)));
  const valeMw = Math.max(0, Math.min(86, guernseyDemandMw - guernseyCableMw));

  return [
    {
      id: "pulrose-ccgt-iom",
      name: "Pulrose Power Station (Isle of Man)",
      fuel: "CCGT",
      lat: 54.1515,
      lon: -4.5025,
      dno_region_id: null,
      capacity_mw: 87.0,
      mw: pulroseMw,
      fpn_mw: pulroseMw,
      curtailed_mw: 0,
      capacity_factor: Math.round((pulroseMw / 87.0) * 1000) / 1000,
      status: pulroseMw > 0.5 ? "generating" : "offline",
      outage_mw: 0,
      bmus: [],
      estimated: true,
      operator: "Manx Utilities",
      estimated_note: `Estimated from Manx Utilities 2024/25 stats (~360 GWh/yr, ~${iomDemandMw} MW est. island demand ${iomMwToGb >= 0 ? `+ ${iomMwToGb} MW export to GB` : `− ${Math.abs(iomMwToGb)} MW import from GB`}). Pulrose (87 MW CCGT + backup diesels) operates outside the Elexon GB Balancing Mechanism.`,
    },
    {
      id: "la-collette-jersey",
      name: "La Collette Power Station (Jersey)",
      fuel: "OIL",
      lat: 49.1748,
      lon: -2.1045,
      dno_region_id: null,
      capacity_mw: 140.0,
      mw: 0,
      fpn_mw: 0,
      curtailed_mw: 0,
      capacity_factor: 0,
      status: "offline",
      outage_mw: 0,
      bmus: [],
      estimated: true,
      operator: "Jersey Electricity",
      estimated_note: "Standby / backup oil & gas-turbine plant (~140 MW). Jersey Electricity imports ~94% of annual supply from EDF France via the Normandie 1–3 subsea cables.",
    },
    {
      id: "vale-guernsey",
      name: "Vale Power Station (Guernsey)",
      fuel: "OIL",
      lat: 49.4865,
      lon: -2.5210,
      dno_region_id: null,
      capacity_mw: 86.0,
      mw: valeMw,
      fpn_mw: valeMw,
      curtailed_mw: 0,
      capacity_factor: Math.round((valeMw / 86.0) * 1000) / 1000,
      status: valeMw > 0.5 ? "generating" : "offline",
      outage_mw: 0,
      bmus: [],
      estimated: true,
      operator: "Guernsey Electricity",
      estimated_note: "Peaking / backup diesel & gas-turbine plant (~86 MW). Guernsey imports ~91–92% of electricity via the 60 MW GJ1 cable from Jersey/France, dispatching Vale during peak demand or cable outages.",
    },
  ];
}

function getAllDisplayStations(liveData) {
  const base = Array.isArray(liveData?.stations) ? liveData.stations : [];
  if (!liveData) return base;
  return [...base, ...buildCrownDependencyStations(liveData)];
}

function syncMapData() {
  if (!state.mapLoaded) return;

  if (state.gridGeoJson) {
    setStaticGridLines(map, state.gridGeoJson);
  }
  if (state.subtx132GeoJson) {
    setStatic132kvLines(map, state.subtx132GeoJson);
  }
  if (state.subtxInferredGeoJson) {
    setStaticSubtxInferred(map, state.subtxInferredGeoJson);
  }
  if (state.boundariesGeoJson) {
    setStaticBoundaries(map, state.boundariesGeoJson);
  }
  if (state.gspRegionsGeoJson) {
    setStaticGspRegions(map, state.gspRegionsGeoJson);
  }
  if (state.gspsData) {
    setStaticGsps(state.gspsData);
  }
  if (state.etysSubsData) {
    setStaticEtysSubs(state.etysSubsData);
  }
  if (state.islandGridsGeoJson) {
    setStaticIslandGrids(map, state.islandGridsGeoJson);
  }
  if (state.primarySubsData) {
    setStaticPrimarySubs(map, state.primarySubsData);
  }
  if (state.stationSpursGeoJson) {
    setStaticStationSpurs(state.stationSpursGeoJson);
  }
  if (state.flowModelData) {
    setStaticFlowModel(state.flowModelData);
  }
  if (state.euZonesGeoJson && state.euBordersGeoJson) {
    setStaticEuropeAssets(
      state.euZonesGeoJson,
      state.euBordersGeoJson,
      state.euGridGeoJson,
      state.euStationsData
    );
  }
  if (state.liveData) {
    updateStationData(map, getAllDisplayStations(state.liveData));
    updateInterconnectorFlows(map, state.liveData.fuel_mix?.interconnectors || [], {
      supplyMw: state.liveData.fuel_mix?.summary?.total_supply_mw,
      imbalancePriceGbp: state.liveData.system?.imbalance_price_gbp_mwh,
    });
    updateBoundaryFlows(map, state.liveData.boundaries || {});
    updateDnoCarbonLayer(map, state.liveData.dno_carbon || {});
    updateGspDemandLayer(map, state.liveData.gsp_demand || {});
    updateGspRegionsLayer(map, state.liveData.gsp_demand || {});
    updateEtysSubsLayer(map, state.liveData.etys_site_flows || {});
    updateCorridorFlows(map, state.liveData.corridor_flows || {});
    update132kvFlows(map, state.liveData.corridor_flows || {}, state.liveData.gsp_demand || {});
  }
  if (state.europeLiveData) {
    updateEuropeLiveData(map, state.europeLiveData, state.euLayers.mode);
  }

  const isGb = state.viewMode === "gb";
  const gbMapVis = isGbMapVisible();
  setGridLayerVisibility(map, { ...state.gridLayers, gbActive: gbMapVis });
  setWeatherOverlayState(map, {
    mode: state.gridLayers.weatherMode,
    gbActive: gbMapVis,
    animate: state.gridLayers.animateFlows,
  });
  setEuropeLayerState(map, { ...state.euLayers, active: !isGb });

  setStationFilters(map, {
    activeFuel: state.activeFuel,
    specialFilter: state.specialFilter,
    showOffline: state.showOffline,
  });
  setSelectedStationOnMap(map, state.selectedStationId);
  setSelectedDsoRegionOnMap(map, state.selectedDsoRegionId);
  setSelectedGspOnMap(map, state.selectedGspId);
  setSelectedEtysSubOnMap(map, state.selectedEtysSubId);
  setSelectedPrimarySubOnMap(
    map,
    state.selectedPrimarySubId != null ? state.primarySubsById.get(Number(state.selectedPrimarySubId)) || null : null,
    null
  );
  setSelectedBoundaryOnMap(state.selectedBoundaryId);
  setSelectedEuropeZoneOnMap(map, state.selectedEuropeZoneId);
  setSelectedEuropeStationOnMap(map, state.selectedEuropeStationId);
  syncSchematicData();
}

function syncUI({ refreshMap = true } = {}) {
  if (state.viewMode === "europe") {
    if (state.europeLiveData) {
      renderEuropeStatusStrip(statusStripContentEl, state.europeLiveData);
    } else if (statusStripContentEl) {
      statusStripContentEl.innerHTML = `
        <div class="strip-item">
          <span class="strip-label">European Grid</span>
          <span class="strip-value">Loading…</span>
        </div>
      `;
    }
    renderEuropeLeftPanel(panelBodyEl, state.europeLiveData, {
      euState: state.euLayers,
      euStationCount: state.euStationsData?.count || 0,
      onChangeEuMode: (mode) => {
        state.euLayers.mode = mode;
        if (state.mapLoaded && state.europeLiveData) {
          updateEuropeLiveData(map, state.europeLiveData, mode);
          setEuropeLayerState(map, { ...state.euLayers, active: true });
        }
        syncUI();
      },
      onToggleEuGrid: (checked) => {
        state.euLayers.showGrid = checked;
        if (state.mapLoaded) {
          setEuropeLayerState(map, { ...state.euLayers, active: true });
        }
      },
      onToggleEuStations: (checked) => {
        state.euLayers.showStations = checked;
        if (!checked && state.selectedEuropeStationId) {
          selectEuropeStation(null);
        }
        if (state.mapLoaded) {
          setEuropeLayerState(map, { ...state.euLayers, active: true });
        }
      },
      onToggleEuBorders: (checked) => {
        state.euLayers.showBorders = checked;
        if (state.mapLoaded) {
          setEuropeLayerState(map, { ...state.euLayers, active: true });
        }
      },
      onToggleAnimateFlows: (checked) => {
        state.euLayers.animateFlows = checked;
        if (state.mapLoaded) {
          setEuropeLayerState(map, { ...state.euLayers, active: true });
        }
      },
      onSelectZone: (zoneId) => {
        const c = getEuropeZoneCenter(zoneId);
        if (c) {
          map.flyTo({ center: c, zoom: Math.max(map.getZoom(), 4.8), duration: 650 });
        }
        selectEuropeZone(zoneId);
      },
      onSwitchToGb: () => setViewMode("gb"),
    });
    if (state.mapLoaded && state.europeLiveData) {
      updateEuropeLiveData(map, state.europeLiveData, state.euLayers.mode);
      setEuropeLayerState(map, { ...state.euLayers, active: true });
      setGridLayerVisibility(map, { ...state.gridLayers, gbActive: false });
      setWeatherOverlayState(map, {
        mode: state.gridLayers.weatherMode,
        gbActive: false,
        animate: state.gridLayers.animateFlows,
      });
    }
    if (state.selectedEuropeStationId) {
      selectEuropeStation(state.selectedEuropeStationId);
    } else if (state.selectedEuropeZoneId) {
      selectEuropeZone(state.selectedEuropeZoneId);
    }
    return;
  }

  if (!state.liveData) return;

  renderStatusStrip(statusStripContentEl, state.liveData);

  const clearFilteredSelectedStation = () => {
    if (!state.selectedStationId) return;
    const st = state.stationsById.get(state.selectedStationId);
    if (!st) return;
    const hiddenByFuel = Boolean(state.activeFuel && st.fuel !== state.activeFuel);
    const hiddenByCurtail = state.specialFilter === "curtailed" && !(Number(st.curtailed_mw || 0) > 0.5);
    const hiddenByOutage = state.specialFilter === "outages" && !(Number(st.outage_mw || 0) > 0.5);
    const hiddenByOffline = !state.specialFilter && !state.showOffline && st.status === "offline";
    if (hiddenByFuel || hiddenByCurtail || hiddenByOutage || hiddenByOffline) {
      selectStation(null);
    }
  };

  renderLeftPanel(panelBodyEl, state.liveData, {
    historyData: state.historyData,
    activeFuel: state.activeFuel,
    specialFilter: state.specialFilter,
    showOffline: state.showOffline,
    gridLayers: state.gridLayers,
    onToggleFuel: (fuel) => {
      state.activeFuel = state.activeFuel === fuel ? null : fuel;
      if (state.activeFuel) {
        state.specialFilter = null;
      }
      setStationFilters(map, {
        activeFuel: state.activeFuel,
        specialFilter: state.specialFilter,
        showOffline: state.showOffline,
      });
      clearFilteredSelectedStation();
      syncUI({ refreshMap: false });
    },
    onToggleSpecialFilter: (mode) => {
      state.specialFilter = state.specialFilter === mode ? null : mode;
      if (state.specialFilter) {
        state.activeFuel = null;
      }
      setStationFilters(map, {
        activeFuel: state.activeFuel,
        specialFilter: state.specialFilter,
        showOffline: state.showOffline,
      });
      clearFilteredSelectedStation();
      syncUI({ refreshMap: false });
    },
    onToggleOffline: (checked) => {
      state.showOffline = checked;
      setStationFilters(map, {
        activeFuel: state.activeFuel,
        specialFilter: state.specialFilter,
        showOffline: state.showOffline,
      });
      clearFilteredSelectedStation();
    },
    onToggleGridLayer: (key, checked) => {
      if (key in state.gridLayers) {
        state.gridLayers[key] = checked;
        if (!checked) {
          if (key === "gsps" && state.selectedGspId) selectGsp(null);
          else if (key === "etysSubs" && state.selectedEtysSubId) selectEtysSub(null);
          else if (key === "primarySubs" && state.selectedPrimarySubId != null) selectPrimarySub(null);
          else if (key === "boundaries" && state.selectedBoundaryId) selectBoundary(null);
        }
        const gbMapVis = isGbMapVisible();
        setGridLayerVisibility(map, { ...state.gridLayers, gbActive: gbMapVis });
        if (key === "animateFlows") {
          setWeatherOverlayState(map, {
            mode: state.gridLayers.weatherMode,
            gbActive: gbMapVis,
            animate: state.gridLayers.animateFlows,
          });
        }
      }
    },
    onChangeDsoMode: (mode) => {
      state.gridLayers.dsoMode = mode;
      if (mode === "off" && state.selectedDsoRegionId != null) {
        selectDsoRegion(null);
      }
      setGridLayerVisibility(map, { ...state.gridLayers, gbActive: isGbMapVisible() });
      syncUI({ refreshMap: false });
    },
    onChangeWeatherMode: (mode) => {
      state.gridLayers.weatherMode = mode || "off";
      setWeatherOverlayState(map, {
        mode: state.gridLayers.weatherMode,
        gbActive: isGbMapVisible(),
        animate: state.gridLayers.animateFlows,
      });
      syncUI({ refreshMap: false });
    },
    onFocusInterconnector: (code) => {
      const midpoint = getInterconnectorMidpoint(code);
      if (midpoint) {
        map.flyTo({ center: midpoint, zoom: Math.max(map.getZoom(), 6.3), offset: getMapSafeOffset(false), duration: 750 });
      }
    },
    onFocusBoundary: (boundaryId) => {
      selectBoundary(boundaryId, { fly: true });
    },
    onFocusCorridor: ({ lat, lon, siteId }) => {
      map.flyTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), 7.5), offset: getMapSafeOffset(true), duration: 750 });
      if (siteId && state.etysSubsById.has(siteId)) {
        const site = state.etysSubsById.get(siteId);
        if (site.is_gsp && site.gsp_ids?.length && state.gspsById.has(site.gsp_ids[0])) {
          selectGsp(site.gsp_ids[0], { skipEnsureVisible: true });
        } else {
          selectEtysSub(siteId, { skipEnsureVisible: true });
        }
      }
    },
  });

  renderFtlBottomDock(ftlBottomDockEl, state.liveData, {
    activeFuel: state.activeFuel,
    onSelectFuel: (fuel) => {
      state.activeFuel = state.activeFuel === fuel ? null : fuel;
      state.specialFilter = null;
      syncUI({ refreshMap: true });
    },
    onFocusInterconnector: (code) => {
      const midpoint = getInterconnectorMidpoint(code);
      if (midpoint) {
        map.flyTo({ center: midpoint, zoom: Math.max(map.getZoom(), 6.3), offset: getMapSafeOffset(false), duration: 750 });
      }
    },
    onFocusBoundary: (boundaryId) => {
      selectBoundary(boundaryId, { fly: true });
    },
  });

  if (state.mapLoaded && refreshMap) {
    updateStationData(map, getAllDisplayStations(state.liveData));
    updateInterconnectorFlows(map, state.liveData.fuel_mix?.interconnectors || [], {
      supplyMw: state.liveData.fuel_mix?.summary?.total_supply_mw,
      imbalancePriceGbp: state.liveData.system?.imbalance_price_gbp_mwh,
    });
    updateBoundaryFlows(map, state.liveData.boundaries || {});
    updateDnoCarbonLayer(map, state.liveData.dno_carbon || {});
    updateGspDemandLayer(map, state.liveData.gsp_demand || {});
    updateGspRegionsLayer(map, state.liveData.gsp_demand || {});
    updateEtysSubsLayer(map, state.liveData.etys_site_flows || {});
    updateCorridorFlows(map, state.liveData.corridor_flows || {});
    update132kvFlows(map, state.liveData.corridor_flows || {}, state.liveData.gsp_demand || {});
    const gbMapVis = isGbMapVisible();
    setGridLayerVisibility(map, { ...state.gridLayers, gbActive: gbMapVis });
    setWeatherOverlayState(map, {
      mode: state.gridLayers.weatherMode,
      gbActive: gbMapVis,
      animate: state.gridLayers.animateFlows,
    });
    setEuropeLayerState(map, { ...state.euLayers, active: false });
    setStationFilters(map, {
      activeFuel: state.activeFuel,
      specialFilter: state.specialFilter,
      showOffline: state.showOffline,
    });
    setSelectedStationOnMap(map, state.selectedStationId);
    setSelectedDsoRegionOnMap(map, state.selectedDsoRegionId);
    setSelectedGspOnMap(map, state.selectedGspId);
    setSelectedEtysSubOnMap(map, state.selectedEtysSubId);
  }
  syncSchematicData();

  const prevDrawerScrollTop = drawerContentEl?.querySelector(".drawer-body")?.scrollTop ?? 0;
  if (state.selectedStationId) {
    selectStation(state.selectedStationId, { fromRefresh: true });
  } else if (state.selectedGspId) {
    selectGsp(state.selectedGspId, { fromRefresh: true });
  } else if (state.selectedEtysSubId) {
    selectEtysSub(state.selectedEtysSubId, { fromRefresh: true });
  } else if (state.selectedPrimarySubId != null) {
    selectPrimarySub(state.selectedPrimarySubId, { fromRefresh: true });
  } else if (state.selectedDsoRegionId != null) {
    selectDsoRegion(state.selectedDsoRegionId);
  } else if (state.selectedBoundaryId) {
    selectBoundary(state.selectedBoundaryId);
  }
  const nextDrawerBody = drawerContentEl?.querySelector(".drawer-body");
  if (nextDrawerBody && prevDrawerScrollTop > 0) {
    nextDrawerBody.scrollTop = prevDrawerScrollTop;
  }
}

function renderError(err) {
  liveDotEl.classList.add("error");
  updatedLabelEl.textContent = "Live data unavailable";
  const hint =
    window.location.protocol === "file:"
      ? " Serve <code>site/</code> over HTTP (e.g. <code>python -m http.server 8000 --directory site</code>) because browsers block <code>fetch()</code> from <code>file://</code>."
      : " Run <code>python scripts/fetch_grid.py</code> to generate <code>site/data/live.json</code>.";
  panelBodyEl.innerHTML = `
    <div class="status-box error">
      Could not load <code>./data/live.json</code> (${escapeHtml(err.message)}).${hint}
    </div>
  `;
}

async function loadStaticAssets() {
  const [
    gridRes,
    subtxRes,
    subtxInfRes,
    boundRes,
    gspsRes,
    etysRes,
    primRes,
    flowRes,
    euZonesRes,
    euBordersRes,
    euGridRes,
    euStationsRes,
    spursRes,
    islandsRes,
    gspRegionsRes,
  ] = await Promise.allSettled([
    fetch(GRID_LINES_URL).then((r) => (r.ok ? r.json() : null)),
    fetch(SUBTX_132KV_URL).then((r) => (r.ok ? r.json() : null)),
    fetch(SUBTX_INFERRED_URL).then((r) => (r.ok ? r.json() : null)),
    fetch(BOUNDARIES_URL).then((r) => (r.ok ? r.json() : null)),
    fetch(GSPS_URL).then((r) => (r.ok ? r.json() : null)),
    fetch(ETYS_SUBS_URL).then((r) => (r.ok ? r.json() : null)),
    fetch(PRIMARY_SUBS_URL).then((r) => (r.ok ? r.json() : null)),
    fetch(FLOW_MODEL_URL).then((r) => (r.ok ? r.json() : null)),
    fetch(EU_ZONES_URL).then((r) => (r.ok ? r.json() : null)),
    fetch(EU_BORDERS_URL).then((r) => (r.ok ? r.json() : null)),
    fetch(EU_GRID_URL).then((r) => (r.ok ? r.json() : null)),
    fetch(EU_STATIONS_URL).then((r) => (r.ok ? r.json() : null)),
    fetch(STATION_SPURS_URL).then((r) => (r.ok ? r.json() : null)),
    fetch(ISLAND_GRIDS_URL).then((r) => (r.ok ? r.json() : null)),
    fetch(GSP_REGIONS_URL).then((r) => (r.ok ? r.json() : null)),
  ]);

  if (gridRes.status === "fulfilled" && gridRes.value) {
    state.gridGeoJson = gridRes.value;
  }
  if (subtxRes.status === "fulfilled" && subtxRes.value) {
    state.subtx132GeoJson = subtxRes.value;
  }
  if (subtxInfRes.status === "fulfilled" && subtxInfRes.value) {
    state.subtxInferredGeoJson = subtxInfRes.value;
  }
  if (boundRes.status === "fulfilled" && boundRes.value) {
    state.boundariesGeoJson = boundRes.value;
  }
  if (gspsRes.status === "fulfilled" && gspsRes.value) {
    state.gspsData = gspsRes.value;
    state.gspsById = new Map(
      (Array.isArray(gspsRes.value.gsps) ? gspsRes.value.gsps : []).map((g) => [g.id, g])
    );
  }
  if (etysRes.status === "fulfilled" && etysRes.value) {
    state.etysSubsData = etysRes.value;
    state.etysSubsById = new Map(
      (Array.isArray(etysRes.value.sites) ? etysRes.value.sites : []).map((s) => [s.id, s])
    );
  }
  if (primRes.status === "fulfilled" && primRes.value) {
    state.primarySubsData = primRes.value;
    state.primarySubsById = new Map();
    state.primarySubsByGsp = new Map();
    state.primarySubsByBsp = new Map();
    for (const row of Array.isArray(primRes.value.items) ? primRes.value.items : []) {
      const sub = {
        id: row[0],
        name: row[1],
        tier: row[2],
        kv: row[3],
        v_label: row[4],
        op: row[5],
        gsp_id: row[6],
        dno_id: row[7],
        lat: row[8],
        lon: row[9],
        traced: Boolean(row[10]),
        parent_bsp_id: row[11] ?? null,
      };
      state.primarySubsById.set(sub.id, sub);
      if (sub.gsp_id) {
        if (!state.primarySubsByGsp.has(sub.gsp_id)) {
          state.primarySubsByGsp.set(sub.gsp_id, []);
        }
        state.primarySubsByGsp.get(sub.gsp_id).push(sub);
      }
      if (sub.parent_bsp_id != null) {
        const bid = Number(sub.parent_bsp_id);
        if (!state.primarySubsByBsp.has(bid)) {
          state.primarySubsByBsp.set(bid, []);
        }
        state.primarySubsByBsp.get(bid).push(sub);
      }
    }
  }
  if (flowRes.status === "fulfilled" && flowRes.value) {
    state.flowModelData = flowRes.value;
  }
  if (euZonesRes.status === "fulfilled" && euZonesRes.value) {
    state.euZonesGeoJson = euZonesRes.value;
  }
  if (euBordersRes.status === "fulfilled" && euBordersRes.value) {
    state.euBordersGeoJson = euBordersRes.value;
  }
  if (euGridRes.status === "fulfilled" && euGridRes.value) {
    state.euGridGeoJson = euGridRes.value;
  }
  if (euStationsRes.status === "fulfilled" && euStationsRes.value) {
    state.euStationsData = euStationsRes.value;
  }
  if (spursRes.status === "fulfilled" && spursRes.value) {
    state.stationSpursGeoJson = spursRes.value;
  }
  if (islandsRes.status === "fulfilled" && islandsRes.value) {
    state.islandGridsGeoJson = islandsRes.value;
    const byId = new Map();
    for (const feat of islandsRes.value.features || []) {
      const p = feat?.properties || {};
      if (!p.id) continue;
      let lat = null;
      let lon = null;
      if (feat.geometry?.type === "Point" && Array.isArray(feat.geometry.coordinates)) {
        [lon, lat] = feat.geometry.coordinates;
      } else if (feat.geometry?.type === "LineString" && feat.geometry.coordinates?.length) {
        const mid = feat.geometry.coordinates[Math.floor(feat.geometry.coordinates.length / 2)];
        [lon, lat] = mid;
      }
      byId.set(p.id, { ...p, lat, lon });
    }
    state.islandFeaturesById = byId;
  }
  if (gspRegionsRes.status === "fulfilled" && gspRegionsRes.value) {
    state.gspRegionsGeoJson = gspRegionsRes.value;
  }
  syncMapData();
}

let staticAssetsPromise = null;
let staticStationsPromise = null;
let liveOverlayInFlight = false;

function ensureStaticStations() {
  if (state.staticStationsData) return Promise.resolve(state.staticStationsData);
  if (!staticStationsPromise) {
    staticStationsPromise = fetch(STATIONS_STATIC_URL)
      .then((r) => (r.ok ? r.json() : null))
      .then((val) => {
        if (val) {
          state.staticStationsData = val;
          syncSchematicData();
        } else {
          staticStationsPromise = null;
        }
        return val;
      })
      .catch(() => {
        staticStationsPromise = null;
        return null;
      });
  }
  return staticStationsPromise;
}

function pushTelemetryToAndroid(liveData) {
  if (!liveData || typeof window.AndroidBridge === "undefined") return;
  try {
    const fm = liveData.fuel_mix || {};
    const summary = fm.summary || {};
    const sys = liveData.system || {};
    const gen = Array.isArray(fm.generation)
      ? fm.generation
          .filter((g) => Number(g?.mw || 0) > 0.5)
          .map((g) => ({
            fuel_type: String(g.fuel_type || "OTHER"),
            mw: Number(g.mw || 0),
            color: String(g.color || getFuelColor(g.fuel_type) || "#94a3b8"),
          }))
      : [];
    const ics = Array.isArray(fm.interconnectors)
      ? fm.interconnectors.map((ic) => ({
          fuel_type: String(ic.fuel_type || ""),
          mw: Number(ic.mw || 0),
        }))
      : [];
    const bounds = {};
    for (const [bid, b] of Object.entries(liveData.boundaries || {})) {
      if (!b) continue;
      bounds[bid] = {
        flow_mw: b.flow_mw != null ? Number(b.flow_mw) : null,
        limit_mw: b.limit_mw != null ? Number(b.limit_mw) : null,
        util_pct: b.utilization_pct != null ? Number(b.utilization_pct) : null,
        over: Boolean(b.is_over_limit),
      };
    }
    const topStations = (Array.isArray(liveData.stations) ? liveData.stations : [])
      .filter((s) => typeof s?.lat === "number" && typeof s?.lon === "number" && Math.abs(Number(s.mw || 0)) >= 10)
      .sort((a, b) => Math.abs(Number(b.mw || 0)) - Math.abs(Number(a.mw || 0)))
      .slice(0, 64)
      .map((s) => ({
        name: String(s.name || ""),
        fuel: String(s.fuel || "OTHER"),
        mw: Math.round(Number(s.mw || 0)),
        lat: Number(s.lat),
        lon: Number(s.lon),
        curt: Number(s.curtailed_mw || 0) > 1 ? Math.round(Number(s.curtailed_mw)) : 0,
      }));
    const payload = {
      updated_utc: liveData.updated_utc || new Date().toISOString(),
      total_supply_mw: Number(summary.total_supply_mw || sys.gb_demand_mw || 0),
      total_generation_mw: Number(summary.total_generation_mw || 0),
      net_interconnector_mw: Number(summary.net_interconnector_mw || 0),
      renewable_pct: summary.renewable_pct != null ? Number(summary.renewable_pct) : null,
      low_carbon_pct: summary.low_carbon_pct != null ? Number(summary.low_carbon_pct) : null,
      frequency_hz: sys.frequency_hz != null ? Number(sys.frequency_hz) : null,
      frequency_trace: Array.isArray(sys.frequency_trace)
        ? sys.frequency_trace
            .map((p) => Number(typeof p === "number" ? p : p?.hz ?? p?.frequency))
            .filter((v) => Number.isFinite(v) && v >= 48 && v <= 52)
            .slice(-60)
        : [],
      carbon_gco2_kwh: sys.national_carbon_gco2_kwh != null ? Number(sys.national_carbon_gco2_kwh) : null,
      carbon_index: String(sys.national_carbon_index || ""),
      imbalance_price_gbp_mwh:
        sys.imbalance_price_gbp_mwh != null ? Number(sys.imbalance_price_gbp_mwh) : null,
      derated_margin_mw:
        sys.derated_margin_mw != null ? Number(sys.derated_margin_mw) : null,
      pumped_storage_mw: (() => {
        const psRow = (Array.isArray(fm.generation) ? fm.generation : []).find(
          (g) => String(g?.fuel_type || "").toUpperCase() === "PS"
        );
        return psRow && psRow.mw != null ? Number(psRow.mw) : null;
      })(),
      generation: gen,
      interconnectors: ics,
      boundaries: bounds,
      top_stations: topStations,
    };
    window.AndroidBridge.onLiveTelemetry?.(JSON.stringify(payload));
    if (typeof window.AndroidBridge.saveCachedLiveJson === "function") {
      window.AndroidBridge.saveCachedLiveJson(JSON.stringify(liveData));
    }
  } catch {
    // Ignore bridge serialization errors
  }
}

function makeStandaloneBootSkeleton() {
  return {
    updated_utc: "1970-01-01T00:00:00Z",
    settlement_date: null,
    settlement_period: null,
    system: {},
    fuel_mix: { generation: [], interconnectors: [], summary: {} },
    boundaries: {},
    dno_carbon: {},
    gsp_demand: {},
    corridor_flows: {},
    etys_site_flows: {},
    flop_transfers: [],
    pinch_points: [],
    validation: {},
    stations: [],
    meta: { stale_sections: [], standalone_boot: true },
  };
}

async function applyBrowserLiveUpgrade(forceDirect = false) {
  if (liveOverlayInFlight || !state.liveData) return false;
  const updatedMs = Date.parse(state.liveData.updated_utc || "");
  const ageMs = Number.isFinite(updatedMs) ? Date.now() - updatedMs : Infinity;
  if (!forceDirect && ageMs <= BROWSER_LIVE_MAX_AGE_MS) return false;

  liveOverlayInFlight = true;
  refreshBtn.classList.add("spinning");
  try {
    // Ensure static network models (gsps.json, flow_model.json, stations.json) have loaded
    // before running the browser DC power flow solver & Model Cross-Check validation.
    const [stationsReg] = await Promise.all([
      ensureStaticStations(),
      staticAssetsPromise || Promise.resolve(),
    ]);
    const upgraded = await fetchBrowserLiveOverlay(state.liveData, stationsReg, {
      gspsData: state.gspsData,
      flowModelData: state.flowModelData,
    });
    if (!upgraded) return false;

    state.liveData = upgraded;
    state.stationsById = new Map(
      getAllDisplayStations(upgraded).map((s) => [s.id, s])
    );
    if (!state.historyData) {
      state.historyData = { points: [] };
    }
    state.historyData = appendLiveHistoryPoint(state.historyData, upgraded);
    if (state.europeLiveData) {
      state.europeLiveData = syncLiveIrelandFlow(state.europeLiveData, upgraded);
    }
    const remainingStale = Array.isArray(upgraded.meta?.stale_sections)
      ? upgraded.meta.stale_sections
      : [];
    liveDotEl.classList.remove("error", "stale");
    if (remainingStale.length > 0) {
      liveDotEl.classList.add("stale");
      liveDotEl.title = `Using cached fallback for: ${remainingStale.join(", ")}`;
    } else {
      const feeds = upgraded.meta?.browser_refreshed_feeds?.length || 0;
      liveDotEl.title = `Live direct from Elexon BMRS, NESO & Carbon Intensity (${feeds} live feeds)`;
    }
    syncHeaderSubtitle();
    syncUI();
    pushTelemetryToAndroid(upgraded);
    return true;
  } catch (err) {
    console.warn("Direct browser live refresh skipped:", err);
    return false;
  } finally {
    liveOverlayInFlight = false;
    refreshBtn.classList.remove("spinning");
  }
}

window.__regioOnEuropeData = (eu) => {
  if (!eu || !eu.zones) return;
  state.europeLiveData = state.liveData ? syncLiveIrelandFlow(eu, state.liveData) : eu;
  if (state.viewMode === "europe") {
    syncHeaderSubtitle();
    syncUI();
  } else if (state.mapLoaded) {
    updateEuropeLiveData(map, state.europeLiveData, state.euLayers.mode);
  }
};

async function refreshEuropeSnapshot() {
  if (typeof window.AndroidBridge?.refreshEuropeLive === "function") {
    try {
      window.AndroidBridge.refreshEuropeLive();
      return;
    } catch {
      // fall through to relative fetch
    }
  }
  try {
    const resp = await fetch(`${EUROPE_LIVE_URL}?t=${Date.now()}`, { cache: "no-store" });
    if (!resp.ok) return;
    const eu = await resp.json();
    if (eu && eu.zones) {
      state.europeLiveData = state.liveData ? syncLiveIrelandFlow(eu, state.liveData) : eu;
      if (state.viewMode === "europe") {
        syncHeaderSubtitle();
        syncUI();
      }
    }
  } catch {
    // Keep existing Europe snapshot
  }
}

async function loadLiveData(forceDirect = false) {
  if (forceDirect && state.liveData) {
    await Promise.all([applyBrowserLiveUpgrade(true), refreshEuropeSnapshot()]);
    return;
  }

  refreshBtn.classList.add("spinning");
  let loadedFromSnapshot = false;
  let snapshotError = null;
  try {
    const cacheBust = Date.now();
    const [liveResp, histRes, euRes] = await Promise.all([
      fetch(`${LIVE_DATA_URL}?t=${cacheBust}`, { cache: "no-store" }).catch(() => null),
      fetch(`${HISTORY_DATA_URL}?t=${cacheBust}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch(`${EUROPE_LIVE_URL}?t=${cacheBust}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]);
    if (histRes && Array.isArray(histRes.points)) {
      state.historyData = histRes;
    }
    if (euRes && euRes.zones) {
      state.europeLiveData = euRes;
    } else if (typeof window.AndroidBridge?.getCachedEuropeJson === "function") {
      try {
        const cachedEuStr = window.AndroidBridge.getCachedEuropeJson();
        if (cachedEuStr) {
          const parsedEu = JSON.parse(cachedEuStr);
          if (parsedEu && parsedEu.zones) state.europeLiveData = parsedEu;
        }
      } catch {
        // ignore corrupt cache
      }
      if (typeof window.AndroidBridge?.refreshEuropeLive === "function") {
        window.AndroidBridge.refreshEuropeLive();
      }
    }

    let data = null;
    if (liveResp && liveResp.ok) {
      data = await liveResp.json();
    } else if (typeof window.AndroidBridge?.getCachedLiveJson === "function") {
      try {
        const cachedStr = window.AndroidBridge.getCachedLiveJson();
        if (cachedStr) data = JSON.parse(cachedStr);
      } catch {
        data = null;
      }
    }

    if (data && data.fuel_mix) {
      loadedFromSnapshot = true;
      state.liveData = data;
      state.stationsById = new Map(
        getAllDisplayStations(data).map((s) => [s.id, s])
      );

      const staleSections = Array.isArray(data.meta?.stale_sections)
        ? data.meta.stale_sections
        : [];
      liveDotEl.classList.remove("error", "stale");
      if (staleSections.length > 0) {
        liveDotEl.classList.add("stale");
        liveDotEl.title = `Using cached fallback for: ${staleSections.join(", ")}`;
      } else {
        liveDotEl.title = "All live feeds healthy";
      }

      syncHeaderSubtitle();
      syncUI();
      pushTelemetryToAndroid(data);
    } else {
      // Standalone APK / local mode without pre-baked live.json: bootstrap directly from live APIs!
      state.liveData = makeStandaloneBootSkeleton();
      updatedLabelEl.textContent = "Connecting to live GB feeds…";
      panelBodyEl.innerHTML = `
        <div class="status-box">
          Connecting directly to Elexon BMRS, NESO &amp; Carbon Intensity APIs…
        </div>
      `;
    }
  } catch (err) {
    snapshotError = err;
    state.liveData = makeStandaloneBootSkeleton();
  } finally {
    if (!liveOverlayInFlight) {
      refreshBtn.classList.remove("spinning");
    }
  }

  // Upgrade seamlessly to second-by-second live browser feeds whenever snapshot >90s old
  // (or immediately when booting standalone without live.json).
  const upgradedOk = await applyBrowserLiveUpgrade(forceDirect || !loadedFromSnapshot);
  if (!loadedFromSnapshot && !upgradedOk) {
    state.liveData = null;
    renderError(snapshotError || new Error("Could not reach live Elexon BMRS / NESO feeds"));
  }
}

window.__regioRefresh = () => loadLiveData(true);

map.on("error", (e) => {
  console.error("MapLibre error:", e?.error || e);
});

map.on("load", () => {
  try {
    state.mapLoaded = true;
    initGridAndStationLayers(map, {
      onSelectStation: (stationId) => selectStation(stationId),
      onSelectDsoRegion: (regionId) => selectDsoRegion(regionId),
      onSelectGsp: (gspId) => selectGsp(gspId),
      onSelectEtysSub: (siteId) => selectEtysSub(siteId),
      onSelectPrimarySub: (subId) => selectPrimarySub(subId),
      onSelectBoundary: (boundaryId) => selectBoundary(boundaryId),
      onSelectIslandFeature: (featureId) => selectIslandFeature(featureId),
      onClearSelection: () => {
        if (state.viewMode !== "gb") return;
        selectStation(null);
        selectDsoRegion(null);
        selectGsp(null);
        selectEtysSub(null);
        selectPrimarySub(null);
        selectBoundary(null);
        selectIslandFeature(null);
      },
    });
    initWeatherLayers(map, {
      onWeatherLoaded: () => {
        if (state.selectedStationId) {
          selectStation(state.selectedStationId, { fromRefresh: true });
        }
      },
    });
    initEuropeLayers(map, {
      onSelectZone: (zoneId) => selectEuropeZone(zoneId),
      onSelectStation: (stationId) => selectEuropeStation(stationId),
      onClearSelection: () => {
        selectEuropeZone(null);
        selectEuropeStation(null);
      },
    });
    syncMapData();
  } catch (err) {
    console.error("Map initialization failed:", err);
  }
});

modeGbBtn?.addEventListener("click", () => setViewMode("gb"));
modeEuBtn?.addEventListener("click", () => setViewMode("europe"));

refreshBtn.addEventListener("click", () => loadLiveData(true));

function setPanelCollapsed(collapsed) {
  panelEl.classList.toggle("collapsed", collapsed);
  toggleBtn.setAttribute("aria-expanded", String(!collapsed));
  toggleBtn.title = collapsed ? "Expand panel" : "Collapse panel";
  toggleBtn.setAttribute("aria-label", toggleBtn.title);
  toggleIcon.innerHTML = collapsed
    ? '<polyline points="6 9 12 15 18 9" />'
    : '<polyline points="18 15 12 9 6 15" />';
  schematic.refreshLayout?.();
}

toggleBtn.addEventListener("click", () => {
  setPanelCollapsed(!panelEl.classList.contains("collapsed"));
});

if (window.matchMedia("(max-width: 780px)").matches || getActiveThemeChoice() === "ftl-hud") {
  setPanelCollapsed(true);
}

// Keep body.drawer-open in sync with #station-drawer so mobile FTL bottom dock yields cleanly
if (drawerEl && typeof MutationObserver !== "undefined") {
  const drawerObserver = new MutationObserver(() => {
    document.body.classList.toggle("drawer-open", drawerEl.classList.contains("open"));
  });
  drawerObserver.observe(drawerEl, { attributes: true, attributeFilter: ["class"] });
}

window.addEventListener("keydown", (e) => {
  if (
    e.key === "h" &&
    schematic.isVisible() &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    !(e.target instanceof HTMLInputElement) &&
    !(e.target instanceof HTMLTextAreaElement) &&
    !(e.target instanceof HTMLSelectElement)
  ) {
    schematic.setLayoutMode(schematic.getLayoutMode() === "hierarchy" ? "geo" : "hierarchy");
    return;
  }

  if (
    e.key === "s" &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    !(e.target instanceof HTMLInputElement) &&
    !(e.target instanceof HTMLTextAreaElement) &&
    !(e.target instanceof HTMLSelectElement)
  ) {
    setCanvasMode(schematic.isVisible() ? "map" : "schematic");
    return;
  }

  if (
    e.key === "t" &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    !(e.target instanceof HTMLInputElement) &&
    !(e.target instanceof HTMLTextAreaElement) &&
    !(e.target instanceof HTMLSelectElement)
  ) {
    const cur = getActiveThemeChoice();
    const idx = VALID_THEMES.indexOf(cur);
    const nextTheme = VALID_THEMES[(idx + 1) % VALID_THEMES.length];
    applyTheme(nextTheme, true);
    if (!window.matchMedia("(max-width: 780px)").matches) {
      setPanelCollapsed(nextTheme === "ftl-hud");
    }
    return;
  }

  if (
    e.key === "Escape" &&
    (state.selectedStationId ||
      state.selectedDsoRegionId != null ||
      state.selectedGspId ||
      state.selectedEtysSubId ||
      state.selectedPrimarySubId != null ||
      state.selectedBoundaryId ||
      state.selectedEuropeZoneId ||
      state.selectedEuropeStationId ||
      state.userLocationDrawerOpen)
  ) {
    state.userLocationDrawerOpen = false;
    selectStation(null);
    selectDsoRegion(null);
    selectGsp(null);
    selectEtysSub(null);
    selectPrimarySub(null);
    selectBoundary(null);
    selectEuropeZone(null);
    selectEuropeStation(null);
  }
});

// ==========================================================================
// CURRENT LOCATION — TRACE YOUR LOCAL GB ELECTRICITY SUPPLY CHAIN
// ==========================================================================
function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInPolygonCoords(lon, lat, rings) {
  if (!Array.isArray(rings) || !rings.length || !pointInRing(lon, lat, rings[0])) return false;
  for (let i = 1; i < rings.length; i += 1) {
    if (pointInRing(lon, lat, rings[i])) return false;
  }
  return true;
}

function findOfficialGspRegionAtPoint(lat, lon) {
  const feats = state.gspRegionsGeoJson?.features;
  if (!Array.isArray(feats) || !feats.length) return null;
  for (const feat of feats) {
    const geom = feat?.geometry;
    if (!geom) continue;
    if (geom.type === "Polygon" && pointInPolygonCoords(lon, lat, geom.coordinates)) {
      return feat.properties || null;
    }
    if (geom.type === "MultiPolygon") {
      for (const poly of geom.coordinates || []) {
        if (pointInPolygonCoords(lon, lat, poly)) {
          return feat.properties || null;
        }
      }
    }
  }
  return null;
}

function resolveLocalGridSupply(lat, lon, accuracy) {
  // GB bounding check (including Scottish islands & Cornwall)
  const inGb = lat >= 49.6 && lat <= 61.2 && lon >= -8.6 && lon <= 2.4;
  const officialGspRegion = inGb ? findOfficialGspRegionAtPoint(lat, lon) : null;

  let primary = null;
  let primaryDistKm = Infinity;
  let nearestBsp = null;
  let nearestBspDistKm = Infinity;
  for (const sub of state.primarySubsById.values()) {
    if (typeof sub.lat !== "number" || typeof sub.lon !== "number") continue;
    const d = haversineKm(lat, lon, sub.lat, sub.lon);
    if (sub.tier === "bsp") {
      if (d < nearestBspDistKm) {
        nearestBspDistKm = d;
        nearestBsp = sub;
      }
    } else if (d < primaryDistKm) {
      primaryDistKm = d;
      primary = sub;
    }
  }
  if (!inGb && primaryDistKm > 80) {
    primary = null;
    primaryDistKm = null;
  }

  // Walk upstream from Primary -> BSP -> GSP -> ETYS Supergrid
  let bsp = null;
  let bspDistKm = null;
  let gsp = null;
  let gspDistKm = null;

  if (primary) {
    const parentId = primary.parent_bsp_id != null ? Number(primary.parent_bsp_id) : null;
    if (parentId != null && state.primarySubsById.has(parentId)) {
      const candidate = state.primarySubsById.get(parentId);
      if (candidate.tier === "bsp") {
        bsp = candidate;
        bspDistKm = haversineKm(lat, lon, bsp.lat, bsp.lon);
      }
    }
    const gspId = primary.gsp_id || bsp?.gsp_id || null;
    if (gspId && state.gspsById.has(gspId)) {
      gsp = state.gspsById.get(gspId);
      gspDistKm = haversineKm(lat, lon, gsp.lat, gsp.lon);
    }
  } else if (inGb && nearestBsp && nearestBspDistKm <= 60) {
    bsp = nearestBsp;
    bspDistKm = nearestBspDistKm;
    if (bsp.gsp_id && state.gspsById.has(bsp.gsp_id)) {
      gsp = state.gspsById.get(bsp.gsp_id);
      gspDistKm = haversineKm(lat, lon, gsp.lat, gsp.lon);
    }
  }

  // Prefer exact official NESO GSP catchment polygon when inside GB
  if (officialGspRegion) {
    const candIds = Array.isArray(officialGspRegion.gsp_ids)
      ? officialGspRegion.gsp_ids
      : [officialGspRegion.id];
    for (const gid of candIds) {
      if (gid && state.gspsById.has(gid)) {
        gsp = state.gspsById.get(gid);
        gspDistKm = haversineKm(lat, lon, gsp.lat, gsp.lon);
        break;
      }
    }
  }

  // Fallback: nearest GSP if neither polygon nor primary linked one
  if (!gsp && inGb) {
    let bestD = Infinity;
    for (const g of state.gspsById.values()) {
      if (typeof g.lat !== "number" || typeof g.lon !== "number") continue;
      const d = haversineKm(lat, lon, g.lat, g.lon);
      if (d < bestD) {
        bestD = d;
        gsp = g;
        gspDistKm = d;
      }
    }
  }

  // Resolve parent ETYS supergrid site & live incoming feeders
  let etysSite = null;
  if (gsp?.etys_site_id && state.etysSubsById.has(gsp.etys_site_id)) {
    etysSite = state.etysSubsById.get(gsp.etys_site_id);
  }
  const upstreamFeeders = etysSite
    ? getUpstreamFeedersForSite(etysSite, state.liveData?.corridor_flows || {})
    : [];

  // Live GSP demand
  const gspDemandEntry = gsp ? state.liveData?.gsp_demand?.[gsp.id] : null;
  const gspDemandMw =
    typeof gspDemandEntry === "number"
      ? gspDemandEntry
      : gspDemandEntry && typeof gspDemandEntry === "object"
        ? Number(gspDemandEntry.demand_mw ?? gspDemandEntry.mw ?? null)
        : null;

  // Resolve DSO region & live regional carbon intensity
  const regionId =
    primary?.dno_id ??
    bsp?.dno_id ??
    gsp?.dno_region_id ??
    etysSite?.dno_region_id ??
    null;
  const dsoMeta = regionId != null ? getDnoRegionMetadata(regionId) : null;
  const dsoLive =
    regionId != null ? state.liveData?.dno_carbon?.[String(regionId)] || null : null;

  // Closest active power station
  let nearestPlant = null;
  let nearestPlantDistKm = Infinity;
  const activeStations = getAllDisplayStations(state.liveData).filter(
    (s) => Math.abs(Number(s.mw || 0)) > 1.0 && typeof s.lat === "number" && typeof s.lon === "number"
  );
  for (const st of activeStations) {
    const d = haversineKm(lat, lon, st.lat, st.lon);
    if (d < nearestPlantDistKm) {
      nearestPlantDistKm = d;
      nearestPlant = st;
    }
  }
  if (!inGb && nearestPlantDistKm > 150) {
    nearestPlant = null;
    nearestPlantDistKm = null;
  }

  return {
    lat,
    lon,
    accuracy,
    inGb,
    primary,
    primaryDistKm: Number.isFinite(primaryDistKm) ? primaryDistKm : null,
    bsp,
    bspDistKm,
    gsp,
    gspDistKm,
    gspDemandMw: Number.isFinite(gspDemandMw) ? gspDemandMw : null,
    etysSite,
    upstreamFeeders,
    dsoMeta,
    dsoLive,
    nearestPlant,
    nearestPlantDistKm: Number.isFinite(nearestPlantDistKm) ? nearestPlantDistKm : null,
    nearestNode: primary || bsp || gsp || etysSite || null,
    nearestDistKm: primary
      ? primaryDistKm
      : bsp
        ? bspDistKm
        : gsp
          ? gspDistKm
          : null,
  };
}

function openUserLocationDrawer(trace, { fly = true } = {}) {
  if (!trace) return;
  dismissMapHoverPopup();
  state.selectedStationId = null;
  state.selectedDsoRegionId = null;
  state.selectedGspId = null;
  state.selectedEtysSubId = null;
  state.selectedPrimarySubId = null;
  state.selectedBoundaryId = null;
  state.userLocationDrawerOpen = true;
  setSelectedStationOnMap(map, null);
  setSelectedDsoRegionOnMap(map, null);
  setSelectedGspOnMap(map, null);
  setSelectedEtysSubOnMap(map, null);
  setSelectedPrimarySubOnMap(map, null);
  setSelectedBoundaryOnMap(map, null);
  setNodeFlowIsolation(map, null);

  if (window.matchMedia("(max-width: 780px)").matches && !panelEl.classList.contains("collapsed")) {
    setPanelCollapsed(true);
  }

  updateUserLocationOnMap(map, trace);
  locateMeBtn?.classList.remove("locating");
  locateMeBtn?.classList.add("active");

  if (fly && state.mapLoaded) {
    map.flyTo({
      center: [trace.lon, trace.lat],
      zoom: trace.inGb ? Math.max(map.getZoom(), 11.2) : 6.0,
      offset: getMapSafeOffset(true),
      duration: 850,
    });
  }

  renderUserLocationDrawer(drawerEl, drawerContentEl, trace, {
    onClose: () => {
      state.userLocationDrawerOpen = false;
      closeStationDrawer(drawerEl);
    },
    onSelectPrimarySub: (subId) => {
      state.userLocationDrawerOpen = false;
      selectPrimarySub(subId);
    },
    onSelectGsp: (gspId) => {
      state.userLocationDrawerOpen = false;
      selectGsp(gspId);
    },
    onSelectEtysSub: (siteId) => {
      state.userLocationDrawerOpen = false;
      selectEtysSub(siteId);
    },
    onSelectDsoRegion: (regionId) => {
      state.userLocationDrawerOpen = false;
      selectDsoRegion(regionId);
    },
    onSelectStation: (stationId) => {
      state.userLocationDrawerOpen = false;
      flyToAndSelectStation(stationId);
    },
    onSpotlightLocal: () => {
      state.userLocationDrawerOpen = false;
      if (trace.primary) {
        selectPrimarySub(trace.primary.id);
      } else if (trace.bsp) {
        selectPrimarySub(trace.bsp.id);
      } else if (trace.gsp) {
        selectGsp(trace.gsp.id);
      } else if (trace.etysSite) {
        selectEtysSub(trace.etysSite.site_id);
      }
    },
    onOpenSchematicLocal: () => {
      state.userLocationDrawerOpen = false;
      if (trace.primary) {
        selectPrimarySub(trace.primary.id, { skipEnsureVisible: true });
      } else if (trace.bsp) {
        selectPrimarySub(trace.bsp.id, { skipEnsureVisible: true });
      } else if (trace.gsp) {
        selectGsp(trace.gsp.id, { skipEnsureVisible: true });
      } else if (trace.etysSite) {
        selectEtysSub(trace.etysSite.site_id, { skipEnsureVisible: true });
      }
      openNodeInSchematic();
    },
    onRefreshLocation: () => requestUserLocation(),
    onClearLocation: () => {
      state.userLocation = null;
      state.userLocationDrawerOpen = false;
      updateUserLocationOnMap(map, null);
      locateMeBtn?.classList.remove("active", "locating");
      closeStationDrawer(drawerEl);
    },
  });
}

async function handleUserLocationFix(lat, lon, accuracy = 50) {
  if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    locateMeBtn?.classList.remove("locating");
    return;
  }
  if (state.viewMode !== "gb") setViewMode("gb");
  if (schematic.isVisible()) setCanvasMode("map");
  if (staticAssetsPromise) {
    try {
      await staticAssetsPromise;
    } catch {
      // proceed with whatever static assets loaded
    }
  }
  const trace = resolveLocalGridSupply(lat, lon, accuracy);
  state.userLocation = trace;
  openUserLocationDrawer(trace, { fly: true });
}

function handleUserLocationError(msg) {
  locateMeBtn?.classList.remove("locating");
  if (updatedLabelEl) {
    updatedLabelEl.textContent = msg || "Location unavailable";
  }
}

window.__regioOnNativeLocation = (lat, lon, accuracy) => {
  handleUserLocationFix(Number(lat), Number(lon), Number(accuracy));
};

window.__regioOnNativeLocationError = (msg) => {
  handleUserLocationError(String(msg || "Location unavailable"));
};

function requestUserLocation() {
  locateMeBtn?.classList.add("locating");
  if (window.AndroidBridge?.requestCurrentLocation) {
    try {
      window.AndroidBridge.requestCurrentLocation();
      return;
    } catch {
      // fall through to browser Geolocation API
    }
  }
  if (!navigator.geolocation) {
    handleUserLocationError("Geolocation not supported by this browser");
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      handleUserLocationFix(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
    },
    (err) => {
      handleUserLocationError(err?.message || "Location permission denied");
    },
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
  );
}

locateMeBtn?.addEventListener("click", () => {
  if (state.userLocation && !state.userLocationDrawerOpen) {
    // Re-open & re-center on existing fix, and refresh in background
    openUserLocationDrawer(state.userLocation, { fly: true });
  }
  requestUserLocation();
});

staticAssetsPromise = loadStaticAssets();
ensureStaticStations();
loadLiveData(false);
setInterval(() => {
  if (!document.hidden) {
    if (!state.liveData) {
      loadLiveData(false);
    } else {
      applyBrowserLiveUpgrade(true);
      if (state.viewMode === "europe") {
        refreshEuropeSnapshot();
      }
    }
  }
}, AUTO_REFRESH_MS);
