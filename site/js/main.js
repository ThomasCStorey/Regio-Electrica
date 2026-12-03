/**
 * Main application orchestrator for the GB Electricity Grid Map.
 */

import {
  getBoundaryFocusPoint,
  getDnoRegionMetadata,
  getInterconnectorMidpoint,
  initGridAndStationLayers,
  setGridLayerVisibility,
  setSelectedDsoRegionOnMap,
  setSelectedGspOnMap,
  setSelectedPrimarySubOnMap,
  setSelectedStationOnMap,
  setStatic132kvLines,
  setStaticBoundaries,
  setStaticFlowModel,
  setStaticGridLines,
  setStaticGsps,
  setStaticPrimarySubs,
  setStationFilters,
  updateBoundaryFlows,
  updateCorridorFlows,
  updateDnoCarbonLayer,
  updateGspDemandLayer,
  updateInterconnectorFlows,
  updateStationData,
} from "./layers.js";
import {
  getEuropeZoneCenter,
  initEuropeLayers,
  setEuropeLayerState,
  setSelectedEuropeZoneOnMap,
  setStaticEuropeAssets,
  updateEuropeLiveData,
} from "./europe_layers.js";
import {
  closeStationDrawer,
  formatRelativeTime,
  formatUtcStamp,
  renderDsoDrawer,
  renderEuropeLeftPanel,
  renderEuropeStatusStrip,
  renderEuropeZoneDrawer,
  renderGspDrawer,
  renderLeftPanel,
  renderPrimarySubDrawer,
  renderStationDrawer,
  renderStatusStrip,
} from "./panels.js";

const LIVE_DATA_URL = "./data/live.json";
const HISTORY_DATA_URL = "./data/history.json";
const EUROPE_LIVE_URL = "./data/europe_live.json";
const GRID_LINES_URL = "./static/grid_lines.geojson";
const SUBTX_132KV_URL = "./static/subtransmission_132kv.geojson";
const BOUNDARIES_URL = "./static/boundaries.geojson";
const GSPS_URL = "./static/gsps.json";
const PRIMARY_SUBS_URL = "./static/primary_substations.json";
const FLOW_MODEL_URL = "./static/flow_model.json";
const EU_ZONES_URL = "./static/europe_zones.geojson";
const EU_BORDERS_URL = "./static/europe_borders.geojson";
const AUTO_REFRESH_MS = 5 * 60 * 1000;
const GB_CENTER = [-2.5, 54.8];
const GB_ZOOM = 5.3;
const EU_CENTER = [9.5, 51.2];
const EU_ZOOM = 3.85;

const state = {
  viewMode: "gb", // "gb" | "europe"
  liveData: null,
  historyData: null,
  europeLiveData: null,
  gridGeoJson: null,
  subtx132GeoJson: null,
  boundariesGeoJson: null,
  gspsData: null,
  primarySubsData: null,
  flowModelData: null,
  euZonesGeoJson: null,
  euBordersGeoJson: null,
  stationsById: new Map(),
  gspsById: new Map(),
  primarySubsById: new Map(),
  primarySubsByGsp: new Map(),
  activeFuel: null,
  specialFilter: null,
  showOffline: true,
  gridLayers: {
    kv400: true,
    kv275: true,
    kv132: true,
    gsps: true,
    primarySubs: true,
    hvdc: true,
    construction: true,
    boundaries: true,
    dsoMode: "off", // "off" | "carbon" | "demand" | "balance"
    animateFlows: true,
  },
  euLayers: {
    mode: "price", // "price" | "carbon" | "balance"
    showBorders: true,
    animateFlows: true,
  },
  selectedStationId: null,
  selectedDsoRegionId: null,
  selectedGspId: null,
  selectedPrimarySubId: null,
  selectedEuropeZoneId: null,
  mapLoaded: false,
};

const statusStripContentEl = document.getElementById("status-strip-content");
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
const drawerEl = document.getElementById("station-drawer");
const drawerContentEl = document.getElementById("station-drawer-content");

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
  const div = document.createElement("div");
  div.textContent = String(text ?? "");
  return div.innerHTML;
}

function selectStation(stationId) {
  state.selectedStationId = stationId;
  state.selectedDsoRegionId = null;
  state.selectedGspId = null;
  state.selectedPrimarySubId = null;
  setSelectedDsoRegionOnMap(map, null);
  setSelectedGspOnMap(map, null);
  setSelectedPrimarySubOnMap(map, null, null);
  const station = stationId ? state.stationsById.get(stationId) || null : null;
  setSelectedStationOnMap(map, station ? station.id : null);
  renderStationDrawer(drawerEl, drawerContentEl, station, {
    onClose: () => selectStation(null),
  });
}

function selectPrimarySub(subId) {
  state.selectedPrimarySubId = subId;
  state.selectedStationId = null;
  state.selectedDsoRegionId = null;
  state.selectedGspId = null;
  setSelectedStationOnMap(map, null);
  setSelectedDsoRegionOnMap(map, null);
  setSelectedGspOnMap(map, null);

  const sub = subId != null ? state.primarySubsById.get(Number(subId)) || null : null;
  const parentGsp = sub?.gsp_id ? state.gspsById.get(sub.gsp_id) || null : null;
  setSelectedPrimarySubOnMap(map, sub, parentGsp);

  if (!sub) {
    closeStationDrawer(drawerEl);
    return;
  }

  const parentGspDemand = parentGsp ? state.liveData?.gsp_demand?.[parentGsp.id] ?? 0 : 0;
  const dsoData = sub.dno_id
    ? state.liveData?.dno_carbon?.[String(sub.dno_id)] || null
    : null;

  renderPrimarySubDrawer(drawerEl, drawerContentEl, sub, parentGsp, parentGspDemand, dsoData, {
    onClose: () => selectPrimarySub(null),
    onSelectGsp: (gid) => {
      const g = state.gspsById.get(gid);
      if (g) {
        map.flyTo({ center: [g.lon, g.lat], zoom: Math.max(map.getZoom(), 9.2), duration: 650 });
      }
      selectGsp(gid);
    },
    onSelectDsoRegion: (rid) => selectDsoRegion(rid),
  });
}

function selectGsp(gspId) {
  state.selectedGspId = gspId;
  state.selectedStationId = null;
  state.selectedDsoRegionId = null;
  state.selectedPrimarySubId = null;
  setSelectedStationOnMap(map, null);
  setSelectedDsoRegionOnMap(map, null);
  setSelectedPrimarySubOnMap(map, null, null);
  const gsp = gspId ? state.gspsById.get(gspId) || null : null;
  setSelectedGspOnMap(map, gsp ? gsp.id : null);

  if (!gsp) {
    closeStationDrawer(drawerEl);
    return;
  }

  const demandMw = state.liveData?.gsp_demand?.[gsp.id] ?? 0;
  const dsoData =
    gsp.dno_region_id != null
      ? state.liveData?.dno_carbon?.[String(gsp.dno_region_id)] || null
      : null;
  const childSubs = state.primarySubsByGsp.get(gsp.id) || [];

  renderGspDrawer(drawerEl, drawerContentEl, gsp, demandMw, dsoData, {
    onClose: () => selectGsp(null),
    onSelectDsoRegion: (rid) => selectDsoRegion(rid),
    childSubs,
    onSelectPrimarySub: (sid) => {
      const sub = state.primarySubsById.get(Number(sid));
      if (sub) {
        const targetZoom = sub.tier === "bsp" ? 9.5 : 11.2;
        map.flyTo({
          center: [sub.lon, sub.lat],
          zoom: Math.max(map.getZoom(), targetZoom),
          duration: 650,
        });
      }
      selectPrimarySub(sid);
    },
  });
}

function selectDsoRegion(regionId) {
  state.selectedDsoRegionId = regionId;
  state.selectedStationId = null;
  state.selectedGspId = null;
  state.selectedPrimarySubId = null;
  setSelectedStationOnMap(map, null);
  setSelectedGspOnMap(map, null);
  setSelectedPrimarySubOnMap(map, null, null);
  setSelectedDsoRegionOnMap(map, regionId);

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
        map.flyTo({ center: [g.lon, g.lat], zoom: Math.max(map.getZoom(), 8.5), duration: 700 });
      }
      selectGsp(gid);
    },
  });
}

function selectEuropeZone(zoneId) {
  state.selectedEuropeZoneId = zoneId;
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

function setViewMode(mode) {
  if (mode !== "gb" && mode !== "europe") return;
  if (state.viewMode === mode) return;
  state.viewMode = mode;

  // Clear active drawer selection on view switch
  state.selectedStationId = null;
  state.selectedDsoRegionId = null;
  state.selectedGspId = null;
  state.selectedPrimarySubId = null;
  state.selectedEuropeZoneId = null;
  setSelectedStationOnMap(map, null);
  setSelectedDsoRegionOnMap(map, null);
  setSelectedGspOnMap(map, null);
  setSelectedPrimarySubOnMap(map, null, null);
  setSelectedEuropeZoneOnMap(map, null);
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
  syncMapData();
  syncUI();
}

function syncHeaderSubtitle() {
  if (state.viewMode === "europe" && state.europeLiveData) {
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
    settlementStampEl.textContent = "Auto-refresh: 5 min";
  }
}

function syncMapData() {
  if (!state.mapLoaded) return;

  if (state.gridGeoJson) {
    setStaticGridLines(map, state.gridGeoJson);
  }
  if (state.subtx132GeoJson) {
    setStatic132kvLines(map, state.subtx132GeoJson);
  }
  if (state.boundariesGeoJson) {
    setStaticBoundaries(map, state.boundariesGeoJson);
  }
  if (state.gspsData) {
    setStaticGsps(state.gspsData);
  }
  if (state.primarySubsData) {
    setStaticPrimarySubs(map, state.primarySubsData);
  }
  if (state.flowModelData) {
    setStaticFlowModel(state.flowModelData);
  }
  if (state.euZonesGeoJson && state.euBordersGeoJson) {
    setStaticEuropeAssets(state.euZonesGeoJson, state.euBordersGeoJson);
  }
  if (state.liveData) {
    updateStationData(map, state.liveData.stations || []);
    updateInterconnectorFlows(map, state.liveData.fuel_mix?.interconnectors || []);
    updateBoundaryFlows(map, state.liveData.boundaries || {});
    updateDnoCarbonLayer(map, state.liveData.dno_carbon || {});
    updateGspDemandLayer(map, state.liveData.gsp_demand || {});
    updateCorridorFlows(map, state.liveData.corridor_flows || {});
  }
  if (state.europeLiveData) {
    updateEuropeLiveData(map, state.europeLiveData, state.euLayers.mode);
  }

  const isGb = state.viewMode === "gb";
  setGridLayerVisibility(map, { ...state.gridLayers, gbActive: isGb });
  setEuropeLayerState(map, { ...state.euLayers, active: !isGb });

  setStationFilters(map, {
    activeFuel: state.activeFuel,
    specialFilter: state.specialFilter,
    showOffline: state.showOffline,
  });
  setSelectedStationOnMap(map, state.selectedStationId);
  setSelectedDsoRegionOnMap(map, state.selectedDsoRegionId);
  setSelectedGspOnMap(map, state.selectedGspId);
  setSelectedEuropeZoneOnMap(map, state.selectedEuropeZoneId);
}

function syncUI() {
  if (state.viewMode === "europe") {
    if (state.europeLiveData) {
      renderEuropeStatusStrip(statusStripContentEl, state.europeLiveData);
    }
    renderEuropeLeftPanel(panelBodyEl, state.europeLiveData, {
      euState: state.euLayers,
      onChangeEuMode: (mode) => {
        state.euLayers.mode = mode;
        if (state.mapLoaded && state.europeLiveData) {
          updateEuropeLiveData(map, state.europeLiveData, mode);
          setEuropeLayerState(map, { ...state.euLayers, active: true });
        }
        syncUI();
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
    }
    if (state.selectedEuropeZoneId) {
      selectEuropeZone(state.selectedEuropeZoneId);
    }
    return;
  }

  if (!state.liveData) return;

  renderStatusStrip(statusStripContentEl, state.liveData);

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
      syncUI();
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
      syncUI();
    },
    onToggleOffline: (checked) => {
      state.showOffline = checked;
      setStationFilters(map, {
        activeFuel: state.activeFuel,
        specialFilter: state.specialFilter,
        showOffline: state.showOffline,
      });
    },
    onToggleGridLayer: (key, checked) => {
      if (key in state.gridLayers) {
        state.gridLayers[key] = checked;
        setGridLayerVisibility(map, { ...state.gridLayers, gbActive: state.viewMode === "gb" });
      }
    },
    onChangeDsoMode: (mode) => {
      state.gridLayers.dsoMode = mode;
      if (mode === "off" && state.selectedDsoRegionId != null) {
        selectDsoRegion(null);
      }
      setGridLayerVisibility(map, { ...state.gridLayers, gbActive: state.viewMode === "gb" });
      syncUI();
    },
    onFocusInterconnector: (code) => {
      const midpoint = getInterconnectorMidpoint(code);
      if (midpoint) {
        map.flyTo({ center: midpoint, zoom: Math.max(map.getZoom(), 6.3), duration: 750 });
      }
    },
    onFocusBoundary: (boundaryId) => {
      const pt = getBoundaryFocusPoint(boundaryId);
      if (pt) {
        map.flyTo({ center: pt, zoom: Math.max(map.getZoom(), 6.4), duration: 750 });
      }
    },
  });

  if (state.mapLoaded) {
    updateStationData(map, state.liveData.stations || []);
    updateInterconnectorFlows(map, state.liveData.fuel_mix?.interconnectors || []);
    updateBoundaryFlows(map, state.liveData.boundaries || {});
    updateDnoCarbonLayer(map, state.liveData.dno_carbon || {});
    updateGspDemandLayer(map, state.liveData.gsp_demand || {});
    updateCorridorFlows(map, state.liveData.corridor_flows || {});
    setGridLayerVisibility(map, { ...state.gridLayers, gbActive: true });
    setEuropeLayerState(map, { ...state.euLayers, active: false });
    setStationFilters(map, {
      activeFuel: state.activeFuel,
      specialFilter: state.specialFilter,
      showOffline: state.showOffline,
    });
    setSelectedStationOnMap(map, state.selectedStationId);
    setSelectedDsoRegionOnMap(map, state.selectedDsoRegionId);
    setSelectedGspOnMap(map, state.selectedGspId);
  }

  if (state.selectedStationId) {
    const updatedStation = state.stationsById.get(state.selectedStationId) || null;
    if (updatedStation) {
      renderStationDrawer(drawerEl, drawerContentEl, updatedStation, {
        onClose: () => selectStation(null),
      });
    } else {
      closeStationDrawer(drawerEl);
    }
  } else if (state.selectedGspId) {
    selectGsp(state.selectedGspId);
  } else if (state.selectedPrimarySubId != null) {
    selectPrimarySub(state.selectedPrimarySubId);
  } else if (state.selectedDsoRegionId != null) {
    selectDsoRegion(state.selectedDsoRegionId);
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
  const [gridRes, subtxRes, boundRes, gspsRes, primRes, flowRes, euZonesRes, euBordersRes] =
    await Promise.allSettled([
      fetch(GRID_LINES_URL).then((r) => (r.ok ? r.json() : null)),
      fetch(SUBTX_132KV_URL).then((r) => (r.ok ? r.json() : null)),
      fetch(BOUNDARIES_URL).then((r) => (r.ok ? r.json() : null)),
      fetch(GSPS_URL).then((r) => (r.ok ? r.json() : null)),
      fetch(PRIMARY_SUBS_URL).then((r) => (r.ok ? r.json() : null)),
      fetch(FLOW_MODEL_URL).then((r) => (r.ok ? r.json() : null)),
      fetch(EU_ZONES_URL).then((r) => (r.ok ? r.json() : null)),
      fetch(EU_BORDERS_URL).then((r) => (r.ok ? r.json() : null)),
    ]);

  if (gridRes.status === "fulfilled" && gridRes.value) {
    state.gridGeoJson = gridRes.value;
  }
  if (subtxRes.status === "fulfilled" && subtxRes.value) {
    state.subtx132GeoJson = subtxRes.value;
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
  if (primRes.status === "fulfilled" && primRes.value) {
    state.primarySubsData = primRes.value;
    state.primarySubsById = new Map();
    state.primarySubsByGsp = new Map();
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
      };
      state.primarySubsById.set(sub.id, sub);
      if (sub.gsp_id) {
        if (!state.primarySubsByGsp.has(sub.gsp_id)) {
          state.primarySubsByGsp.set(sub.gsp_id, []);
        }
        state.primarySubsByGsp.get(sub.gsp_id).push(sub);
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
  syncMapData();
}

async function loadLiveData() {
  refreshBtn.classList.add("spinning");
  try {
    const cacheBust = Date.now();
    const [liveResp, histRes, euRes] = await Promise.all([
      fetch(`${LIVE_DATA_URL}?t=${cacheBust}`, { cache: "no-store" }),
      fetch(`${HISTORY_DATA_URL}?t=${cacheBust}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch(`${EUROPE_LIVE_URL}?t=${cacheBust}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]);
    if (!liveResp.ok) {
      throw new Error(`HTTP ${liveResp.status}`);
    }
    const data = await liveResp.json();
    state.liveData = data;
    if (histRes && Array.isArray(histRes.points)) {
      state.historyData = histRes;
    }
    if (euRes && euRes.zones) {
      state.europeLiveData = euRes;
    }
    state.stationsById = new Map(
      (Array.isArray(data.stations) ? data.stations : []).map((s) => [s.id, s])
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
  } catch (err) {
    renderError(err);
  } finally {
    refreshBtn.classList.remove("spinning");
  }
}

map.on("load", () => {
  state.mapLoaded = true;
  initGridAndStationLayers(map, {
    onSelectStation: (stationId) => selectStation(stationId),
    onSelectDsoRegion: (regionId) => selectDsoRegion(regionId),
    onSelectGsp: (gspId) => selectGsp(gspId),
    onSelectPrimarySub: (subId) => selectPrimarySub(subId),
    onClearSelection: () => {
      if (state.viewMode !== "gb") return;
      selectStation(null);
      selectDsoRegion(null);
      selectGsp(null);
      selectPrimarySub(null);
    },
  });
  initEuropeLayers(map, {
    onSelectZone: (zoneId) => selectEuropeZone(zoneId),
    onClearSelection: () => selectEuropeZone(null),
  });
  syncMapData();
});

modeGbBtn?.addEventListener("click", () => setViewMode("gb"));
modeEuBtn?.addEventListener("click", () => setViewMode("europe"));

refreshBtn.addEventListener("click", loadLiveData);

function setPanelCollapsed(collapsed) {
  panelEl.classList.toggle("collapsed", collapsed);
  toggleBtn.setAttribute("aria-expanded", String(!collapsed));
  toggleBtn.title = collapsed ? "Expand panel" : "Collapse panel";
  toggleBtn.setAttribute("aria-label", toggleBtn.title);
  toggleIcon.innerHTML = collapsed
    ? '<polyline points="6 9 12 15 18 9" />'
    : '<polyline points="18 15 12 9 6 15" />';
}

toggleBtn.addEventListener("click", () => {
  setPanelCollapsed(!panelEl.classList.contains("collapsed"));
});

if (window.matchMedia("(max-width: 640px)").matches) {
  setPanelCollapsed(true);
}

window.addEventListener("keydown", (e) => {
  if (
    e.key === "Escape" &&
    (state.selectedStationId ||
      state.selectedDsoRegionId != null ||
      state.selectedGspId ||
      state.selectedPrimarySubId != null ||
      state.selectedEuropeZoneId)
  ) {
    selectStation(null);
    selectDsoRegion(null);
    selectGsp(null);
    selectPrimarySub(null);
    selectEuropeZone(null);
  }
});

loadStaticAssets();
loadLiveData();
setInterval(loadLiveData, AUTO_REFRESH_MS);
