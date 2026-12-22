/**
 * MapLibre GL JS vector layers for:
 * - Multi-mode 14-region DSO/DNO choropleth (Carbon Intensity / Demand / Net Balance)
 * - 132 kV sub-transmission & Scottish transmission topology beneath GSPs
 * - GB 400 kV / 275 kV / HVDC transmission lines & directional interconnectors
 * - DC-power-flow-solved directional corridor flow animations (from generators/ICs to GSP sinks)
 * - 338 Grid Supply Point (GSP) demand sink markers
 * - Primary (B6) & lighter secondary (B2, B4, B5, B7, B7a, B8, B9, EC5, B14) NESO boundaries
 * - Power station markers with curtailment halos, REMIT outage rings, and BESS/PS styling
 */

export const FUEL_COLORS = {
  WIND: "#22c55e",
  SOLAR: "#facc15",
  NPSHYD: "#06b6d4",
  NUCLEAR: "#a855f7",
  BIOMASS: "#84cc16",
  CCGT: "#f97316",
  OCGT: "#fb923c",
  COAL: "#64748b",
  OIL: "#94a3b8",
  PS: "#3b82f6",
  BESS: "#14b8a6",
  OTHER: "#cbd5e1",
};

export const FUEL_LABELS = {
  WIND: "Wind",
  SOLAR: "Solar",
  NPSHYD: "Hydro",
  NUCLEAR: "Nuclear",
  BIOMASS: "Biomass",
  CCGT: "Gas (CCGT)",
  OCGT: "Gas (OCGT)",
  COAL: "Coal",
  OIL: "Oil",
  PS: "Pumped Storage",
  BESS: "Battery Storage",
  OTHER: "Other",
};

const STATIONS_SOURCE = "stations";
const GRID_STATIC_SOURCE = "grid-lines-static";
const SUBTX_132KV_SOURCE = "subtx-132kv-static";
const SUBTX_132KV_FLOW_SOURCE = "subtx-132kv-flows-live";
const SUBTX_INFERRED_SOURCE = "subtx-inferred-static";
const CORRIDOR_FLOWS_SOURCE = "corridor-flows-live";
const GSPS_SOURCE = "gsps-live";
const ETYS_SUBS_SOURCE = "etys-subs-live";
const PRIMARY_SUBS_SOURCE = "primary-subs-static";
const PRIMARY_FEEDERS_SOURCE = "primary-feeders-static";
const PRIMARY_LINK_SOURCE = "primary-parent-link";
const STATION_SPURS_SOURCE = "station-spurs-live";
const NODE_ISOLATION_SOURCE = "node-flow-isolation";
const NODE_ISOLATION_LABELS_SOURCE = "node-flow-isolation-labels";
const IC_LIVE_SOURCE = "interconnectors-live";
const BOUNDARIES_SOURCE = "boundaries-live";
const DNO_CARBON_SOURCE = "dno-carbon-live";
const GSP_REGIONS_SOURCE = "gsp-regions-live";
const ISLAND_GRIDS_SOURCE = "island-grids-static";

const LAYER_DNO_FILL = "dno-carbon-fill";
const LAYER_DNO_OUTLINE = "dno-carbon-outline";
const LAYER_DNO_SELECTED = "dno-selected-outline";
const LAYER_GSP_REGIONS_FILL = "gsp-regions-fill";
const LAYER_GSP_REGIONS_OUTLINE = "gsp-regions-outline";
const LAYER_GSP_REGIONS_SELECTED = "gsp-regions-selected-outline";

const LAYER_132KV_DSO = "grid-132kv-dso";
const LAYER_132KV_DSO_ANIM = "grid-132kv-dso-flow-anim";
const LAYER_132KV_SCOTLAND = "grid-132kv-scotland";
const LAYER_132KV_SCOTLAND_ANIM = "grid-132kv-scotland-flow-anim";
const LAYER_132KV_BRIDGES = "grid-132kv-healed-bridges";
const LAYER_132KV_BRIDGES_CORE = "grid-132kv-healed-bridges-core";
const LAYER_132KV_BRIDGES_ANIM = "grid-132kv-healed-bridges-anim";
const LAYER_UG_TX = "grid-ug-tx-cables";
const LAYER_UG_TX_CORE = "grid-ug-tx-cables-core";
const LAYER_UG_TX_ANIM = "grid-ug-tx-cables-anim";
const LAYER_UG_CONES = "grid-132kv-ug-cones";
const LAYER_UG_PULSES = "grid-132kv-ug-pulses";
const LAYER_PRIMARY_CONES = "grid-primary-cones";
const LAYER_PRIMARY_PULSES = "grid-primary-pulses";
const LAYER_275KV = "grid-275kv";
const LAYER_400KV_GLOW = "grid-400kv-glow";
const LAYER_400KV = "grid-400kv";
const LAYER_CONSTRUCTION = "grid-construction";
const LAYER_HVDC_DOMESTIC = "grid-hvdc-domestic";
const LAYER_CORRIDOR_FLOW_ANIM = "grid-corridor-flow-anim";
const LAYER_CORRIDOR_FLOW_ARROWS = "grid-corridor-flow-arrows";
const LAYER_IC_GLOW = "grid-ic-glow";
const LAYER_IC_LINES = "grid-ic-lines";
const LAYER_IC_ANIM = "grid-ic-flow-anim";
const LAYER_IC_ARROWS = "grid-ic-arrows";

const LAYER_ISLAND_SUBSEA_GLOW = "island-subsea-glow";
const LAYER_ISLAND_SUBSEA = "island-subsea-line";
const LAYER_ISLAND_SUBSEA_ANIM = "island-subsea-anim";
const LAYER_ISLAND_SUBSEA_LV = "island-subsea-lv";
const LAYER_ISLAND_BACKBONE = "island-backbone-line";
const LAYER_ISLAND_SELECTED = "island-selected-ring";
const LAYER_ISLAND_SUBS = "island-subs-symbols";
const LAYER_ISLAND_STATIONS = "island-stations-circles";
const LAYER_ISLAND_MICROGRIDS = "island-microgrids-circles";

const LAYER_BOUNDARIES_SECONDARY = "boundaries-secondary-line";
const LAYER_BOUNDARIES_PRIMARY_GLOW = "boundaries-primary-glow";
const LAYER_BOUNDARIES_PRIMARY = "boundaries-primary-line";

const LAYER_GSPS_SELECTED = "gsps-selected-ring";
const LAYER_GSPS = "gsps-symbols";
const LAYER_ETYS_SELECTED = "etys-selected-ring";
const LAYER_ETYS_400 = "etys-400kv-symbols";
const LAYER_ETYS_275 = "etys-275kv-symbols";
const LAYER_ETYS_132 = "etys-132kv-symbols";
const LAYER_PRIMARY_LINK = "primary-parent-link-line";
const LAYER_ISOLATE_GLOW = "node-isolate-glow";
const LAYER_ISOLATE_LINE = "node-isolate-line";
const LAYER_ISOLATE_SPECULATIVE = "node-isolate-speculative";
const LAYER_ISOLATE_ANIM = "node-isolate-anim";
const LAYER_ISOLATE_ARROWS = "node-isolate-arrows";
const LAYER_ISOLATE_LABELS = "node-isolate-labels";
const LAYER_PRIMARY_SELECTED = "primary-selected-ring";
const LAYER_PRIMARY_SUBS = "primary-subs-symbols";
const LAYER_BSP_SUBS = "bsp-subs-symbols";

const LAYER_CURTAIL_HALO = "stations-curtail-halo";
const LAYER_STATION_SPURS = "station-spurs-line";
const LAYER_STATION_SPURS_OFFLINE = "station-spurs-offline";
const LAYER_STATION_SPURS_ANIM = "station-spurs-anim";
const LAYER_OUTAGE_RING = "stations-outage-ring";
const LAYER_STORAGE_DISCHARGE = "stations-storage-discharge-ring";
const LAYER_CHARGING = "stations-charging-ring";
const LAYER_SELECTED = "stations-selected-ring";
const LAYER_CIRCLES = "stations-circles";

// Smooth marching-dash sequences advancing strictly forward (coords[0] -> coords[-1]).
const DASH_SEQUENCE_IC = [
  [0, 4, 3, 0],
  [0.5, 4, 2.5, 0],
  [1, 4, 2, 0],
  [1.5, 4, 1.5, 0],
  [2, 4, 1, 0],
  [2.5, 4, 0.5, 0],
  [3, 4],
  [0, 0.5, 3, 3.5],
  [0, 1, 3, 3],
  [0, 1.5, 3, 2.5],
  [0, 2, 3, 2],
  [0, 2.5, 3, 1.5],
  [0, 3, 3, 1],
  [0, 3.5, 3, 0.5],
];

// Uniform 20-step period-10 sequence (2.5 dash / 7.5 gap) advancing forward at constant speed.
const DASH_SEQUENCE_GRID = [
  [2.5, 7.5],
  [0, 0.5, 2.5, 7.0],
  [0, 1.0, 2.5, 6.5],
  [0, 1.5, 2.5, 6.0],
  [0, 2.0, 2.5, 5.5],
  [0, 2.5, 2.5, 5.0],
  [0, 3.0, 2.5, 4.5],
  [0, 3.5, 2.5, 4.0],
  [0, 4.0, 2.5, 3.5],
  [0, 4.5, 2.5, 3.0],
  [0, 5.0, 2.5, 2.5],
  [0, 5.5, 2.5, 2.0],
  [0, 6.0, 2.5, 1.5],
  [0, 6.5, 2.5, 1.0],
  [0, 7.0, 2.5, 0.5],
  [0, 7.5, 2.5, 0],
  [0.5, 7.5, 2.0, 0],
  [1.0, 7.5, 1.5, 0],
  [1.5, 7.5, 1.0, 0],
  [2.0, 7.5, 0.5, 0],
];

let hoverPopup = null;
let layersInitialized = false;
let rawGridFeatures = [];
let rawSubtx132Features = [];
let rawSubtxInferredFeatures = [];
let physicalOsmGraph = null;
let rawInterconnectorFeatures = [];
let rawSubseaAcFeatures = [];
let rawStationSpurFeatures = [];
let stationSpurById = new Map();
let primaryUpstreamById = new Map();
let primariesByUpstreamHub = new Map();
let rawBoundaryFeatures = [];
let rawDnoFeatures = [];
let rawGspRegionFeatures = [];
let lastGspDemandMapForRegions = null;
let gspRegionsSourceDirty = true;
let rawFlowSegments = [];
let rawSubtxSegments = [];
let rawFlowEdgesById = new Map();
let rawGspList = [];
let rawGspById = new Map();
let rawEtysSiteList = [];
let rawPrimaryPayload = null;
let currentGspsVisible = true;
let interconnectorMidpoints = new Map();
let boundaryLabelPoints = new Map();
let boundaryPropsById = new Map();
let interconnectorMarkers = [];
let boundaryMarkers = [];
let selectedBoundaryIdOnMap = null;
let onSelectBoundaryCallback = null;
let activeMapRef = null;

let currentHvdcVisible = true;
let currentBoundariesVisible = true;
let currentDsoMode = "off"; // "off" | "carbon" | "demand" | "balance"
let currentAnimateFlows = true;
let currentGbActive = true;
let currentIsolationActive = false;
let currentSpotlightDimmed = false;
const savedSpotlightOpacities = new Map();
let animFrameId = null;
let lastAnimStep = -1;
let lastGridStep = -1;

export function getFuelColor(fuelCode) {
  return FUEL_COLORS[fuelCode] || "#94a3b8";
}

export function getFuelLabel(fuelCode) {
  return FUEL_LABELS[fuelCode] || fuelCode || "Other";
}

export function getInterconnectorMidpoint(code) {
  return interconnectorMidpoints.get(code) || null;
}

export function getBoundaryFocusPoint(boundaryId) {
  return boundaryLabelPoints.get(boundaryId) || null;
}

export function getBoundaryMetadata(boundaryId) {
  return boundaryPropsById.get(boundaryId) || null;
}

export function getStationSpurMetadata(stationId) {
  return stationSpurById.get(stationId) || null;
}

export function dismissMapHoverPopup() {
  if (hoverPopup) hoverPopup.remove();
}

export function getPrimaryUpstreamHub(primaryId) {
  return primaryUpstreamById.get(Number(primaryId)) || null;
}

export function getPrimaryIdsByUpstreamHub(kind, hubId) {
  if (!kind || hubId == null || hubId === "") return [];
  return primariesByUpstreamHub.get(`${kind}:${hubId}`) || [];
}

export function getStationSpursForTarget(targetIds) {
  const idSet = new Set(
    (Array.isArray(targetIds) ? targetIds : [targetIds])
      .filter((id) => id != null && id !== "")
      .map((id) => String(id))
  );
  if (!idSet.size || !stationSpurById.size) return [];
  const matches = [];
  for (const spur of stationSpurById.values()) {
    if (spur?.target_id != null && idSet.has(String(spur.target_id))) {
      matches.push(spur);
    }
  }
  return matches;
}

function updateBoundaryMarkerZoomFade(map) {
  const m = map || activeMapRef;
  if (!m) return;
  const zoom = typeof m.getZoom === "function" ? m.getZoom() : 6;
  const isCompact = typeof window !== "undefined" && window.innerWidth <= 780;

  // Gentle zoom-based fade: labels stay readable at normal viewing zoom and only
  // fade smoothly out when genuinely zoomed far out.
  const primaryStart = isCompact ? 4.30 : 3.60;
  const primaryFull = isCompact ? 5.20 : 4.40;
  const secondaryStart = isCompact ? 4.60 : 3.90;
  const secondaryFull = isCompact ? 5.50 : 4.70;

  for (const marker of boundaryMarkers) {
    const el = marker.getElement();
    if (!el) continue;
    if (!currentGbActive || !currentBoundariesVisible) {
      el.style.display = "none";
      continue;
    }
    el.style.display = "";
    const isActive = Boolean(
      selectedBoundaryIdOnMap && el.dataset.boundaryId === selectedBoundaryIdOnMap
    );
    if (isActive) {
      el.style.setProperty("--boundary-zoom-fade", "1");
      el.style.pointerEvents = "auto";
      el.style.visibility = "visible";
      continue;
    }
    const isPrimary = el.classList.contains("primary");
    const z0 = isPrimary ? primaryStart : secondaryStart;
    const z1 = isPrimary ? primaryFull : secondaryFull;
    const fade = Math.max(0, Math.min(1, (zoom - z0) / (z1 - z0)));

    el.style.setProperty("--boundary-zoom-fade", fade.toFixed(3));
    el.style.pointerEvents = fade >= 0.18 ? "auto" : "none";
    el.style.visibility = fade <= 0.01 ? "hidden" : "visible";
  }

  // Gentle fade for HVDC & subsea AC interconnector flow badges (including Isle of Man / Channel Islands)
  const icStart = isCompact ? 4.30 : 3.60;
  const icFull = isCompact ? 5.20 : 4.40;
  const icEstStart = isCompact ? 4.60 : 3.90;
  const icEstFull = isCompact ? 5.50 : 4.70;

  for (const marker of interconnectorMarkers) {
    const el = marker.getElement();
    if (!el) continue;
    if (!currentGbActive || !currentHvdcVisible) {
      el.style.display = "none";
      continue;
    }
    el.style.display = "";
    const isEst = el.classList.contains("est");
    const z0 = isEst ? icEstStart : icStart;
    const z1 = isEst ? icEstFull : icFull;
    const fade = Math.max(0, Math.min(1, (zoom - z0) / (z1 - z0)));

    el.style.setProperty("--ic-zoom-fade", fade.toFixed(3));
    el.style.pointerEvents = fade >= 0.18 ? "auto" : "none";
    el.style.visibility = fade <= 0.01 ? "hidden" : "visible";
  }
}

export function setSelectedBoundaryOnMap(boundaryId) {
  selectedBoundaryIdOnMap = boundaryId || null;
  for (const marker of boundaryMarkers) {
    const el = marker.getElement();
    if (el) {
      el.classList.toggle("active", Boolean(selectedBoundaryIdOnMap && el.dataset.boundaryId === selectedBoundaryIdOnMap));
    }
  }
  updateBoundaryMarkerZoomFade(activeMapRef);
}

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatSignedMW(mw, forcePlus = false) {
  const rounded = Math.round(Number(mw || 0));
  const absStr = Math.abs(rounded).toLocaleString("en-GB");
  if (rounded < 0) return `−${absStr} MW`;
  if (forcePlus && rounded > 0) return `+${absStr} MW`;
  return `${absStr} MW`;
}

function createFlowArrowImage(color, size = 24) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const s = size / 24;

  ctx.clearRect(0, 0, size, size);
  ctx.beginPath();
  ctx.moveTo(5 * s, 4 * s);
  ctx.lineTo(19 * s, 12 * s);
  ctx.lineTo(5 * s, 20 * s);
  ctx.lineTo(9.5 * s, 12 * s);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = Math.max(1, 1.5 * s);
  ctx.strokeStyle = "#0b0f17";
  ctx.stroke();

  const imgData = ctx.getImageData(0, 0, size, size);
  return { width: size, height: size, data: new Uint8Array(imgData.data.buffer) };
}

function createGspDiamondImage(fillColor = "#e879f9", strokeColor = "#0b0f17") {
  const size = 24;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  ctx.clearRect(0, 0, size, size);
  ctx.beginPath();
  ctx.moveTo(12, 2.5);
  ctx.lineTo(21.5, 12);
  ctx.lineTo(12, 21.5);
  ctx.lineTo(2.5, 12);
  ctx.closePath();
  ctx.fillStyle = fillColor;
  ctx.fill();
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = strokeColor;
  ctx.stroke();

  // Inner substation busbar core dot
  ctx.beginPath();
  ctx.arc(12, 12, 2.6, 0, Math.PI * 2);
  ctx.fillStyle = "#0b0f17";
  ctx.fill();

  const imgData = ctx.getImageData(0, 0, size, size);
  return { width: size, height: size, data: new Uint8Array(imgData.data.buffer) };
}

function createSubstationSquareImage(fillColor, size = 18, withCore = true) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  ctx.clearRect(0, 0, size, size);
  const pad = 2.5;
  const w = size - pad * 2;
  ctx.fillStyle = fillColor;
  ctx.strokeStyle = "#0b0f17";
  ctx.lineWidth = 2;
  ctx.fillRect(pad, pad, w, w);
  ctx.strokeRect(pad, pad, w, w);

  if (withCore) {
    ctx.fillStyle = "#0b0f17";
    ctx.fillRect(size / 2 - 2, size / 2 - 2, 4, 4);
  }

  const imgData = ctx.getImageData(0, 0, size, size);
  return { width: size, height: size, data: new Uint8Array(imgData.data.buffer) };
}

function createEtysHexImage(fillColor, size = 22) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const cx = size / 2;
  const cy = size / 2;
  const r = size / 2 - 2.4;

  ctx.clearRect(0, 0, size, size);
  ctx.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const angle = (Math.PI / 3) * i - Math.PI / 6;
    const x = cx + r * Math.cos(angle);
    const y = cy + r * Math.sin(angle);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = fillColor;
  ctx.fill();
  ctx.lineWidth = 2.0;
  ctx.strokeStyle = "#0b0f17";
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(1.8, size * 0.11), 0, Math.PI * 2);
  ctx.fillStyle = "#0b0f17";
  ctx.fill();

  const imgData = ctx.getImageData(0, 0, size, size);
  return { width: size, height: size, data: new Uint8Array(imgData.data.buffer) };
}

function reverseGeometryCoords(geometry) {
  if (!geometry) return geometry;
  if (geometry.type === "LineString") {
    return {
      type: "LineString",
      coordinates: [...geometry.coordinates].reverse(),
    };
  }
  if (geometry.type === "MultiLineString") {
    return {
      type: "MultiLineString",
      coordinates: geometry.coordinates.map((seg) => [...seg].reverse()),
    };
  }
  return geometry;
}

export function stationsToGeoJSON(stations) {
  const features = (Array.isArray(stations) ? stations : [])
    .filter(
      (s) =>
        typeof s.lat === "number" &&
        typeof s.lon === "number" &&
        !Number.isNaN(s.lat) &&
        !Number.isNaN(s.lon)
    )
    .map((s) => {
      const mw = Number(s.mw) || 0;
      const absMw = Math.abs(mw);
      const curtailedMw = Number(s.curtailed_mw) || 0;
      const outageMw = Number(s.outage_mw) || 0;
      const fuel = s.fuel || "OTHER";
      const isStorage = fuel === "BESS" || fuel === "PS";
      return {
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: [s.lon, s.lat],
        },
        properties: {
          id: s.id,
          name: s.name,
          fuel,
          is_storage: isStorage ? 1 : 0,
          mw,
          abs_mw: absMw,
          fpn_mw: Number(s.fpn_mw) || 0,
          capacity_mw: s.capacity_mw ?? 0,
          curtailed_mw: curtailedMw,
          has_curtailment: curtailedMw > 0.5 ? 1 : 0,
          outage_mw: outageMw,
          has_outage: outageMw > 0.5 ? 1 : 0,
          outage_type: s.outage_type || "",
          outage_reason: s.outage_reason || "",
          status: s.status || "offline",
          is_active: absMw > 0.5 ? 1 : 0,
        },
      };
    });

  return {
    type: "FeatureCollection",
    features,
  };
}

function buildFuelColorMatchExpression() {
  const expr = ["match", ["get", "fuel"]];
  for (const [code, color] of Object.entries(FUEL_COLORS)) {
    expr.push(code, color);
  }
  expr.push("#94a3b8");
  return expr;
}

function buildRadiusExpression(extraPx = 0) {
  const baseAtOverviewZoom = [
    "case",
    ["==", ["get", "is_active"], 0],
    1.6 + extraPx * 0.55,
    [
      "interpolate",
      ["linear"],
      ["sqrt", ["max", 1, ["get", "abs_mw"]]],
      1, 2.3 + extraPx * 0.65,
      10, 3.9 + extraPx * 0.65,
      25, 6.2 + extraPx * 0.65,
      40, 8.6 + extraPx * 0.65,
      55, 11.0 + extraPx * 0.65,
    ],
  ];

  const baseAtLowZoom = [
    "case",
    ["==", ["get", "is_active"], 0],
    2.4 + extraPx * 0.8,
    [
      "interpolate",
      ["linear"],
      ["sqrt", ["max", 1, ["get", "abs_mw"]]],
      1, 3.5 + extraPx * 0.85,
      10, 5.8 + extraPx * 0.85,
      25, 9.4 + extraPx * 0.85,
      40, 13.0 + extraPx * 0.85,
      55, 16.5 + extraPx * 0.85,
    ],
  ];

  const baseAtHighZoom = [
    "case",
    ["==", ["get", "is_active"], 0],
    4.6 + extraPx,
    [
      "interpolate",
      ["linear"],
      ["sqrt", ["max", 1, ["get", "abs_mw"]]],
      1, 6.2 + extraPx,
      10, 10.5 + extraPx,
      25, 16.5 + extraPx,
      40, 22.5 + extraPx,
      55, 28.0 + extraPx,
    ],
  ];

  return [
    "interpolate",
    ["linear"],
    ["zoom"],
    3.8, baseAtOverviewZoom,
    5.6, baseAtLowZoom,
    10, baseAtHighZoom,
  ];
}

function getDsoFillColorExpression(mode) {
  if (mode === "demand") {
    return [
      "case",
      ["==", ["get", "est_total_demand_mw"], null],
      "rgba(51, 65, 85, 0.42)",
      [
        "interpolate",
        ["linear"],
        ["get", "est_total_demand_mw"],
        600, "#1e3a8a",
        1800, "#2563eb",
        2800, "#0ea5e9",
        3800, "#a855f7",
        4800, "#ec4899",
      ],
    ];
  }
  if (mode === "balance") {
    return [
      "case",
      ["==", ["get", "net_balance_mw"], null],
      "rgba(51, 65, 85, 0.42)",
      [
        "interpolate",
        ["linear"],
        ["get", "net_balance_mw"],
        -3500, "#ef4444",
        -1200, "#f97316",
        0, "#64748b",
        1200, "#22c55e",
        3500, "#10b981",
      ],
    ];
  }
  // Default: Carbon Intensity (gCO2/kWh)
  return [
    "case",
    ["==", ["get", "forecast"], null],
    "rgba(51, 65, 85, 0.42)",
    [
      "interpolate",
      ["linear"],
      ["get", "forecast"],
      0, "#10b981",
      70, "#84cc16",
      150, "#eab308",
      240, "#f97316",
      340, "#ef4444",
    ],
  ];
}

function startFlowAnimationLoop(map) {
  if (animFrameId !== null) return;
  if (!currentGbActive || !currentAnimateFlows || !layersInitialized) return;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reducedMotion) return;

  const isVisible = (id) =>
    map.getLayer(id) && map.getLayoutProperty(id, "visibility") !== "none";

  function tick(timestamp) {
    if (!currentGbActive || !currentAnimateFlows || !layersInitialized) {
      animFrameId = null;
      return;
    }
    if (!document.hidden) {
      const icStep = Math.floor(timestamp / 70) % DASH_SEQUENCE_IC.length;
      if (icStep !== lastAnimStep) {
        lastAnimStep = icStep;
        if (isVisible(LAYER_IC_ANIM)) {
          map.setPaintProperty(LAYER_IC_ANIM, "line-dasharray", DASH_SEQUENCE_IC[icStep]);
        }
      }
      const gridStep = Math.floor(timestamp / 95) % DASH_SEQUENCE_GRID.length;
      if (gridStep !== lastGridStep) {
        lastGridStep = gridStep;
        const dash = DASH_SEQUENCE_GRID[gridStep];
        for (const lid of [
          LAYER_CORRIDOR_FLOW_ANIM,
          LAYER_132KV_SCOTLAND_ANIM,
          LAYER_132KV_DSO_ANIM,
          LAYER_132KV_BRIDGES_ANIM,
          LAYER_UG_TX_ANIM,
          LAYER_UG_PULSES,
          LAYER_PRIMARY_PULSES,
          LAYER_STATION_SPURS_ANIM,
          LAYER_ISLAND_SUBSEA_ANIM,
        ]) {
          if (isVisible(lid)) {
            map.setPaintProperty(lid, "line-dasharray", dash);
          }
        }
        if (currentIsolationActive && isVisible(LAYER_ISOLATE_ANIM)) {
          map.setPaintProperty(LAYER_ISOLATE_ANIM, "line-dasharray", dash);
        }
      }
    }
    animFrameId = requestAnimationFrame(tick);
  }

  animFrameId = requestAnimationFrame(tick);
}

function stopFlowAnimationLoop() {
  if (animFrameId !== null) {
    cancelAnimationFrame(animFrameId);
    animFrameId = null;
  }
}

export function initGridAndStationLayers(
  map,
  {
    onSelectStation,
    onSelectDsoRegion,
    onSelectGsp,
    onSelectEtysSub,
    onSelectPrimarySub,
    onSelectBoundary,
    onSelectIslandFeature,
    onClearSelection,
  }
) {
  onSelectBoundaryCallback = onSelectBoundary || null;
  if (layersInitialized) return;

  if (!map.hasImage("flow-arrow-import")) {
    map.addImage("flow-arrow-import", createFlowArrowImage("#38bdf8"));
  }
  if (!map.hasImage("flow-arrow-export")) {
    map.addImage("flow-arrow-export", createFlowArrowImage("#fb923c"));
  }
  if (!map.hasImage("flow-arrow-grid")) {
    map.addImage("flow-arrow-grid", createFlowArrowImage("#e0f2fe", 18));
  }
  if (!map.hasImage("flow-arrow-in")) {
    map.addImage("flow-arrow-in", createFlowArrowImage("#34d399", 22));
  }
  if (!map.hasImage("flow-arrow-out")) {
    map.addImage("flow-arrow-out", createFlowArrowImage("#fb923c", 22));
  }
  if (!map.hasImage("gsp-diamond")) {
    map.addImage("gsp-diamond", createGspDiamondImage("#e879f9", "#0b0f17"));
  }
  if (!map.hasImage("etys-hex-400")) {
    map.addImage("etys-hex-400", createEtysHexImage("#38bdf8", 22));
  }
  if (!map.hasImage("etys-hex-275")) {
    map.addImage("etys-hex-275", createEtysHexImage("#a78bfa", 20));
  }
  if (!map.hasImage("etys-hex-132")) {
    map.addImage("etys-hex-132", createEtysHexImage("#2dd4bf", 18));
  }
  if (!map.hasImage("sub-bsp-square")) {
    map.addImage("sub-bsp-square", createSubstationSquareImage("#14b8a6", 18, true));
  }
  if (!map.hasImage("sub-primary-square")) {
    map.addImage("sub-primary-square", createSubstationSquareImage("#5eead4", 14, false));
  }

  map.addSource(DNO_CARBON_SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  map.addSource(GSP_REGIONS_SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  map.addSource(SUBTX_132KV_SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  map.addSource(SUBTX_132KV_FLOW_SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  map.addSource(SUBTX_INFERRED_SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  map.addSource(GRID_STATIC_SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  map.addSource(CORRIDOR_FLOWS_SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  map.addSource(IC_LIVE_SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  map.addSource(BOUNDARIES_SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  map.addSource(ISLAND_GRIDS_SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  map.addSource(PRIMARY_LINK_SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  map.addSource(STATION_SPURS_SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  map.addSource(NODE_ISOLATION_SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  map.addSource(NODE_ISOLATION_LABELS_SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  map.addSource(PRIMARY_SUBS_SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  map.addSource(PRIMARY_FEEDERS_SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  map.addSource(GSPS_SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  map.addSource(ETYS_SUBS_SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  map.addSource(STATIONS_SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });

  // --- 14-Region DSO/DNO Choropleth (below transmission & stations, OFF by default) ---

  map.addLayer({
    id: LAYER_DNO_FILL,
    type: "fill",
    source: DNO_CARBON_SOURCE,
    layout: { visibility: "none" },
    paint: {
      "fill-color": getDsoFillColorExpression("carbon"),
      "fill-opacity": 0.32,
    },
  });

  // --- 357-Region Official NESO GSP Catchment Demand Density Choropleth ---

  map.addLayer({
    id: LAYER_GSP_REGIONS_FILL,
    type: "fill",
    source: GSP_REGIONS_SOURCE,
    layout: { visibility: "none" },
    paint: {
      "fill-color": [
        "case",
        ["==", ["get", "density_mw_km2"], null],
        "rgba(30, 41, 59, 0.35)",
        [
          "interpolate",
          ["linear"],
          ["get", "density_mw_km2"],
          0.005, "#0f172a",
          0.02, "#1e3a8a",
          0.09, "#2563eb",
          0.3, "#0ea5e9",
          1.2, "#a855f7",
          4.5, "#ec4899",
          15.0, "#f43f5e",
        ],
      ],
      "fill-opacity": 0.48,
    },
  });

  map.addLayer({
    id: LAYER_GSP_REGIONS_OUTLINE,
    type: "line",
    source: GSP_REGIONS_SOURCE,
    layout: { visibility: "none" },
    paint: {
      "line-color": "rgba(148, 163, 184, 0.36)",
      "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.45, 9, 1.15],
    },
  });

  map.addLayer({
    id: LAYER_GSP_REGIONS_SELECTED,
    type: "line",
    source: GSP_REGIONS_SOURCE,
    filter: ["==", ["get", "id"], ""],
    layout: { visibility: "none" },
    paint: {
      "line-color": "#f8fafc",
      "line-width": 2.4,
      "line-opacity": 0.95,
    },
  });

  map.addLayer({
    id: LAYER_DNO_OUTLINE,
    type: "line",
    source: DNO_CARBON_SOURCE,
    layout: { visibility: "none" },
    paint: {
      "line-color": "rgba(241, 245, 249, 0.34)",
      "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.85, 9, 1.7],
    },
  });

  map.addLayer({
    id: LAYER_DNO_SELECTED,
    type: "line",
    source: DNO_CARBON_SOURCE,
    filter: ["==", ["get", "region_id"], -1],
    layout: { visibility: "none" },
    paint: {
      "line-color": "#f8fafc",
      "line-width": 2.4,
      "line-opacity": 0.95,
    },
  });

  // --- Speculative Distribution Cones (Unknown Underground Routes) ---

  // Nearly transparent tapered cones illustrating inferred underground 132 kV BSP routes
  map.addLayer({
    id: LAYER_UG_CONES,
    type: "fill",
    source: SUBTX_INFERRED_SOURCE,
    minzoom: 8.6,
    filter: ["==", ["get", "kind"], "underground_cone"],
    paint: {
      "fill-color": "#2dd4bf",
      "fill-opacity": [
        "interpolate",
        ["linear"],
        ["zoom"],
        8.6, 0.0,
        9.4, 0.12,
        11.2, 0.18,
      ],
    },
  });

  // Soft blurred pulse gliding down each speculative underground cone centreline (GSP -> unwired urban BSP)
  map.addLayer({
    id: LAYER_UG_PULSES,
    type: "line",
    source: SUBTX_INFERRED_SOURCE,
    minzoom: 8.6,
    filter: ["==", ["get", "kind"], "underground_pulse"],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": "#5eead4",
      "line-width": ["interpolate", ["linear"], ["zoom"], 8.6, 1.4, 11.2, 2.4],
      "line-blur": 0.9,
      "line-opacity": [
        "interpolate",
        ["linear"],
        ["zoom"],
        8.6, 0.0,
        9.4, 0.52,
        11.2, 0.76,
      ],
      "line-dasharray": DASH_SEQUENCE_GRID[0],
    },
  });

  // Slender translucent 66/33 kV speculative primary feeder cones & soft pulses (BSP/GSP/132kV tap -> Primary)
  map.addLayer({
    id: LAYER_PRIMARY_CONES,
    type: "fill",
    source: PRIMARY_FEEDERS_SOURCE,
    minzoom: 10.2,
    filter: ["==", ["get", "kind"], "primary_cone"],
    paint: {
      "fill-color": "#5eead4",
      "fill-opacity": [
        "interpolate",
        ["linear"],
        ["zoom"],
        10.2, 0.0,
        11.0, 0.08,
        12.5, 0.13,
      ],
    },
  });

  map.addLayer({
    id: LAYER_PRIMARY_PULSES,
    type: "line",
    source: PRIMARY_FEEDERS_SOURCE,
    minzoom: 10.2,
    filter: ["==", ["get", "kind"], "primary_pulse"],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": "#99f6e4",
      "line-width": ["interpolate", ["linear"], ["zoom"], 10.2, 0.95, 12.5, 1.75],
      "line-blur": 0.75,
      "line-opacity": [
        "interpolate",
        ["linear"],
        ["zoom"],
        10.2, 0.0,
        11.0, 0.4,
        12.5, 0.64,
      ],
      "line-dasharray": DASH_SEQUENCE_GRID[0],
    },
  });

  // --- Known Underground Cables (London-Overground Double-Rail Style + Centre Flow) ---

  // Underground transmission feeders & sealing-end cable entries (e.g. Drumcross, Kilbowie, Dinorwig):
  // London Overground parallel double-rail casing with live flow gliding straight down the center channel
  const ugTxColorExpr = [
    "case",
    [">=", ["get", "kv"], 380], "#38bdf8",
    [">=", ["get", "kv"], 250], "#a78bfa",
    "#2dd4bf",
  ];
  const ugTxAnimColorExpr = [
    "case",
    [">=", ["get", "kv"], 380], "#e0f2fe",
    [">=", ["get", "kv"], 250], "#ede9fe",
    "#ccfbf1",
  ];

  map.addLayer({
    id: LAYER_UG_TX,
    type: "line",
    source: SUBTX_INFERRED_SOURCE,
    minzoom: 6.2,
    filter: ["==", ["get", "kind"], "underground_tx"],
    layout: { "line-join": "round", "line-cap": "butt" },
    paint: {
      "line-color": ugTxColorExpr,
      "line-width": [
        "interpolate",
        ["linear"],
        ["zoom"],
        6.2, ["case", [">=", ["get", "kv"], 380], 2.2, [">=", ["get", "kv"], 250], 1.8, 1.5],
        9.5, ["case", [">=", ["get", "kv"], 380], 3.4, [">=", ["get", "kv"], 250], 2.9, 2.5],
        12.5, ["case", [">=", ["get", "kv"], 380], 4.6, [">=", ["get", "kv"], 250], 3.8, 3.2],
      ],
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 6.2, 0.0, 7.2, 0.62, 10.5, 0.88],
    },
  });

  map.addLayer({
    id: LAYER_UG_TX_CORE,
    type: "line",
    source: SUBTX_INFERRED_SOURCE,
    minzoom: 6.2,
    filter: ["==", ["get", "kind"], "underground_tx"],
    layout: { "line-join": "round", "line-cap": "butt" },
    paint: {
      "line-color": "#0b0f17",
      "line-width": [
        "interpolate",
        ["linear"],
        ["zoom"],
        6.2, ["case", [">=", ["get", "kv"], 380], 1.1, [">=", ["get", "kv"], 250], 0.9, 0.7],
        9.5, ["case", [">=", ["get", "kv"], 380], 2.0, [">=", ["get", "kv"], 250], 1.6, 1.35],
        12.5, ["case", [">=", ["get", "kv"], 380], 2.9, [">=", ["get", "kv"], 250], 2.3, 1.9],
      ],
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 6.2, 0.0, 7.2, 0.94, 10.5, 0.98],
    },
  });

  map.addLayer({
    id: LAYER_UG_TX_ANIM,
    type: "line",
    source: SUBTX_INFERRED_SOURCE,
    minzoom: 6.4,
    filter: ["==", ["get", "kind"], "underground_tx"],
    layout: { "line-join": "round", "line-cap": "butt" },
    paint: {
      "line-color": ugTxAnimColorExpr,
      "line-width": [
        "interpolate",
        ["linear"],
        ["zoom"],
        6.4, ["case", [">=", ["get", "kv"], 380], 0.8, [">=", ["get", "kv"], 250], 0.7, 0.6],
        9.5, ["case", [">=", ["get", "kv"], 380], 1.25, [">=", ["get", "kv"], 250], 1.05, 0.9],
        12.5, ["case", [">=", ["get", "kv"], 380], 1.65, [">=", ["get", "kv"], 250], 1.35, 1.1],
      ],
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 6.4, 0.0, 7.4, 0.74, 10.5, 0.92],
      "line-dasharray": DASH_SEQUENCE_GRID[0],
    },
  });

  // Buried bridge snippets healing tiny OSM 132 kV recording gaps (<= 1.2 km): slim double-rail + center flow
  map.addLayer({
    id: LAYER_132KV_BRIDGES,
    type: "line",
    source: SUBTX_INFERRED_SOURCE,
    minzoom: 7.0,
    filter: ["==", ["get", "kind"], "healed_bridge"],
    layout: { "line-join": "round", "line-cap": "butt" },
    paint: {
      "line-color": "#2dd4bf",
      "line-width": ["interpolate", ["linear"], ["zoom"], 7, 1.6, 10, 2.5, 13, 3.2],
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 7.0, 0.0, 8.0, 0.58, 10.5, 0.84],
    },
  });

  map.addLayer({
    id: LAYER_132KV_BRIDGES_CORE,
    type: "line",
    source: SUBTX_INFERRED_SOURCE,
    minzoom: 7.0,
    filter: ["==", ["get", "kind"], "healed_bridge"],
    layout: { "line-join": "round", "line-cap": "butt" },
    paint: {
      "line-color": "#0b0f17",
      "line-width": ["interpolate", ["linear"], ["zoom"], 7, 0.75, 10, 1.35, 13, 1.9],
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 7.0, 0.0, 8.0, 0.94, 10.5, 0.98],
    },
  });

  map.addLayer({
    id: LAYER_132KV_BRIDGES_ANIM,
    type: "line",
    source: SUBTX_INFERRED_SOURCE,
    minzoom: 7.2,
    filter: ["==", ["get", "kind"], "healed_bridge"],
    layout: { "line-join": "round", "line-cap": "butt" },
    paint: {
      "line-color": "#ccfbf1",
      "line-width": ["interpolate", ["linear"], ["zoom"], 7.2, 0.65, 10.5, 0.95, 13, 1.15],
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 7.2, 0.0, 8.2, 0.74, 10.5, 0.92],
      "line-dasharray": DASH_SEQUENCE_GRID[0],
    },
  });

  map.addLayer({
    id: LAYER_132KV_DSO,
    type: "line",
    source: SUBTX_132KV_SOURCE,
    filter: ["==", ["get", "role"], "dso_subtransmission"],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": "#2dd4bf",
      "line-width": ["interpolate", ["linear"], ["zoom"], 7, 0.5, 10, 1.1, 13, 1.9],
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 6.6, 0.0, 7.6, 0.34, 10, 0.6, 12, 0.78],
    },
  });

  map.addLayer({
    id: LAYER_132KV_DSO_ANIM,
    type: "line",
    source: SUBTX_132KV_FLOW_SOURCE,
    minzoom: 7.2,
    filter: ["==", ["get", "role"], "dso_subtransmission"],
    layout: { "line-join": "round", "line-cap": "butt" },
    paint: {
      "line-color": "#99f6e4",
      "line-width": [
        "interpolate",
        ["linear"],
        ["get", "abs_mw"],
        5, 0.85,
        35, 1.4,
        120, 2.2,
      ],
      "line-opacity": [
        "interpolate",
        ["linear"],
        ["zoom"],
        7.2, 0.0,
        8.2, 0.58,
        10.5, 0.82,
      ],
      "line-dasharray": DASH_SEQUENCE_GRID[0],
    },
  });

  map.addLayer({
    id: LAYER_132KV_SCOTLAND,
    type: "line",
    source: SUBTX_132KV_SOURCE,
    filter: ["==", ["get", "role"], "transmission_scotland"],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": "#67e8f9",
      "line-width": ["interpolate", ["linear"], ["zoom"], 5.5, 0.6, 8, 1.15, 11, 1.9],
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 5.0, 0.15, 6.2, 0.48, 8.5, 0.72],
    },
  });

  map.addLayer({
    id: LAYER_132KV_SCOTLAND_ANIM,
    type: "line",
    source: SUBTX_132KV_FLOW_SOURCE,
    minzoom: 6.0,
    filter: ["==", ["get", "role"], "transmission_scotland"],
    layout: { "line-join": "round", "line-cap": "butt" },
    paint: {
      "line-color": "#cffafe",
      "line-width": [
        "interpolate",
        ["linear"],
        ["get", "abs_mw"],
        10, 0.95,
        60, 1.6,
        160, 2.4,
      ],
      "line-opacity": [
        "interpolate",
        ["linear"],
        ["zoom"],
        6.0, 0.0,
        7.0, 0.58,
        9.5, 0.84,
      ],
      "line-dasharray": DASH_SEQUENCE_GRID[0],
    },
  });

  // --- Transmission Network Layers ---

  map.addLayer({
    id: LAYER_275KV,
    type: "line",
    source: GRID_STATIC_SOURCE,
    filter: ["==", ["get", "layer"], "275kv"],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": "#818cf8",
      "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.7, 7, 1.3, 10, 2.2, 13, 3.2],
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 5, 0.42, 7, 0.7, 10, 0.88],
    },
  });

  map.addLayer({
    id: LAYER_400KV_GLOW,
    type: "line",
    source: GRID_STATIC_SOURCE,
    filter: ["==", ["get", "layer"], "400kv"],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": "#38bdf8",
      "line-width": ["interpolate", ["linear"], ["zoom"], 5, 2.8, 8, 5.2, 12, 8.0],
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 5, 0.12, 8, 0.18, 12, 0.22],
      "line-blur": 3,
    },
  });

  map.addLayer({
    id: LAYER_400KV,
    type: "line",
    source: GRID_STATIC_SOURCE,
    filter: ["==", ["get", "layer"], "400kv"],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": "#38bdf8",
      "line-width": ["interpolate", ["linear"], ["zoom"], 5, 1.15, 7, 1.9, 10, 3.0, 13, 4.2],
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 5, 0.7, 7, 0.85, 10, 0.94],
    },
  });

  map.addLayer({
    id: LAYER_CONSTRUCTION,
    type: "line",
    source: GRID_STATIC_SOURCE,
    filter: ["==", ["get", "layer"], "construction"],
    layout: { "line-join": "round", "line-cap": "butt" },
    paint: {
      "line-color": "#f59e0b",
      "line-width": ["interpolate", ["linear"], ["zoom"], 5, 1.4, 8, 2.2, 12, 3.4],
      "line-dasharray": [4, 3],
      "line-opacity": 0.86,
    },
  });

  map.addLayer({
    id: LAYER_HVDC_DOMESTIC,
    type: "line",
    source: GRID_STATIC_SOURCE,
    filter: [
      "all",
      ["==", ["get", "layer"], "hvdc"],
      ["in", ["get", "hvdc_kind"], ["literal", ["domestic", "subsea_ac"]]],
    ],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": [
        "case",
        ["==", ["get", "hvdc_kind"], "subsea_ac"],
        "#22d3ee",
        "#a855f7",
      ],
      "line-width": ["interpolate", ["linear"], ["zoom"], 5, 1.8, 8, 2.8, 12, 4.0],
      "line-opacity": [
        "case",
        ["==", ["get", "hvdc_kind"], "subsea_ac"],
        0.86,
        0.74,
      ],
    },
  });

  // DC-Power-Flow-solved directional pulses along 400 kV / 275 kV / domestic HVDC corridors
  map.addLayer({
    id: LAYER_CORRIDOR_FLOW_ANIM,
    type: "line",
    source: CORRIDOR_FLOWS_SOURCE,
    layout: { "line-join": "round", "line-cap": "butt" },
    paint: {
      "line-color": [
        "case",
        [">=", ["get", "kv"], 500], "#f3e8ff",
        [">=", ["get", "kv"], 380], "#e0f2fe",
        "#c7d2fe",
      ],
      "line-width": [
        "interpolate",
        ["linear"],
        ["get", "abs_mw"],
        40, 1.1,
        400, 2.1,
        1500, 3.4,
      ],
      "line-opacity": [
        "interpolate",
        ["linear"],
        ["get", "abs_mw"],
        8, 0.22,
        250, 0.58,
        1000, 0.88,
      ],
      "line-dasharray": DASH_SEQUENCE_GRID[0],
    },
  });

  // Crisp directional flow chevrons on heavily loaded Supergrid corridors
  map.addLayer({
    id: LAYER_CORRIDOR_FLOW_ARROWS,
    type: "symbol",
    source: CORRIDOR_FLOWS_SOURCE,
    filter: ["==", ["get", "show_arrow"], 1],
    layout: {
      "symbol-placement": "line",
      "symbol-spacing": 120,
      "icon-image": "flow-arrow-grid",
      "icon-size": ["interpolate", ["linear"], ["zoom"], 5, 0.5, 8, 0.7, 11, 0.85],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "icon-rotation-alignment": "map",
    },
    paint: {
      "icon-opacity": [
        "interpolate",
        ["linear"],
        ["get", "abs_mw"],
        300, 0.55,
        1200, 0.92,
      ],
    },
  });

  map.addLayer({
    id: LAYER_IC_GLOW,
    type: "line",
    source: IC_LIVE_SOURCE,
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": [
        "match",
        ["get", "flow_dir"],
        "import", "#38bdf8",
        "export", "#fb923c",
        "#a78bfa",
      ],
      "line-width": ["interpolate", ["linear"], ["get", "abs_mw"], 0, 3.5, 1400, 9.5],
      "line-opacity": 0.25,
      "line-blur": 4,
    },
  });

  map.addLayer({
    id: LAYER_IC_LINES,
    type: "line",
    source: IC_LIVE_SOURCE,
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": [
        "match",
        ["get", "flow_dir"],
        "import", "#0284c7",
        "export", "#ea580c",
        "#64748b",
      ],
      "line-width": [
        "interpolate",
        ["linear"],
        ["get", "abs_mw"],
        0, 1.8,
        500, 3.0,
        1400, 4.5,
      ],
      "line-opacity": 0.86,
    },
  });

  // Animated directional flow dashes streaming into GB (import) or out of GB (export)
  map.addLayer({
    id: LAYER_IC_ANIM,
    type: "line",
    source: IC_LIVE_SOURCE,
    filter: ["!=", ["get", "flow_dir"], "idle"],
    layout: { "line-join": "round", "line-cap": "butt" },
    paint: {
      "line-color": [
        "match",
        ["get", "flow_dir"],
        "export", "#fed7aa",
        "#bae6fd",
      ],
      "line-width": [
        "interpolate",
        ["linear"],
        ["get", "abs_mw"],
        0, 1.8,
        500, 3.0,
        1400, 4.4,
      ],
      "line-opacity": 0.95,
      "line-dasharray": DASH_SEQUENCE_IC[0],
    },
  });

  map.addLayer({
    id: LAYER_IC_ARROWS,
    type: "symbol",
    source: IC_LIVE_SOURCE,
    filter: ["!=", ["get", "flow_dir"], "idle"],
    layout: {
      "symbol-placement": "line",
      "symbol-spacing": 75,
      "icon-image": [
        "match",
        ["get", "flow_dir"],
        "export", "flow-arrow-export",
        "flow-arrow-import",
      ],
      "icon-size": ["interpolate", ["linear"], ["zoom"], 4, 0.55, 7, 0.72, 10, 0.9],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "icon-rotation-alignment": "map",
    },
  });

  // --- NESO Thermal Constraint Boundaries (Secondary = much lighter; B6 Primary = prominent) ---

  const boundaryColorExpr = [
    "match",
    ["get", "severity"],
    "high", "#f43f5e",
    "medium", "#f59e0b",
    "normal", "#22c55e",
    "#94a3b8",
  ];

  map.addLayer({
    id: LAYER_BOUNDARIES_SECONDARY,
    type: "line",
    source: BOUNDARIES_SOURCE,
    filter: ["!=", ["get", "tier"], "primary"],
    layout: { "line-join": "round", "line-cap": "butt" },
    paint: {
      "line-color": boundaryColorExpr,
      "line-width": ["interpolate", ["linear"], ["zoom"], 5, 1.15, 9, 1.8],
      "line-dasharray": [3, 4],
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 5, 0.42, 8, 0.62],
    },
  });

  map.addLayer({
    id: LAYER_BOUNDARIES_PRIMARY_GLOW,
    type: "line",
    source: BOUNDARIES_SOURCE,
    filter: ["==", ["get", "tier"], "primary"],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": boundaryColorExpr,
      "line-width": 8,
      "line-opacity": 0.24,
      "line-blur": 4,
    },
  });

  map.addLayer({
    id: LAYER_BOUNDARIES_PRIMARY,
    type: "line",
    source: BOUNDARIES_SOURCE,
    filter: ["==", ["get", "tier"], "primary"],
    layout: { "line-join": "round", "line-cap": "butt" },
    paint: {
      "line-color": boundaryColorExpr,
      "line-width": 2.8,
      "line-dasharray": [5, 4],
      "line-opacity": 0.92,
    },
  });

  // --- British Isles Island Subsea Cables, Crown Dependency Grids & Off-Grid Microgrids ---

  map.addLayer({
    id: LAYER_ISLAND_SUBSEA_GLOW,
    type: "line",
    source: ISLAND_GRIDS_SOURCE,
    minzoom: 4.8,
    filter: ["all", ["==", ["get", "kind"], "island_cable"], ["==", ["get", "subsea"], true], [">=", ["get", "voltage_kv"], 20]],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": "#22d3ee",
      "line-width": ["interpolate", ["linear"], ["zoom"], 5, 4.5, 9, 8],
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 4.8, 0.10, 6.5, 0.22],
      "line-blur": 3,
    },
  });

  map.addLayer({
    id: LAYER_ISLAND_SUBSEA,
    type: "line",
    source: ISLAND_GRIDS_SOURCE,
    minzoom: 4.8,
    filter: ["all", ["==", ["get", "kind"], "island_cable"], ["==", ["get", "subsea"], true], [">=", ["get", "voltage_kv"], 20]],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": "#22d3ee",
      "line-width": ["interpolate", ["linear"], ["zoom"], 5, 1.4, 8, 2.3, 11, 3.0],
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 4.8, 0.45, 6.2, 0.88],
    },
  });

  map.addLayer({
    id: LAYER_ISLAND_SUBSEA_ANIM,
    type: "line",
    source: ISLAND_GRIDS_SOURCE,
    minzoom: 5.0,
    filter: ["all", ["==", ["get", "kind"], "island_cable"], ["==", ["get", "subsea"], true], [">=", ["get", "voltage_kv"], 20]],
    layout: { "line-join": "round", "line-cap": "butt" },
    paint: {
      "line-color": "#e0f2fe",
      "line-width": ["interpolate", ["linear"], ["zoom"], 5, 1.0, 9, 1.8],
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 5.0, 0.25, 6.5, 0.72],
      "line-dasharray": [0, 3, 2, 3],
    },
  });

  map.addLayer({
    id: LAYER_ISLAND_SUBSEA_LV,
    type: "line",
    source: ISLAND_GRIDS_SOURCE,
    minzoom: 7.0,
    filter: ["all", ["==", ["get", "kind"], "island_cable"], ["==", ["get", "subsea"], true], ["<", ["get", "voltage_kv"], 20]],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": "#38bdf8",
      "line-width": ["interpolate", ["linear"], ["zoom"], 7, 1.1, 10, 2.0],
      "line-dasharray": [3, 2],
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 7.0, 0.2, 8.2, 0.82],
    },
  });

  map.addLayer({
    id: LAYER_ISLAND_BACKBONE,
    type: "line",
    source: ISLAND_GRIDS_SOURCE,
    minzoom: 6.4,
    filter: ["all", ["==", ["get", "kind"], "island_cable"], ["==", ["get", "subsea"], false]],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": ["case", [">=", ["get", "voltage_kv"], 66], "#38bdf8", "#2dd4bf"],
      "line-width": ["interpolate", ["linear"], ["zoom"], 6.4, 1.0, 9.5, 2.0, 12, 2.6],
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 6.4, 0.15, 7.6, 0.76],
    },
  });

  map.addLayer({
    id: LAYER_ISLAND_SELECTED,
    type: "circle",
    source: ISLAND_GRIDS_SOURCE,
    filter: ["==", ["get", "id"], ""],
    paint: {
      "circle-radius": 13,
      "circle-color": "rgba(34, 211, 238, 0.18)",
      "circle-stroke-color": "#67e8f9",
      "circle-stroke-width": 2.2,
    },
  });

  map.addLayer({
    id: LAYER_ISLAND_SUBS,
    type: "symbol",
    source: ISLAND_GRIDS_SOURCE,
    minzoom: 7.0,
    filter: ["all", ["==", ["get", "kind"], "island_node"], ["==", ["get", "node_role"], "island_substation"]],
    layout: {
      "icon-image": "sub-primary-square",
      "icon-size": ["interpolate", ["linear"], ["zoom"], 7.0, 0.55, 10.5, 0.92],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
    },
    paint: {
      "icon-opacity": ["interpolate", ["linear"], ["zoom"], 7.0, 0.0, 8.0, 0.92],
    },
  });

  map.addLayer({
    id: LAYER_ISLAND_STATIONS,
    type: "circle",
    source: ISLAND_GRIDS_SOURCE,
    minzoom: 5.4,
    filter: ["all", ["==", ["get", "kind"], "island_node"], ["==", ["get", "node_role"], "island_station"]],
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 5.4, 3.6, 8.5, 5.8, 11.5, 7.2],
      "circle-color": [
        "match",
        ["get", "fuel"],
        "WIND", FUEL_COLORS.WIND,
        "SOLAR", FUEL_COLORS.SOLAR,
        "NPSHYD", FUEL_COLORS.NPSHYD,
        "BIOMASS", FUEL_COLORS.BIOMASS,
        "CCGT", FUEL_COLORS.CCGT,
        "OIL", FUEL_COLORS.OIL,
        "#94a3b8",
      ],
      "circle-opacity": ["interpolate", ["linear"], ["zoom"], 5.4, 0.25, 6.4, 0.92],
      "circle-stroke-color": "#22d3ee",
      "circle-stroke-width": 1.6,
    },
  });

  map.addLayer({
    id: LAYER_ISLAND_MICROGRIDS,
    type: "circle",
    source: ISLAND_GRIDS_SOURCE,
    minzoom: 5.0,
    filter: ["all", ["==", ["get", "kind"], "island_node"], ["==", ["get", "node_role"], "microgrid"]],
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 5.0, 3.8, 8.5, 6.0, 11.5, 7.6],
      "circle-color": "#10b981",
      "circle-opacity": ["interpolate", ["linear"], ["zoom"], 5.0, 0.4, 6.0, 0.94],
      "circle-stroke-color": "#a7f3d0",
      "circle-stroke-width": 2.0,
    },
  });

  // --- Zoom-Gated BSP (132 kV) & Primary Substations (66/33 kV) ---

  map.addLayer({
    id: LAYER_PRIMARY_LINK,
    type: "line",
    source: PRIMARY_LINK_SOURCE,
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": "#e879f9",
      "line-width": 2.0,
      "line-dasharray": [3, 3],
      "line-opacity": 0.88,
    },
  });

  // --- Selected Node Flow Isolation & Upstream/Downstream Spotlight ---

  map.addLayer({
    id: LAYER_ISOLATE_GLOW,
    type: "line",
    source: NODE_ISOLATION_SOURCE,
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": [
        "match",
        ["get", "dir"],
        "in", "#10b981",
        "out", "#f59e0b",
        "#64748b",
      ],
      "line-width": [
        "case",
        ["==", ["get", "speculative"], 1],
        7.5,
        [
          "interpolate",
          ["linear"],
          ["get", "abs_mw"],
          0, 6.5,
          200, 9.0,
          1200, 14.0,
        ],
      ],
      "line-opacity": [
        "case",
        ["==", ["get", "speculative"], 1],
        0.26,
        0.3,
      ],
      "line-blur": 4.5,
    },
  });

  map.addLayer({
    id: LAYER_ISOLATE_SPECULATIVE,
    type: "line",
    source: NODE_ISOLATION_SOURCE,
    filter: ["==", ["get", "speculative"], 1],
    layout: { "line-join": "round", "line-cap": "butt" },
    paint: {
      "line-color": [
        "match",
        ["get", "dir"],
        "in", "#34d399",
        "out", "#fb923c",
        "#94a3b8",
      ],
      "line-width": [
        "interpolate",
        ["linear"],
        ["get", "abs_mw"],
        0, 2.2,
        200, 3.0,
        1200, 4.0,
      ],
      "line-dasharray": [3.5, 2.5],
      "line-opacity": 0.88,
    },
  });

  map.addLayer({
    id: LAYER_ISOLATE_LINE,
    type: "line",
    source: NODE_ISOLATION_SOURCE,
    filter: ["!=", ["get", "speculative"], 1],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": [
        "match",
        ["get", "dir"],
        "in", "#34d399",
        "out", "#fb923c",
        "#94a3b8",
      ],
      "line-width": [
        "interpolate",
        ["linear"],
        ["get", "abs_mw"],
        0, 2.0,
        200, 3.0,
        1200, 4.8,
      ],
      "line-opacity": 0.94,
    },
  });

  map.addLayer({
    id: LAYER_ISOLATE_ANIM,
    type: "line",
    source: NODE_ISOLATION_SOURCE,
    filter: ["!=", ["get", "dir"], "idle"],
    layout: { "line-join": "round", "line-cap": "butt" },
    paint: {
      "line-color": [
        "case",
        ["==", ["get", "dir"], "in"],
        "#d1fae5",
        "#ffedd5",
      ],
      "line-width": [
        "case",
        ["==", ["get", "speculative"], 1],
        1.8,
        [
          "interpolate",
          ["linear"],
          ["get", "abs_mw"],
          0, 1.8,
          200, 2.8,
          1200, 4.4,
        ],
      ],
      "line-opacity": 0.96,
      "line-dasharray": DASH_SEQUENCE_GRID[0],
    },
  });

  map.addLayer({
    id: LAYER_ISOLATE_ARROWS,
    type: "symbol",
    source: NODE_ISOLATION_SOURCE,
    filter: ["!=", ["get", "dir"], "idle"],
    layout: {
      "symbol-placement": "line",
      "symbol-spacing": 68,
      "icon-image": [
        "case",
        ["==", ["get", "dir"], "in"],
        "flow-arrow-in",
        "flow-arrow-out",
      ],
      "icon-size": [
        "interpolate",
        ["linear"],
        ["zoom"],
        5, ["case", ["==", ["get", "speculative"], 1], 0.52, 0.56],
        9, ["case", ["==", ["get", "speculative"], 1], 0.68, 0.78],
      ],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "icon-rotation-alignment": "map",
    },
  });

  map.addLayer({
    id: LAYER_PRIMARY_SELECTED,
    type: "circle",
    source: PRIMARY_SUBS_SOURCE,
    filter: ["==", ["get", "id"], -1],
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, 9, 12, 13],
      "circle-color": "rgba(20, 184, 166, 0.25)",
      "circle-stroke-color": "#f8fafc",
      "circle-stroke-width": 2.0,
    },
  });

  // 66 kV & 33 kV Primary Substations — strictly gated to local city zoom (10.4+)
  map.addLayer({
    id: LAYER_PRIMARY_SUBS,
    type: "symbol",
    source: PRIMARY_SUBS_SOURCE,
    minzoom: 10.4,
    filter: ["==", ["get", "tier"], "primary"],
    layout: {
      "icon-image": "sub-primary-square",
      "icon-size": ["interpolate", ["linear"], ["zoom"], 10.4, 0.48, 12.0, 0.72, 13.5, 0.96],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
    },
    paint: {
      "icon-opacity": ["interpolate", ["linear"], ["zoom"], 10.4, 0.0, 11.2, 0.74, 12.6, 0.94],
    },
  });

  // 132 kV Bulk Supply Points — gated to county/metro zoom (8.8+)
  map.addLayer({
    id: LAYER_BSP_SUBS,
    type: "symbol",
    source: PRIMARY_SUBS_SOURCE,
    minzoom: 8.8,
    filter: ["==", ["get", "tier"], "bsp"],
    layout: {
      "icon-image": "sub-bsp-square",
      "icon-size": ["interpolate", ["linear"], ["zoom"], 8.8, 0.46, 11.0, 0.74, 13.0, 0.94],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
    },
    paint: {
      "icon-opacity": ["interpolate", ["linear"], ["zoom"], 8.8, 0.0, 9.6, 0.78, 11.2, 0.94],
    },
  });

  // --- ETYS 400/275/132 kV Transmission Substations (Zoom-Tiered Supergrid Hubs) ---

  map.addLayer({
    id: LAYER_ETYS_SELECTED,
    type: "circle",
    source: ETYS_SUBS_SOURCE,
    filter: ["==", ["get", "id"], ""],
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 11, 10, 16],
      "circle-color": "rgba(56, 189, 248, 0.24)",
      "circle-stroke-color": "#f8fafc",
      "circle-stroke-width": 2.2,
    },
  });

  map.addLayer({
    id: LAYER_ETYS_132,
    type: "symbol",
    source: ETYS_SUBS_SOURCE,
    minzoom: 8.6,
    filter: ["all", ["<", ["get", "max_kv"], 275], ["==", ["get", "is_gsp"], 0]],
    layout: {
      "icon-image": "etys-hex-132",
      "icon-size": ["interpolate", ["linear"], ["zoom"], 8.6, 0.48, 11.0, 0.78, 13.0, 0.96],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
    },
    paint: {
      "icon-opacity": ["interpolate", ["linear"], ["zoom"], 8.6, 0.0, 9.4, 0.78, 11.0, 0.94],
    },
  });

  map.addLayer({
    id: LAYER_ETYS_275,
    type: "symbol",
    source: ETYS_SUBS_SOURCE,
    minzoom: 7.6,
    filter: ["all", [">=", ["get", "max_kv"], 275], ["<", ["get", "max_kv"], 400], ["==", ["get", "is_gsp"], 0]],
    layout: {
      "icon-image": "etys-hex-275",
      "icon-size": ["interpolate", ["linear"], ["zoom"], 7.6, 0.52, 10.0, 0.82, 12.5, 1.0],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
    },
    paint: {
      "icon-opacity": ["interpolate", ["linear"], ["zoom"], 7.6, 0.0, 8.4, 0.82, 10.2, 0.96],
    },
  });

  map.addLayer({
    id: LAYER_ETYS_400,
    type: "symbol",
    source: ETYS_SUBS_SOURCE,
    minzoom: 6.8,
    filter: ["all", [">=", ["get", "max_kv"], 400], ["==", ["get", "is_gsp"], 0]],
    layout: {
      "icon-image": "etys-hex-400",
      "icon-size": ["interpolate", ["linear"], ["zoom"], 6.8, 0.54, 9.2, 0.84, 12.0, 1.04],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
    },
    paint: {
      "icon-opacity": ["interpolate", ["linear"], ["zoom"], 6.8, 0.0, 7.6, 0.85, 9.5, 0.98],
    },
  });

  // --- Grid Supply Point (GSP) Demand Sink Markers ---

  map.addLayer({
    id: LAYER_GSPS_SELECTED,
    type: "circle",
    source: GSPS_SOURCE,
    filter: ["==", ["get", "id"], ""],
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 10, 10, 15],
      "circle-color": "rgba(232, 121, 249, 0.24)",
      "circle-stroke-color": "#f8fafc",
      "circle-stroke-width": 2.1,
    },
  });

  map.addLayer({
    id: LAYER_GSPS,
    type: "symbol",
    source: GSPS_SOURCE,
    minzoom: 7.0,
    layout: {
      "icon-image": "gsp-diamond",
      "symbol-sort-key": ["get", "demand_mw"],
      "icon-size": [
        "interpolate",
        ["linear"],
        ["zoom"],
        7.0, [
          "interpolate",
          ["linear"],
          ["sqrt", ["max", 1, ["get", "demand_mw"]]],
          2, 0.34,
          12, 0.56,
          24, 0.78,
        ],
        10.0, [
          "interpolate",
          ["linear"],
          ["sqrt", ["max", 1, ["get", "demand_mw"]]],
          2, 0.50,
          12, 0.78,
          24, 1.04,
        ],
      ],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
    },
    paint: {
      "icon-opacity": ["interpolate", ["linear"], ["zoom"], 7.0, 0.0, 7.9, 0.84, 9.5, 0.96],
    },
  });

  // --- Power Station Grid-Connection Spurs ---

  const spurColorExpr = [
    "case",
    ["==", ["get", "status"], "charging"],
    "#38bdf8",
    [
      "match",
      ["get", "fuel"],
      "WIND", FUEL_COLORS.WIND,
      "NUCLEAR", FUEL_COLORS.NUCLEAR,
      "CCGT", FUEL_COLORS.CCGT,
      "OCGT", FUEL_COLORS.OCGT,
      "BIOMASS", FUEL_COLORS.BIOMASS,
      "NPSHYD", FUEL_COLORS.NPSHYD,
      "PS", FUEL_COLORS.PS,
      "BESS", FUEL_COLORS.BESS,
      "SOLAR", FUEL_COLORS.SOLAR,
      "COAL", FUEL_COLORS.COAL,
      "OIL", FUEL_COLORS.OIL,
      FUEL_COLORS.OTHER,
    ],
  ];

  map.addLayer({
    id: LAYER_STATION_SPURS_OFFLINE,
    type: "line",
    source: STATION_SPURS_SOURCE,
    minzoom: 7.2,
    filter: ["==", ["get", "status"], "offline"],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": "#64748b",
      "line-width": ["interpolate", ["linear"], ["zoom"], 7.2, 1.0, 11, 2.0],
      "line-dasharray": [3, 3],
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 7.2, 0.0, 8.2, 0.45, 10.5, 0.7],
    },
  });

  map.addLayer({
    id: LAYER_STATION_SPURS,
    type: "line",
    source: STATION_SPURS_SOURCE,
    filter: ["!=", ["get", "status"], "offline"],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": spurColorExpr,
      "line-width": [
        "interpolate",
        ["linear"],
        ["zoom"],
        5, ["case", ["==", ["get", "is_offshore"], 1], 0.9, 1.1],
        8, 1.8,
        11, 2.8,
      ],
      "line-opacity": [
        "interpolate",
        ["linear"],
        ["zoom"],
        5, ["case", ["==", ["get", "is_offshore"], 1], 0.28, 0.36],
        7.5, 0.62,
        10.5, 0.85,
      ],
    },
  });

  map.addLayer({
    id: LAYER_STATION_SPURS_ANIM,
    type: "line",
    source: STATION_SPURS_SOURCE,
    filter: ["!=", ["get", "status"], "offline"],
    layout: { "line-join": "round", "line-cap": "butt" },
    paint: {
      "line-color": "#f8fafc",
      "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.85, 8, 1.5, 11, 2.3],
      "line-opacity": [
        "interpolate",
        ["linear"],
        ["zoom"],
        5, ["case", ["==", ["get", "is_offshore"], 1], 0.35, 0.45],
        8, 0.72,
        11, 0.9,
      ],
      "line-dasharray": DASH_SEQUENCE_GRID[0],
    },
  });

  // --- Power Station Layers ---

  map.addLayer({
    id: LAYER_CURTAIL_HALO,
    type: "circle",
    source: STATIONS_SOURCE,
    filter: ["==", ["get", "has_curtailment"], 1],
    paint: {
      "circle-radius": [
        "interpolate",
        ["linear"],
        ["sqrt", ["max", 1, ["get", "curtailed_mw"]]],
        1, 12,
        15, 22,
        30, 32,
      ],
      "circle-color": "rgba(244, 63, 94, 0.22)",
      "circle-stroke-color": "#f43f5e",
      "circle-stroke-width": 2.0,
      "circle-blur": 0.15,
    },
  });

  map.addLayer({
    id: LAYER_OUTAGE_RING,
    type: "circle",
    source: STATIONS_SOURCE,
    filter: ["==", ["get", "has_outage"], 1],
    paint: {
      "circle-radius": buildRadiusExpression(4.0),
      "circle-color": "rgba(0, 0, 0, 0)",
      "circle-stroke-color": [
        "case",
        ["==", ["get", "outage_type"], "Unplanned"],
        "#ef4444",
        "#f59e0b",
      ],
      "circle-stroke-width": 2.1,
      "circle-stroke-opacity": 0.92,
    },
  });

  map.addLayer({
    id: LAYER_STORAGE_DISCHARGE,
    type: "circle",
    source: STATIONS_SOURCE,
    filter: [
      "all",
      ["==", ["get", "is_storage"], 1],
      ["==", ["get", "status"], "generating"],
    ],
    paint: {
      "circle-radius": buildRadiusExpression(3.2),
      "circle-color": "rgba(20, 184, 166, 0.18)",
      "circle-stroke-color": [
        "case",
        ["==", ["get", "fuel"], "BESS"],
        "#2dd4bf",
        "#60a5fa",
      ],
      "circle-stroke-width": 1.6,
    },
  });

  map.addLayer({
    id: LAYER_CHARGING,
    type: "circle",
    source: STATIONS_SOURCE,
    filter: ["==", ["get", "status"], "charging"],
    paint: {
      "circle-radius": buildRadiusExpression(4.0),
      "circle-color": "rgba(56, 189, 248, 0.22)",
      "circle-stroke-color": "#38bdf8",
      "circle-stroke-width": 2.1,
    },
  });

  map.addLayer({
    id: LAYER_SELECTED,
    type: "circle",
    source: STATIONS_SOURCE,
    filter: ["==", ["get", "id"], ""],
    paint: {
      "circle-radius": buildRadiusExpression(6.0),
      "circle-color": "rgba(248, 250, 252, 0.14)",
      "circle-stroke-color": "#f8fafc",
      "circle-stroke-width": 2.2,
    },
  });

  map.addLayer({
    id: LAYER_CIRCLES,
    type: "circle",
    source: STATIONS_SOURCE,
    layout: {
      "circle-sort-key": ["-", ["get", "abs_mw"]],
    },
    paint: {
      "circle-radius": buildRadiusExpression(0),
      "circle-color": [
        "case",
        ["==", ["get", "status"], "charging"],
        "#0f172a",
        buildFuelColorMatchExpression(),
      ],
      "circle-opacity": [
        "case",
        ["==", ["get", "is_active"], 0],
        0.34,
        0.9,
      ],
      "circle-stroke-color": [
        "case",
        ["==", ["get", "status"], "charging"],
        "#38bdf8",
        ["==", ["get", "is_active"], 0],
        "rgba(15, 23, 42, 0.65)",
        "#0b0f17",
      ],
      "circle-stroke-width": [
        "case",
        ["==", ["get", "status"], "charging"],
        2.0,
        ["==", ["get", "is_active"], 0],
        0.8,
        1.4,
      ],
    },
  });

  // Render Node Spotlight MW labels above stations & spurs so they are never obscured.
  map.addLayer({
    id: LAYER_ISOLATE_LABELS,
    type: "symbol",
    source: NODE_ISOLATION_LABELS_SOURCE,
    layout: {
      "text-field": ["get", "label"],
      "text-font": ["Noto Sans Bold"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 5.5, 10, 9, 11.5],
      "text-allow-overlap": true,
      "text-ignore-placement": false,
      "text-padding": 3,
    },
    paint: {
      "text-color": [
        "match",
        ["get", "dir"],
        "in", "#6ee7b7",
        "out", "#fdba74",
        "#cbd5e1",
      ],
      "text-halo-color": "rgba(11, 15, 23, 0.94)",
      "text-halo-width": 2.0,
    },
  });

  hoverPopup = new maplibregl.Popup({
    closeButton: false,
    closeOnClick: true,
    offset: 16,
    className: "station-hover-popup",
  });

  map.on("mouseenter", LAYER_CIRCLES, (e) => {
    map.getCanvas().style.cursor = "pointer";
    const feat = e.features && e.features[0];
    if (feat) showStationHoverPopup(map, feat);
  });

  map.on("mousemove", LAYER_CIRCLES, (e) => {
    const feat = e.features && e.features[0];
    if (feat) showStationHoverPopup(map, feat);
  });

  map.on("mouseleave", LAYER_CIRCLES, () => {
    map.getCanvas().style.cursor = "";
    if (hoverPopup) hoverPopup.remove();
  });

  // GSP Demand Sink hover & click
  map.on("mousemove", LAYER_GSPS, (e) => {
    const stationHits = map.queryRenderedFeatures(e.point, {
      layers: [LAYER_CIRCLES],
    });
    if (stationHits.length) return;
    map.getCanvas().style.cursor = "pointer";
    const feat = e.features && e.features[0];
    if (feat) showGspHoverPopup(map, feat);
  });

  map.on("mouseleave", LAYER_GSPS, () => {
    map.getCanvas().style.cursor = "";
    if (hoverPopup) hoverPopup.remove();
  });

  // ETYS Transmission Substation hover
  const etysLayers = [LAYER_ETYS_400, LAYER_ETYS_275, LAYER_ETYS_132];
  for (const etysLayerId of etysLayers) {
    map.on("mousemove", etysLayerId, (e) => {
      const higherHits = map.queryRenderedFeatures(e.point, {
        layers: [LAYER_CIRCLES, LAYER_GSPS],
      });
      if (higherHits.length) return;
      map.getCanvas().style.cursor = "pointer";
      const feat = e.features && e.features[0];
      if (feat) showEtysSubHoverPopup(map, feat);
    });

    map.on("mouseleave", etysLayerId, () => {
      map.getCanvas().style.cursor = "";
      if (hoverPopup) hoverPopup.remove();
    });
  }

  // BSP (132 kV) & Primary Substation (66/33 kV) hover
  for (const subLayerId of [LAYER_BSP_SUBS, LAYER_PRIMARY_SUBS]) {
    map.on("mousemove", subLayerId, (e) => {
      const higherHits = map.queryRenderedFeatures(e.point, {
        layers: [LAYER_CIRCLES, LAYER_GSPS, ...etysLayers],
      });
      if (higherHits.length) return;
      map.getCanvas().style.cursor = "pointer";
      const feat = e.features && e.features[0];
      if (feat) showPrimarySubHoverPopup(map, feat);
    });

    map.on("mouseleave", subLayerId, () => {
      map.getCanvas().style.cursor = "";
      if (hoverPopup) hoverPopup.remove();
    });
  }

  const hoverableLineLayers = [
    LAYER_ISOLATE_LINE,
    LAYER_ISOLATE_SPECULATIVE,
    LAYER_STATION_SPURS,
    LAYER_STATION_SPURS_OFFLINE,
    LAYER_BOUNDARIES_PRIMARY,
    LAYER_BOUNDARIES_SECONDARY,
    LAYER_IC_LINES,
    LAYER_CORRIDOR_FLOW_ANIM,
    LAYER_HVDC_DOMESTIC,
    LAYER_CONSTRUCTION,
    LAYER_400KV,
    LAYER_275KV,
    LAYER_132KV_SCOTLAND_ANIM,
    LAYER_132KV_SCOTLAND,
    LAYER_132KV_DSO_ANIM,
    LAYER_132KV_DSO,
    LAYER_132KV_BRIDGES,
    LAYER_UG_TX,
    LAYER_UG_PULSES,
    LAYER_PRIMARY_PULSES,
  ];

  for (let idx = 0; idx < hoverableLineLayers.length; idx += 1) {
    const layerId = hoverableLineLayers[idx];
    const higherLineLayers = hoverableLineLayers.slice(0, idx);
    const isClickableLine =
      layerId === LAYER_BOUNDARIES_PRIMARY || layerId === LAYER_BOUNDARIES_SECONDARY;
    map.on("mousemove", layerId, (e) => {
      if (!currentGbActive) return;
      const higherHits = map.queryRenderedFeatures(e.point, {
        layers: [
          LAYER_CIRCLES,
          LAYER_GSPS,
          ...etysLayers,
          LAYER_BSP_SUBS,
          LAYER_PRIMARY_SUBS,
          ...higherLineLayers,
        ],
      });
      if (higherHits.length) return;
      map.getCanvas().style.cursor = isClickableLine ? "pointer" : "";
      const feat = e.features && e.features[0];
      if (feat) showLineHoverPopup(map, e.lngLat, feat);
    });

    map.on("mouseleave", layerId, () => {
      map.getCanvas().style.cursor = "";
      if (hoverPopup) hoverPopup.remove();
    });
  }

  // DSO Licence Area hover & click (when DSO overlay is active)
  map.on("mousemove", LAYER_DNO_FILL, (e) => {
    if (currentDsoMode === "off") return;
    const higherHits = map.queryRenderedFeatures(e.point, {
      layers: [LAYER_CIRCLES, LAYER_GSPS, ...etysLayers, LAYER_BSP_SUBS, LAYER_PRIMARY_SUBS, ...hoverableLineLayers],
    });
    if (higherHits.length) return;
    map.getCanvas().style.cursor = "pointer";
    const feat = e.features && e.features[0];
    if (feat) showDnoHoverPopup(map, e.lngLat, feat);
  });

  map.on("mouseleave", LAYER_DNO_FILL, () => {
    map.getCanvas().style.cursor = "";
    if (hoverPopup) hoverPopup.remove();
  });

  // 357-Region GSP Catchment Demand hover (when Demand mode is active)
  map.on("mousemove", LAYER_GSP_REGIONS_FILL, (e) => {
    if (currentDsoMode !== "demand" || !currentGbActive) return;
    const higherHits = map.queryRenderedFeatures(e.point, {
      layers: [LAYER_CIRCLES, LAYER_GSPS, ...etysLayers, LAYER_BSP_SUBS, LAYER_PRIMARY_SUBS, ...hoverableLineLayers],
    });
    if (higherHits.length) return;
    map.getCanvas().style.cursor = "pointer";
    const feat = e.features && e.features[0];
    if (feat) showGspRegionHoverPopup(map, e.lngLat, feat);
  });

  map.on("mouseleave", LAYER_GSP_REGIONS_FILL, () => {
    map.getCanvas().style.cursor = "";
    if (hoverPopup) hoverPopup.remove();
  });

  map.on("click", LAYER_CIRCLES, (e) => {
    const feat = e.features && e.features[0];
    if (!feat || !feat.properties?.id) return;
    e.originalEvent.stopPropagation();
    if (hoverPopup) hoverPopup.remove();
    onSelectStation?.(feat.properties.id);
  });

  map.on("click", LAYER_GSPS, (e) => {
    const stationHits = map.queryRenderedFeatures(e.point, {
      layers: [LAYER_CIRCLES],
    });
    if (stationHits.length) return;
    const feat = e.features && e.features[0];
    if (!feat || !feat.properties?.id) return;
    e.originalEvent.stopPropagation();
    if (hoverPopup) hoverPopup.remove();
    onSelectGsp?.(feat.properties.id);
  });

  for (const etysLayerId of etysLayers) {
    map.on("click", etysLayerId, (e) => {
      const higherHits = map.queryRenderedFeatures(e.point, {
        layers: [LAYER_CIRCLES, LAYER_GSPS],
      });
      if (higherHits.length) return;
      const feat = e.features && e.features[0];
      if (!feat || !feat.properties?.id) return;
      e.originalEvent.stopPropagation();
      if (hoverPopup) hoverPopup.remove();
      onSelectEtysSub?.(feat.properties.id);
    });
  }

  for (const subLayerId of [LAYER_BSP_SUBS, LAYER_PRIMARY_SUBS]) {
    map.on("click", subLayerId, (e) => {
      const higherHits = map.queryRenderedFeatures(e.point, {
        layers: [LAYER_CIRCLES, LAYER_GSPS, ...etysLayers],
      });
      if (higherHits.length) return;
      const feat = e.features && e.features[0];
      if (!feat || feat.properties?.id == null) return;
      e.originalEvent.stopPropagation();
      if (hoverPopup) hoverPopup.remove();
      onSelectPrimarySub?.(Number(feat.properties.id));
    });
  }

  for (const bLayerId of [LAYER_BOUNDARIES_PRIMARY, LAYER_BOUNDARIES_SECONDARY]) {
    map.on("click", bLayerId, (e) => {
      const higherHits = map.queryRenderedFeatures(e.point, {
        layers: [LAYER_CIRCLES, LAYER_GSPS, ...etysLayers, LAYER_BSP_SUBS, LAYER_PRIMARY_SUBS],
      });
      if (higherHits.length) return;
      const feat = e.features && e.features[0];
      if (!feat || !feat.properties?.id) return;
      e.originalEvent.stopPropagation();
      if (hoverPopup) hoverPopup.remove();
      onSelectBoundary?.(feat.properties.id);
    });
  }

  const islandInteractiveLayers = [
    LAYER_ISLAND_MICROGRIDS,
    LAYER_ISLAND_STATIONS,
    LAYER_ISLAND_SUBS,
    LAYER_ISLAND_SUBSEA,
    LAYER_ISLAND_SUBSEA_LV,
    LAYER_ISLAND_BACKBONE,
  ];
  for (let idx = 0; idx < islandInteractiveLayers.length; idx += 1) {
    const islLayerId = islandInteractiveLayers[idx];
    const higherIsl = islandInteractiveLayers.slice(0, idx);
    map.on("mousemove", islLayerId, (e) => {
      if (!currentGbActive) return;
      const higherHits = map.queryRenderedFeatures(e.point, {
        layers: [LAYER_CIRCLES, LAYER_GSPS, ...etysLayers, LAYER_BSP_SUBS, LAYER_PRIMARY_SUBS, ...higherIsl],
      });
      if (higherHits.length) return;
      map.getCanvas().style.cursor = "pointer";
      const feat = e.features && e.features[0];
      if (feat) showIslandHoverPopup(map, e.lngLat, feat);
    });
    map.on("mouseleave", islLayerId, () => {
      map.getCanvas().style.cursor = "";
      if (hoverPopup) hoverPopup.remove();
    });
    map.on("click", islLayerId, (e) => {
      if (!currentGbActive) return;
      const higherHits = map.queryRenderedFeatures(e.point, {
        layers: [LAYER_CIRCLES, LAYER_GSPS, ...etysLayers, LAYER_BSP_SUBS, LAYER_PRIMARY_SUBS, ...higherIsl],
      });
      if (higherHits.length) return;
      const feat = e.features && e.features[0];
      if (!feat || !feat.properties?.id) return;
      e.originalEvent.stopPropagation();
      if (hoverPopup) hoverPopup.remove();
      onSelectIslandFeature?.(feat.properties.id);
    });
  }

  map.on("click", (e) => {
    const pointHits = map.queryRenderedFeatures(e.point, {
      layers: [
        LAYER_CIRCLES,
        LAYER_GSPS,
        ...etysLayers,
        LAYER_BSP_SUBS,
        LAYER_PRIMARY_SUBS,
        LAYER_BOUNDARIES_PRIMARY,
        LAYER_BOUNDARIES_SECONDARY,
        ...islandInteractiveLayers,
      ],
    });
    if (pointHits.length) return;

    if (currentDsoMode === "demand" && rawGspRegionFeatures.length) {
      const gspRegHits = map.queryRenderedFeatures(e.point, {
        layers: [LAYER_GSP_REGIONS_FILL],
      });
      if (gspRegHits.length && gspRegHits[0].properties?.id) {
        onSelectGsp?.(String(gspRegHits[0].properties.id));
        return;
      }
    }

    if (currentDsoMode !== "off") {
      const dsoHits = map.queryRenderedFeatures(e.point, {
        layers: [LAYER_DNO_FILL],
      });
      if (dsoHits.length && dsoHits[0].properties?.region_id != null) {
        onSelectDsoRegion?.(Number(dsoHits[0].properties.region_id));
        return;
      }
    }
    onClearSelection?.();
  });

  activeMapRef = map;
  map.on("zoom", () => updateBoundaryMarkerZoomFade(map));
  if (typeof window !== "undefined") {
    window.addEventListener("resize", () => updateBoundaryMarkerZoomFade(map), { passive: true });
  }

  layersInitialized = true;
  startFlowAnimationLoop(map);
}

function showGspRegionHoverPopup(map, lngLat, feature) {
  const props = feature.properties || {};
  const mw = props.demand_mw != null && props.demand_mw !== "" ? Number(props.demand_mw) : null;
  const area = props.area_km2 != null && props.area_km2 !== "" ? Number(props.area_km2) : null;
  const dens = props.density_mw_km2 != null && props.density_mw_km2 !== "" ? Number(props.density_mw_km2) : null;
  const mwText = mw != null && Number.isFinite(mw) ? `${Math.round(mw).toLocaleString("en-GB")} MW` : "—";
  const densText =
    dens != null && Number.isFinite(dens)
      ? dens >= 10
        ? `${dens.toFixed(1)} MW/km²`
        : dens >= 0.1
          ? `${dens.toFixed(2)} MW/km²`
          : `${dens.toFixed(3)} MW/km²`
      : "—";
  const areaText = area != null && Number.isFinite(area) ? `${Math.round(area).toLocaleString("en-GB")} km²` : "";
  const html = `
    <div class="popup-name">${escapeHtml(props.name || props.id || "GSP Area")}</div>
    <div class="popup-meta">
      <span style="color:#38bdf8;font-weight:700">${escapeHtml(mwText)}</span>
      <span>· ${escapeHtml(densText)}</span>
    </div>
    <div class="popup-meta" style="margin-top:2px;font-size:0.72rem;color:#94a3b8">
      ${escapeHtml(props.dno_name || "GB GSP")}${areaText ? ` · ${areaText}` : ""} · Click to inspect
    </div>
  `;
  if (!hoverPopup) {
    hoverPopup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 12,
      className: "station-hover-popup",
    });
  }
  hoverPopup.setLngLat(lngLat).setHTML(html).addTo(map);
}

function showIslandHoverPopup(map, lngLat, feature) {
  const props = feature.properties || {};
  const isMicro = props.node_role === "microgrid";
  const isCable = props.kind === "island_cable";
  const accent = isMicro ? "#34d399" : isCable ? "#22d3ee" : "#38bdf8";
  const kvTag = props.voltage_kv != null ? `${props.voltage_kv} kV` : "";
  const capMw = props.capacity_mw != null && props.capacity_mw !== "" ? Number(props.capacity_mw) : null;
  const capText =
    capMw != null && Number.isFinite(capMw)
      ? capMw < 1
        ? `${Math.round(capMw * 1000)} kW`
        : `${capMw.toFixed(capMw >= 10 ? 0 : 1)} MW`
      : "";
  const subtitle = isMicro
    ? `${props.connection_type || "Off-Grid Microgrid"}${capText ? ` · ${capText}` : ""}`
    : isCable
      ? `${kvTag} ${props.subsea ? "Subsea Cable" : props.line_type === "underground" ? "Underground Cable" : "Island Backbone"}`
      : `${props.island_group || "Island"}${capText ? ` · ${capText}` : kvTag ? ` · ${kvTag}` : ""}`;

  const html = `
    <div class="popup-name">${escapeHtml(props.name || props.island_group || "Island Asset")}</div>
    <div class="popup-meta">
      <span style="color:${accent};font-weight:700">${escapeHtml(subtitle)}</span>
    </div>
    <div class="popup-meta" style="margin-top:2px;font-size:0.72rem;color:#94a3b8">
      ${escapeHtml(props.operator || props.island_group || "")} · Click to inspect
    </div>
  `;
  if (!hoverPopup) {
    hoverPopup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 12,
      className: "station-hover-popup",
    });
  }
  hoverPopup.setLngLat(lngLat).setHTML(html).addTo(map);
}

function showStationHoverPopup(map, feature) {
  const props = feature.properties || {};
  const coords = feature.geometry.coordinates.slice();
  const color = getFuelColor(props.fuel);
  const fuelLabel = getFuelLabel(props.fuel);
  let statusTag = "";
  if (props.status === "charging") {
    statusTag = props.fuel === "PS" ? " (pumping)" : " (charging)";
  } else if (props.status === "generating" && props.is_storage) {
    statusTag = " (discharging)";
  } else if (props.status === "offline") {
    statusTag = " (offline)";
  }

  const extras = [];
  if (Number(props.curtailed_mw) > 0.5) {
    extras.push(
      `<div class="popup-alert curtail">Curtailed: −${Math.round(props.curtailed_mw).toLocaleString("en-GB")} MW (SO constraint)</div>`
    );
  }
  if (Number(props.outage_mw) > 0.5) {
    const typeLabel = props.outage_type || "REMIT";
    const reasonSuffix = props.outage_reason ? ` · ${escapeHtml(props.outage_reason)}` : "";
    extras.push(
      `<div class="popup-alert outage">${escapeHtml(typeLabel)} outage: ${Math.round(props.outage_mw).toLocaleString("en-GB")} MW${reasonSuffix}</div>`
    );
  }

  hoverPopup
    .setLngLat(coords)
    .setHTML(
      `<div class="popup-name">${escapeHtml(props.name)}</div>
       <div class="popup-meta">
         <span class="fuel-swatch" style="background:${color}"></span>
         <span>${escapeHtml(fuelLabel)}</span>
         <span class="popup-mw">${escapeHtml(formatSignedMW(props.mw))}${statusTag}</span>
       </div>
       ${extras.join("")}`
    )
    .addTo(map);
}

function showEtysSubHoverPopup(map, feature) {
  const props = feature.properties || {};
  const coords = feature.geometry.coordinates.slice();
  const maxKv = Number(props.max_kv || 132);
  const swatch = maxKv >= 400 ? "#38bdf8" : maxKv >= 275 ? "#a78bfa" : "#2dd4bf";
  const netMw = Number(props.net_mw || 0);
  const netLabel =
    Math.abs(netMw) >= 1
      ? `${netMw > 0 ? "+" : "−"}${Math.round(Math.abs(netMw)).toLocaleString("en-GB")} MW net`
      : "Transit hub";
  const flopTag = props.minor_flop ? ` · FLOP ${escapeHtml(props.minor_flop)}` : "";

  hoverPopup
    .setLngLat(coords)
    .setHTML(
      `<div class="popup-name">${escapeHtml(props.name)} <span style="opacity:0.65;font-weight:500;">(${escapeHtml(props.id)})</span></div>
       <div class="popup-meta">
         <span class="fuel-swatch" style="background:${swatch}"></span>
         <span>${maxKv} kV ETYS Substation${flopTag}</span>
         <span class="popup-mw">${escapeHtml(netLabel)}</span>
       </div>
       <div class="popup-meta" style="margin-top:2px;font-size:11px;opacity:0.8;">
         ${Number(props.circuit_count || 0)} connected corridor${Number(props.circuit_count || 0) === 1 ? "" : "s"} · Click to inspect flows
       </div>`
    )
    .addTo(map);
}

function showPrimarySubHoverPopup(map, feature) {
  const props = feature.properties || {};
  const coords = feature.geometry.coordinates.slice();
  const isBsp = props.tier === "bsp";
  const tierLabel = isBsp ? "Bulk Supply Point" : "Primary Substation";
  const swatchClass = isBsp ? "sub-bsp-swatch" : "sub-primary-swatch";

  hoverPopup
    .setLngLat(coords)
    .setHTML(
      `<div class="popup-name">${escapeHtml(props.name)}</div>
       <div class="popup-meta">
         <span class="${swatchClass}"></span>
         <span>${tierLabel}</span>
         <span class="popup-mw">${escapeHtml(props.v_label || `${props.kv} kV`)}</span>
       </div>
       <div class="popup-sub">${escapeHtml(props.op || "DSO")} · Nearest GSP: ${escapeHtml(props.gsp_id || "—")} · Click to inspect</div>`
    )
    .addTo(map);
}

function showGspHoverPopup(map, feature) {
  const props = feature.properties || {};
  const coords = feature.geometry.coordinates.slice();
  const demandMw = Number(props.demand_mw || 0);
  const weightPct = props.weight_in_dso != null ? (Number(props.weight_in_dso) * 100).toFixed(1) : null;

  hoverPopup
    .setLngLat(coords)
    .setHTML(
      `<div class="popup-name">${escapeHtml(props.name)} <span style="opacity:0.65;font-weight:500;">(${escapeHtml(props.id)})</span></div>
       <div class="popup-meta">
         <span class="gsp-diamond-swatch"></span>
         <span>Grid Supply Point</span>
         <span class="popup-mw">~${Math.round(demandMw).toLocaleString("en-GB")} MW</span>
       </div>
       <div class="popup-sub">${escapeHtml(props.dno_name || "DSO")}${weightPct ? ` · ${weightPct}% of area load` : ""} · Click to inspect</div>`
    )
    .addTo(map);
}

function showDnoHoverPopup(map, lngLat, feature) {
  const props = feature.properties || {};
  const demandGw =
    props.est_total_demand_mw != null
      ? `${(Number(props.est_total_demand_mw) / 1000).toFixed(2)} GW`
      : "—";
  const gco2 = props.forecast != null ? `${Math.round(props.forecast)} gCO₂/kWh` : "—";
  const netMw = Number(props.net_balance_mw || 0);
  const netStr = `${netMw >= 0 ? "+" : "−"}${(Math.abs(netMw) / 1000).toFixed(2)} GW`;
  const netTag = netMw >= 0 ? "net exporter" : "net importer";

  let headline = `${gco2}${props.index ? ` (${props.index})` : ""}`;
  if (currentDsoMode === "demand") {
    headline = `Est. demand ${demandGw}`;
  } else if (currentDsoMode === "balance") {
    headline = `${netStr} (${netTag})`;
  }

  hoverPopup
    .setLngLat(lngLat)
    .setHTML(
      `<div class="popup-name">${escapeHtml(props.shortname)} (${escapeHtml(props.gsp_group || "")})</div>
       <div class="popup-meta">
         <span>${escapeHtml(props.dno_short || "DSO")}</span>
         <span class="popup-mw">${escapeHtml(headline)}</span>
       </div>
       <div class="popup-sub">Demand ~${demandGw} · Carbon ${gco2} · Click for DSO details</div>`
    )
    .addTo(map);
}

function showLineHoverPopup(map, lngLat, feature) {
  const props = feature.properties || {};
  if (props.kind === "station_spur") {
    const mw = Number(props.mw || 0);
    const status = props.status || "offline";
    const color = status === "charging" ? "#38bdf8" : status === "offline" ? "#94a3b8" : getFuelColor(props.fuel);
    const dirLabel =
      status === "generating"
        ? `Injecting → ${props.target_name || "Grid"}`
        : status === "charging"
          ? `Charging ← ${props.target_name || "Grid"}`
          : `Connected to ${props.target_name || "Grid"} (Offline)`;
    const mwText =
      Math.abs(mw) > 0.5
        ? `${mw > 0 ? "+" : "−"}${Math.round(Math.abs(mw)).toLocaleString("en-GB")} MW`
        : "0 MW";
    const subBits = [
      props.is_offshore ? "Offshore export cable" : "Grid connection spur",
      props.dist_km != null ? `${Number(props.dist_km).toFixed(1)} km` : "",
      props.target_kv ? `${props.target_kv} kV` : "",
    ].filter(Boolean);
    hoverPopup
      .setLngLat(lngLat)
      .setHTML(
        `<div class="popup-name">${escapeHtml(props.station_name || "Power Station")}</div>
         <div class="popup-meta">
           <span class="fuel-swatch" style="background:${color}"></span>
           <span>${escapeHtml(dirLabel)}</span>
           <span class="popup-mw">${escapeHtml(mwText)}</span>
         </div>
         <div class="popup-sub">${escapeHtml(subBits.join(" · "))}</div>`
      )
      .addTo(map);
    return;
  }

  if (props.kind === "isolated_flow") {
    const isIn = props.dir === "in";
    const isOut = props.dir === "out";
    const color = isIn ? "#34d399" : isOut ? "#fb923c" : "#94a3b8";
    const roleLabel = isIn
      ? "Upstream · Flowing In"
      : isOut
        ? "Downstream · Flowing Out"
        : "Connected Corridor";
    const mwStr =
      props.mw_label ||
      (Number(props.abs_mw) >= 1
        ? `${Math.round(Number(props.abs_mw)).toLocaleString("en-GB")} MW`
        : "Distribution link");
    hoverPopup
      .setLngLat(lngLat)
      .setHTML(
        `<div class="popup-name">${escapeHtml(props.title || "Isolated Flow")}</div>
         <div class="popup-meta">
           <span class="fuel-swatch" style="background:${color}"></span>
           <span>${escapeHtml(roleLabel)}</span>
           <span class="popup-mw">${escapeHtml(mwStr)}</span>
         </div>
         ${props.sub ? `<div class="popup-sub">${escapeHtml(props.sub)}</div>` : ""}`
      )
      .addTo(map);
    return;
  }

  if (props.kind === "constraint_boundary") {
    const flowStr =
      props.flow_mw != null ? `${Math.round(props.flow_mw).toLocaleString("en-GB")} MW` : "—";
    const limitStr =
      props.limit_mw != null ? `${Math.round(props.limit_mw).toLocaleString("en-GB")} MW` : "—";
    const isOver = Boolean(props.is_over_limit);
    const overMw = Number(props.over_limit_mw || 0);
    const statusText = isOver
      ? `Over limit by +${Math.round(overMw).toLocaleString("en-GB")} MW (pre-BM forecast)`
      : props.utilization_pct != null
        ? `${Number(props.utilization_pct).toFixed(0)}% of limit`
        : "";
    const color =
      props.severity === "high"
        ? "#f43f5e"
        : props.severity === "medium"
          ? "#f59e0b"
          : "#22c55e";
    hoverPopup
      .setLngLat(lngLat)
      .setHTML(
        `<div class="popup-name">${escapeHtml(props.name)}</div>
         <div class="popup-meta">
           <span class="fuel-swatch" style="background:${color}"></span>
           <span>${escapeHtml(props.flow_direction || "Boundary")}</span>
           <span class="popup-mw">${flowStr} / ${limitStr}</span>
         </div>
         ${statusText ? `<div class="popup-sub ${isOver ? "popup-alert curtail" : ""}">${escapeHtml(statusText)} · Click to inspect</div>` : `<div class="popup-sub">Click to inspect boundary</div>`}`
      )
      .addTo(map);
    return;
  }

  if (props.hvdc_kind === "interconnector") {
    const mw = Number(props.mw) || 0;
    const dirLabel =
      mw > 0 ? "Import → GB" : mw < 0 ? "Export ← GB" : "0 MW idle";
    const color = mw > 0 ? "#38bdf8" : mw < 0 ? "#fb923c" : "#94a3b8";
    const capText = props.capacity_mw ? ` / ${escapeHtml(String(props.capacity_mw))} MW` : "";
    hoverPopup
      .setLngLat(lngLat)
      .setHTML(
        `<div class="popup-name">${escapeHtml(props.name)}</div>
         <div class="popup-meta">
           <span class="fuel-swatch" style="background:${color}"></span>
           <span>${dirLabel}</span>
           <span class="popup-mw">${escapeHtml(formatSignedMW(mw, true))}${capText}</span>
         </div>`
      )
      .addTo(map);
    return;
  }

  if (props.kind === "corridor_flow") {
    const kv = Number(props.kv || 400);
    const absMw = Math.round(Number(props.abs_mw || 0));
    const badge = kv >= 500 ? "Domestic HVDC" : `${kv} kV AC`;
    const color = kv >= 500 ? "#c084fc" : kv >= 380 ? "#38bdf8" : "#818cf8";
    hoverPopup
      .setLngLat(lngLat)
      .setHTML(
        `<div class="popup-name">${escapeHtml(props.name || `${badge} Corridor`)}</div>
         <div class="popup-meta">
           <span class="fuel-swatch" style="background:${color}"></span>
           <span>${escapeHtml(badge)}</span>
           <span class="popup-mw">~${absMw.toLocaleString("en-GB")} MW</span>
         </div>
         <div class="popup-sub">DC power flow estimate (arrows show modelled direction)</div>`
      )
      .addTo(map);
    return;
  }

  if (props.kind === "subtx_flow") {
    const absMw = Math.round(Number(props.abs_mw || 0));
    const isEtys = props.method === "etys";
    const isTraced = props.method === "traced";
    const isScot = props.role === "transmission_scotland";
    const color = isScot ? "#67e8f9" : "#2dd4bf";
    const roleLabel = isScot ? "132 kV Transmission (Scotland)" : "132 kV DSO Sub-Transmission";
    const subNote = isEtys
      ? "ETYS 688-bus DC power flow estimate"
      : isTraced
        ? `Wire-traced 132 kV feeder from ${escapeHtml(props.gsp_name || props.gsp_id || "parent")} GSP`
        : `Illustrative radial step-down from ${escapeHtml(props.gsp_name || props.gsp_id || "nearest")} GSP → downstream BSPs`;
    hoverPopup
      .setLngLat(lngLat)
      .setHTML(
        `<div class="popup-name">${escapeHtml(props.name || "132 kV Circuit")}</div>
         <div class="popup-meta">
           <span class="fuel-swatch" style="background:${color}"></span>
           <span>${roleLabel}</span>
           <span class="popup-mw">~${absMw.toLocaleString("en-GB")} MW</span>
         </div>
         <div class="popup-sub">${subNote}</div>`
      )
      .addTo(map);
    return;
  }

  if (props.kind === "underground_tx") {
    const kv = Number(props.kv || 132);
    const color = kv >= 380 ? "#38bdf8" : kv >= 250 ? "#a78bfa" : "#2dd4bf";
    const distKm = props.dist_km != null ? `${Number(props.dist_km).toFixed(1)} km` : "";
    hoverPopup
      .setLngLat(lngLat)
      .setHTML(
        `<div class="popup-name">${escapeHtml(props.name || "Underground Transmission Feeder")}</div>
         <div class="popup-meta">
           <span class="fuel-swatch" style="background:${color}"></span>
           <span>${kv} kV Buried Feeder (ETYS)</span>
           ${distKm ? `<span class="popup-mw">${escapeHtml(distKm)}</span>` : ""}
         </div>
         <div class="popup-sub">${escapeHtml(props.note || "Underground transmission link (buried route not mapped in OSM)")}</div>`
      )
      .addTo(map);
    return;
  }

  if (props.kind === "healed_bridge") {
    const distM = Number(props.dist_m || 0);
    const gspLabel = props.gsp_name || props.gsp_id || "";
    hoverPopup
      .setLngLat(lngLat)
      .setHTML(
        `<div class="popup-name">Stitched 132 kV Gap (${distM} m)</div>
         <div class="popup-meta">
           <span class="fuel-swatch" style="background:#2dd4bf"></span>
           <span>Inferred short crossing / yard bridge</span>
         </div>
         <div class="popup-sub">${gspLabel ? `Connected to ${escapeHtml(gspLabel)} GSP feeder` : "Bridged tiny OSM recording gap"}</div>`
      )
      .addTo(map);
    return;
  }

  if (props.kind === "underground_pulse" || props.kind === "underground_cone") {
    const gspName = props.gsp_name || props.gsp_id || "Parent";
    const bspName = props.bsp_name || "BSP";
    const distKm = props.dist_km != null ? `${Number(props.dist_km).toFixed(1)} km` : "";
    hoverPopup
      .setLngLat(lngLat)
      .setHTML(
        `<div class="popup-name">Underground 132 kV Corridor (Est.)</div>
         <div class="popup-meta">
           <span class="fuel-swatch" style="background:#5eead4"></span>
           <span>${escapeHtml(gspName)} GSP → ${escapeHtml(bspName)}</span>
           ${distKm ? `<span class="popup-mw">${escapeHtml(distKm)}</span>` : ""}
         </div>
         <div class="popup-sub">Illustrative buried urban cable direction (exact street route not in OSM)</div>`
      )
      .addTo(map);
    return;
  }

  if (props.kind === "primary_pulse" || props.kind === "primary_cone") {
    const upName = props.upstream_name || "Upstream";
    const upTag = props.upstream_kind === "bsp" ? "132 kV BSP" : "GSP";
    const primName = props.primary_name || "Primary Substation";
    const kvLabel = props.kv ? `${props.kv} kV` : "33/66 kV";
    const distKm = props.dist_km != null ? `${Number(props.dist_km).toFixed(1)} km` : "";
    hoverPopup
      .setLngLat(lngLat)
      .setHTML(
        `<div class="popup-name">Inferred ${escapeHtml(kvLabel)} Primary Feeder</div>
         <div class="popup-meta">
           <span class="fuel-swatch" style="background:#99f6e4"></span>
           <span>${escapeHtml(upName)} (${upTag}) → ${escapeHtml(primName)}</span>
           ${distKm ? `<span class="popup-mw">${escapeHtml(distKm)}</span>` : ""}
         </div>
         <div class="popup-sub">Illustrative distribution feeder corridor (buried/local route not in OSM)</div>`
      )
      .addTo(map);
    return;
  }

  if (props.hvdc_kind === "subsea_ac") {
    const kvText = props.voltage_kv ? `${props.voltage_kv} kV AC Subsea` : "Subsea AC Interconnector";
    const capText = props.capacity_mw ? ` / ${Number(props.capacity_mw).toLocaleString("en-GB")} MW` : "";
    const absMw = Number(props.abs_mw || 0);
    const estMwText = absMw > 0 ? `~${Math.round(absMw).toLocaleString("en-GB")} MW${capText} (Est.)` : (props.capacity_mw ? `${Number(props.capacity_mw).toLocaleString("en-GB")} MW` : "");
    const dirLine = props.dir_label || kvText;
    const subParts = [props.route, props.basis_note || props.note || props.operator].filter(Boolean);
    hoverPopup
      .setLngLat(lngLat)
      .setHTML(
        `<div class="popup-name">${escapeHtml(props.name || "Subsea Interconnector")}</div>
         <div class="popup-meta">
           <span class="fuel-swatch" style="background:#22d3ee"></span>
           <span>${escapeHtml(dirLine)}</span>
           ${estMwText ? `<span class="popup-mw">${escapeHtml(estMwText)}</span>` : ""}
         </div>
         ${subParts.length ? `<div class="popup-sub">${escapeHtml(subParts.slice(0, 2).join(" · "))}</div>` : ""}`
      )
      .addTo(map);
    return;
  }

  let badge = "Transmission";
  let color = "#38bdf8";
  if (props.layer === "400kv") {
    badge = "400 kV AC";
    color = "#38bdf8";
  } else if (props.layer === "275kv") {
    badge = "275 kV AC";
    color = "#818cf8";
  } else if (props.layer === "132kv") {
    badge =
      props.role === "transmission_scotland"
        ? "132 kV Transmission (Scotland)"
        : "132 kV Sub-Transmission (DSO)";
    color = props.role === "transmission_scotland" ? "#67e8f9" : "#2dd4bf";
  } else if (props.layer === "construction") {
    badge = props.voltage_kv ? `${props.voltage_kv} kV Under Construction` : "Under Construction";
    color = "#f59e0b";
  } else if (props.hvdc_kind === "domestic") {
    badge = "Domestic HVDC";
    color = "#c084fc";
  }

  hoverPopup
    .setLngLat(lngLat)
    .setHTML(
      `<div class="popup-name">${escapeHtml(props.name || badge)}</div>
       <div class="popup-meta">
         <span class="fuel-swatch" style="background:${color}"></span>
         <span>${escapeHtml(badge)}</span>
       </div>`
    )
    .addTo(map);
}

export function setStaticGridLines(map, geojson) {
  if (!layersInitialized || !geojson || !Array.isArray(geojson.features)) return;

  rawGridFeatures = geojson.features;
  physicalOsmGraph = null;
  const staticFeatures = [];
  rawInterconnectorFeatures = [];
  rawSubseaAcFeatures = [];
  interconnectorMidpoints = new Map();

  for (const feat of geojson.features) {
    if (feat?.properties?.hvdc_kind === "interconnector") {
      rawInterconnectorFeatures.push(feat);
      const code = feat.properties.interconnector_code;
      const mid = feat.properties.midpoint;
      if (code && Array.isArray(mid) && mid.length === 2) {
        interconnectorMidpoints.set(code, mid);
      }
    } else if (feat?.properties?.hvdc_kind === "subsea_ac") {
      // Rendered exclusively via IC_LIVE_SOURCE with live estimated flows (avoid duplicate static draw)
      rawSubseaAcFeatures.push(feat);
    } else {
      // Extend Western Link HVDC southern Flintshire Bridge converter tail (2.8 km) directly to Connah's Quay 400 kV
      let outFeat = feat;
      const nameStr = String(feat?.properties?.name || "");
      if (
        feat?.properties?.hvdc_kind === "domestic" &&
        nameStr.toLowerCase().includes("western link") &&
        feat?.geometry?.type === "LineString" &&
        Array.isArray(feat.geometry.coordinates) &&
        feat.geometry.coordinates.length >= 2
      ) {
        const lastPt = feat.geometry.coordinates[feat.geometry.coordinates.length - 1];
        const conqaPt = [-3.0726, 53.2276];
        if (approxDistKm(lastPt[1], lastPt[0], conqaPt[1], conqaPt[0]) > 0.3) {
          outFeat = {
            ...feat,
            geometry: {
              ...feat.geometry,
              coordinates: [...feat.geometry.coordinates, conqaPt],
            },
          };
        }
      }
      staticFeatures.push(outFeat);
    }
  }

  const staticSrc = map.getSource(GRID_STATIC_SOURCE);
  if (staticSrc) {
    staticSrc.setData({ type: "FeatureCollection", features: staticFeatures });
  }
}

export function setStatic132kvLines(map, geojson) {
  if (!layersInitialized || !geojson || !Array.isArray(geojson.features)) return;
  rawSubtx132Features = geojson.features;
  physicalOsmGraph = null;
  const src = map.getSource(SUBTX_132KV_SOURCE);
  if (src) {
    src.setData(geojson);
  }
  if (rawPrimaryPayload) {
    rebuildPrimaryFeeders(map);
  }
}

export function setStaticSubtxInferred(map, geojson) {
  if (!layersInitialized || !geojson || !Array.isArray(geojson.features)) return;
  rawSubtxInferredFeatures = geojson.features;
  physicalOsmGraph = null;
  const src = map.getSource(SUBTX_INFERRED_SOURCE);
  if (src) {
    src.setData(geojson);
  }
}

export function setStaticFlowModel(flowModel) {
  rawFlowSegments = Array.isArray(flowModel?.segments) ? flowModel.segments : [];
  rawSubtxSegments = Array.isArray(flowModel?.subtx_segments) ? flowModel.subtx_segments : [];
  rawFlowEdgesById = new Map(
    (Array.isArray(flowModel?.edges) ? flowModel.edges : []).map((e) => [e.id, e])
  );
}

export function setStaticGsps(gspsPayload) {
  rawGspList = Array.isArray(gspsPayload?.gsps) ? gspsPayload.gsps : [];
  rawGspById = new Map(rawGspList.map((g) => [g.id, g]));
}

export function setStaticEtysSubs(etysPayload) {
  rawEtysSiteList = Array.isArray(etysPayload?.sites) ? etysPayload.sites : [];
}

export function setStaticStationSpurs(geojson) {
  if (!geojson || !Array.isArray(geojson.features)) return;
  rawStationSpurFeatures = geojson.features;
  stationSpurById = new Map();
  for (const feat of rawStationSpurFeatures) {
    const sid = feat?.properties?.station_id;
    if (sid) {
      stationSpurById.set(sid, {
        ...feat.properties,
        coordinates: feat.geometry?.coordinates || null,
      });
    }
  }
}

export function updateEtysSubsLayer(map, etysSiteFlowsMap) {
  if (!layersInitialized || !rawEtysSiteList.length) return;
  const flows = etysSiteFlowsMap || {};
  const features = rawEtysSiteList
    .filter((s) => typeof s.lat === "number" && typeof s.lon === "number")
    .map((s) => {
      const f = Array.isArray(flows[s.id]) ? flows[s.id] : [0, 0, 0, 0];
      let hasGsp = Boolean(s.is_gsp);
      if (!hasGsp && rawGspList.length) {
        for (const g of rawGspList) {
          if (
            typeof g.lat === "number" &&
            typeof g.lon === "number" &&
            Math.abs(s.lat - g.lat) < 0.002 &&
            Math.abs(s.lon - g.lon) < 0.0035 &&
            approxDistKm(s.lat, s.lon, g.lat, g.lon) <= 0.15
          ) {
            hasGsp = true;
            break;
          }
        }
      }
      return {
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: [s.lon, s.lat],
        },
        properties: {
          id: s.id,
          name: s.name || s.id,
          max_kv: Number(s.max_kv || 132),
          minor_flop: s.minor_flop || "",
          is_gsp: hasGsp ? 1 : 0,
          circuit_count: Array.isArray(s.circuits) ? s.circuits.length : 0,
          gen_mw: Number(f[0] || 0),
          load_mw: Number(f[1] || 0),
          net_mw: Number(f[2] || 0),
          angle_deg: Number(f[3] || 0),
        },
      };
    });

  const src = map.getSource(ETYS_SUBS_SOURCE);
  if (src) {
    src.setData({ type: "FeatureCollection", features });
  }
}

export function setSelectedEtysSubOnMap(map, siteId) {
  if (!layersInitialized) return;
  map.setFilter(LAYER_ETYS_SELECTED, ["==", ["get", "id"], siteId || ""]);
}

function approxPolylineLenDeg(coords) {
  let len = 0;
  for (let i = 1; i < coords.length; i += 1) {
    const dx = coords[i][0] - coords[i - 1][0];
    const dy = coords[i][1] - coords[i - 1][1];
    len += Math.hypot(dx, dy);
  }
  return len;
}

function getDomesticHvdcRouteForEdge(edgeMeta) {
  if (!edgeMeta || !edgeMeta.hvdc || !rawGridFeatures.length) return null;
  const edgeName = String(edgeMeta.name || "").toLowerCase();
  const findBySubstr = (substr) =>
    rawGridFeatures.find(
      (f) =>
        f?.properties?.hvdc_kind === "domestic" &&
        String(f?.properties?.name || "").toLowerCase().includes(substr) &&
        f?.geometry?.type === "LineString" &&
        Array.isArray(f.geometry.coordinates) &&
        f.geometry.coordinates.length >= 2
    );

  if (edgeName.includes("western link")) {
    const wl = findBySubstr("western link");
    if (!wl) return null;
    const pts = [...wl.geometry.coordinates];
    const last = pts[pts.length - 1];
    // Ensure seamless landing onto Connah's Quay 400 kV (CONQA1)
    if (approxDistKm(last[1], last[0], 53.2276, -3.0726) > 0.3) {
      pts.push([-3.0726, 53.2276]);
    }
    return pts; // Hunterston (HUNE4) -> Connah's Quay (CONQA1)
  }

  if (edgeName.includes("caithness")) {
    const spit = findBySubstr("caithness/spittal");
    const cm = findBySubstr("caithness–moray") || findBySubstr("caithness-moray");
    if (spit && cm) {
      return [...spit.geometry.coordinates, ...cm.geometry.coordinates.slice(1)]; // Spittal -> Noss Head -> Blackhillock
    }
    return cm ? [...cm.geometry.coordinates] : null;
  }

  if (edgeName.includes("shetland")) {
    const shet = findBySubstr("shetland");
    const spit = findBySubstr("caithness/spittal");
    if (shet && spit) {
      return [...shet.geometry.coordinates, ...[...spit.geometry.coordinates].reverse().slice(1)]; // Kergord -> Noss Head -> Spittal
    }
    return shet ? [...shet.geometry.coordinates] : null;
  }
  return null;
}

export function updateCorridorFlows(map, corridorFlowsMap) {
  if (!layersInitialized || !rawGridFeatures.length || !rawFlowSegments.length) return;
  const flows = corridorFlowsMap || {};
  const features = [];
  const emittedHvdcEdgeIds = new Set();

  for (const seg of rawFlowSegments) {
    const [fi, pi, edgeId, sign, share] = seg;
    const rawEdgeMw = Number(flows[String(edgeId)] ?? 0);
    const segFlowMw = rawEdgeMw * Number(share || 1);
    const absMw = Math.abs(segFlowMw);
    if (absMw < 8) continue;

    const gridFeat = rawGridFeatures[fi];
    if (!gridFeat || !gridFeat.geometry) continue;
    const geom = gridFeat.geometry;
    let rawCoords = null;
    if (geom.type === "LineString" && pi === 0) {
      rawCoords = geom.coordinates;
    } else if (geom.type === "MultiLineString") {
      rawCoords = geom.coordinates?.[pi] || null;
    }
    if (!Array.isArray(rawCoords) || rawCoords.length < 2) continue;

    // Orient the EXACT grid_lines.geojson polyline along the DC-solved flow direction.
    const directedSign = rawEdgeMw * sign;
    const coords = directedSign < 0 ? [...rawCoords].reverse() : rawCoords;
    const gProps = gridFeat.properties || {};
    const edgeMeta = rawFlowEdgesById.get(edgeId);
    if (edgeMeta?.hvdc) emittedHvdcEdgeIds.add(Number(edgeId));
    const layerName = gProps.layer;
    const kv =
      layerName === "hvdc"
        ? 500
        : layerName === "400kv"
          ? 400
          : layerName === "275kv"
            ? 275
            : Number(edgeMeta?.kv || 400);
    const kvBucket = kv >= 500 ? "hvdc" : kv >= 380 ? "400kv" : "275kv";
    const segLen = approxPolylineLenDeg(coords);

    features.push({
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: coords,
      },
      properties: {
        id: `${fi}-${pi}`,
        edge_id: edgeId,
        kind: "corridor_flow",
        name: gProps.name || edgeMeta?.name || `${kv} kV Corridor`,
        kv,
        kv_bucket: kvBucket,
        flow_mw: Math.round(segFlowMw),
        abs_mw: absMw,
        show_arrow: absMw >= 250 && segLen >= 0.06 ? 1 : 0,
      },
    });
  }

  // Wire domestic HVDC edges (Western Link, Caithness-Moray, Shetland) into live animated flows
  for (const [edgeId, edgeMeta] of rawFlowEdgesById.entries()) {
    if (!edgeMeta?.hvdc || emittedHvdcEdgeIds.has(Number(edgeId))) continue;
    const rawEdgeMw = Number(flows[String(edgeId)] ?? 0);
    const absMw = Math.abs(rawEdgeMw);
    if (absMw < 5) continue;
    const baseRoute = getDomesticHvdcRouteForEdge(edgeMeta);
    if (!baseRoute || baseRoute.length < 2) continue;
    const coords = rawEdgeMw < 0 ? [...baseRoute].reverse() : baseRoute;
    features.push({
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: coords,
      },
      properties: {
        id: `hvdc-${edgeId}`,
        edge_id: edgeId,
        kind: "corridor_flow",
        name: edgeMeta.name || "Domestic HVDC Link",
        kv: Number(edgeMeta.kv || 500),
        kv_bucket: "hvdc",
        flow_mw: Math.round(rawEdgeMw),
        abs_mw: absMw,
        show_arrow: absMw >= 25 ? 1 : 0,
      },
    });
  }

  const src = map.getSource(CORRIDOR_FLOWS_SOURCE);
  if (src) {
    src.setData({ type: "FeatureCollection", features });
  }
}

export function update132kvFlows(map, corridorFlowsMap, gspDemandMap) {
  if (!layersInitialized || !rawSubtx132Features.length || !rawSubtxSegments.length) return;
  const cFlows = corridorFlowsMap || {};
  const gDem = gspDemandMap || {};
  const features = [];

  for (const seg of rawSubtxSegments) {
    const [fi, pi, mode, refId, sign, share] = seg;
    const subFeat = rawSubtx132Features[fi];
    if (!subFeat || !subFeat.geometry) continue;
    const geom = subFeat.geometry;
    let rawCoords = null;
    if (geom.type === "LineString" && pi === 0) {
      rawCoords = geom.coordinates;
    } else if (geom.type === "MultiLineString") {
      rawCoords = geom.coordinates?.[pi] || null;
    }
    if (!Array.isArray(rawCoords) || rawCoords.length < 2) continue;

    let flowMw = 0;
    let directedSign = Number(sign || 1);
    let gspName = "";
    let gspId = "";
    let method = "radial";
    if (mode === "e") {
      const edgeMw = Number(cFlows[String(refId)] ?? 0);
      flowMw = edgeMw * Number(share || 1);
      directedSign = edgeMw * Number(sign || 1);
      method = "etys";
    } else {
      gspId = String(refId || "");
      const gspMw = Number(gDem[gspId] ?? 0);
      flowMw = gspMw * Number(share || 0.2);
      directedSign = Number(sign || 1);
      gspName = rawGspById.get(gspId)?.name || gspId;
      method = mode === "t" ? "traced" : "radial";
    }

    const absMw = Math.abs(flowMw);
    if (absMw < 1.5) continue;

    const coords = directedSign < 0 ? [...rawCoords].reverse() : rawCoords;
    const props = subFeat.properties || {};
    features.push({
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: coords,
      },
      properties: {
        id: `132-${fi}-${pi}`,
        kind: "subtx_flow",
        role: props.role || "dso_subtransmission",
        name: props.name && !/^\d+$/.test(String(props.name)) ? props.name : "132 kV Circuit",
        method,
        gsp_id: gspId,
        gsp_name: gspName,
        abs_mw: Math.round(absMw),
      },
    });
  }

  const src = map.getSource(SUBTX_132KV_FLOW_SOURCE);
  if (src) {
    src.setData({ type: "FeatureCollection", features });
  }

  // Also orient underground ETYS transmission cables dynamically along live DC corridor flow
  if (rawSubtxInferredFeatures.length) {
    const infSrc = map.getSource(SUBTX_INFERRED_SOURCE);
    if (infSrc) {
      const orientedInf = rawSubtxInferredFeatures.map((feat) => {
        const props = feat?.properties || {};
        if (props.kind === "underground_tx" && props.edge_id != null) {
          const rawMw = Number(cFlows[String(props.edge_id)] ?? 0);
          const dir = rawMw * Number(props.sign || 1);
          if (dir < -0.5 && feat.geometry?.type === "LineString") {
            return {
              ...feat,
              geometry: {
                type: "LineString",
                coordinates: [...feat.geometry.coordinates].reverse(),
              },
            };
          }
        }
        return feat;
      });
      infSrc.setData({ type: "FeatureCollection", features: orientedInf });
    }
  }
}

export function updateGspDemandLayer(map, gspDemandMap) {
  if (!layersInitialized || !rawGspList.length) return;
  const demandMap = gspDemandMap || {};

  const features = rawGspList
    .filter((g) => typeof g.lat === "number" && typeof g.lon === "number")
    .map((g) => ({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [g.lon, g.lat],
      },
      properties: {
        id: g.id,
        name: g.name,
        gsp_group: g.gsp_group || "",
        dno_region_id: g.dno_region_id ?? null,
        dno_name: g.dno_name || "",
        tresp_gwh: g.tresp_gwh ?? null,
        weight_in_dso: g.weight_in_dso ?? 0,
        demand_mw: Number(demandMap[g.id] ?? 0),
      },
    }));

  const src = map.getSource(GSPS_SOURCE);
  if (src) {
    src.setData({ type: "FeatureCollection", features });
  }
}

function buildTaperedConeRing(ux, uy, tx, ty, halfAngleDeg = 4.5, maxHalfWidthKm = 0.35) {
  const cosLat = Math.max(0.35, Math.cos((((uy + ty) * 0.5) * Math.PI) / 180));
  const dxKm = (tx - ux) * 111.32 * cosLat;
  const dyKm = (ty - uy) * 111.32;
  const distKm = Math.hypot(dxKm, dyKm);
  if (distKm < 0.2) return null;

  const baseAng = Math.atan2(dyKm, dxKm);
  const spread = Math.min((halfAngleDeg * Math.PI) / 180, Math.atan2(maxHalfWidthKm, distKm));
  const ring = [[ux, uy]];
  const steps = 4;
  for (let k = 0; k <= steps; k += 1) {
    const ang = baseAng - spread + (2 * spread * k) / steps;
    const px = ux + (distKm * Math.cos(ang)) / (111.32 * cosLat);
    const py = uy + (distKm * Math.sin(ang)) / 111.32;
    ring.push([Number(px.toFixed(5)), Number(py.toFixed(5))]);
  }
  ring.push([ux, uy]);
  return { ring, distKm };
}

function approxDistKm(lat1, lon1, lat2, lon2) {
  const cosLat = Math.max(0.35, Math.cos((((lat1 + lat2) * 0.5) * Math.PI) / 180));
  return Math.hypot((lat1 - lat2) * 111.32, (lon1 - lon2) * 111.32 * cosLat);
}

function buildCurvedArc(fromLonLat, toLonLat, bowFraction = 0.06, steps = 12) {
  const [x1, y1] = fromLonLat;
  const [x2, y2] = toLonLat;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1e-5) {
    return { coords: [fromLonLat, toLonLat], midpoint: [(x1 + x2) / 2, (y1 + y2) / 2] };
  }
  const mx = (x1 + x2) * 0.5;
  const my = (y1 + y2) * 0.5;
  const nx = -dy / len;
  const ny = dx / len;
  const offset = len * bowFraction;
  const cx = mx + nx * offset;
  const cy = my + ny * offset;

  const coords = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const inv = 1 - t;
    const px = inv * inv * x1 + 2 * inv * t * cx + t * t * x2;
    const py = inv * inv * y1 + 2 * inv * t * cy + t * t * y2;
    coords.push([Number(px.toFixed(5)), Number(py.toFixed(5))]);
  }
  const midIdx = Math.floor(steps / 2);
  return { coords, midpoint: coords[midIdx] };
}

const SPOTLIGHT_DIM_TARGETS = [
  [LAYER_400KV, "line-opacity", 0.14],
  [LAYER_400KV_GLOW, "line-opacity", 0.03],
  [LAYER_275KV, "line-opacity", 0.1],
  [LAYER_132KV_SCOTLAND, "line-opacity", 0.1],
  [LAYER_132KV_DSO, "line-opacity", 0.08],
  [LAYER_132KV_BRIDGES, "line-opacity", 0.08],
  [LAYER_132KV_BRIDGES_CORE, "line-opacity", 0.08],
  [LAYER_132KV_BRIDGES_ANIM, "line-opacity", 0.08],
  [LAYER_UG_TX, "line-opacity", 0.1],
  [LAYER_UG_TX_CORE, "line-opacity", 0.1],
  [LAYER_UG_TX_ANIM, "line-opacity", 0.08],
  [LAYER_HVDC_DOMESTIC, "line-opacity", 0.14],
  [LAYER_CORRIDOR_FLOW_ANIM, "line-opacity", 0.1],
  [LAYER_CORRIDOR_FLOW_ARROWS, "icon-opacity", 0.1],
  [LAYER_IC_LINES, "line-opacity", 0.14],
  [LAYER_IC_GLOW, "line-opacity", 0.04],
  [LAYER_IC_ANIM, "line-opacity", 0.08],
  [LAYER_132KV_SCOTLAND_ANIM, "line-opacity", 0.08],
  [LAYER_132KV_DSO_ANIM, "line-opacity", 0.08],
  [LAYER_UG_CONES, "fill-opacity", 0.02],
  [LAYER_UG_PULSES, "line-opacity", 0.06],
  [LAYER_PRIMARY_CONES, "fill-opacity", 0.015],
  [LAYER_PRIMARY_PULSES, "line-opacity", 0.06],
  [LAYER_STATION_SPURS, "line-opacity", 0.08],
  [LAYER_STATION_SPURS_ANIM, "line-opacity", 0.06],
  [LAYER_STATION_SPURS_OFFLINE, "line-opacity", 0.06],
];

// Major GB estuary / strait barrier polylines — prevent inferred distribution cones crossing open water
const GB_ESTUARY_BARRIERS = [
  // Firth of Clyde (Clydebank/Renfrew -> Erskine Bridge -> Bowling, Dumbarton, Greenock, Gourock)
  [[-4.38, 55.885], [-4.42, 55.895], [-4.46, 55.92], [-4.56, 55.935], [-4.68, 55.965], [-4.86, 55.975], [-4.95, 55.91]],
  // Firth of Forth (Kincardine -> Forth Bridges -> Inchkeith -> outer Firth)
  [[-3.72, 56.07], [-3.40, 56.00], [-3.15, 56.04], [-2.75, 56.13]],
  // Severn Estuary (Severn Crossing -> Avonmouth -> Cardiff -> Weston -> Barry)
  [[-2.62, 51.62], [-2.76, 51.51], [-3.02, 51.40], [-3.35, 51.31]],
  // Humber Estuary (Humber Bridge -> Hull -> Immingham -> Spurn)
  [[-0.45, 53.71], [-0.25, 53.72], [-0.08, 53.64], [0.14, 53.56]],
  // Mersey Estuary (Runcorn -> Garston -> Liverpool/Birkenhead -> mouth)
  [[-2.74, 53.35], [-2.91, 53.34], [-3.01, 53.40], [-3.05, 53.46]],
  // The Solent (Hurst Point -> Cowes -> Spithead)
  [[-1.56, 50.71], [-1.31, 50.77], [-1.05, 50.75]],
  // Thames Estuary (Dartford -> Tilbury -> Canvey -> Southend/Sheerness)
  [[0.25, 51.47], [0.42, 51.45], [0.62, 51.50], [0.85, 51.49]],
  // Firth of Tay (Tay Bridge -> Tayport -> mouth)
  [[-3.02, 56.45], [-2.88, 56.46], [-2.74, 56.45]],
  // Menai Strait
  [[-4.34, 53.14], [-4.16, 53.22], [-4.08, 53.28]],
  // Moray / Beauly / Cromarty / Dornoch Firths
  [[-4.26, 57.50], [-4.05, 57.58], [-3.80, 57.62]],
  [[-4.30, 57.66], [-4.00, 57.70]],
  [[-4.22, 57.86], [-3.98, 57.85]],
];

function _segIntersects(ax, ay, bx, by, cx, cy, dx, dy) {
  const ccw = (p1x, p1y, p2x, p2y, p3x, p3y) =>
    (p3y - p1y) * (p2x - p1x) > (p2y - p1y) * (p3x - p1x);
  return (
    ccw(ax, ay, cx, cy, dx, dy) !== ccw(bx, by, cx, cy, dx, dy) &&
    ccw(ax, ay, bx, by, cx, cy) !== ccw(ax, ay, bx, by, dx, dy)
  );
}

function crossesMajorEstuary(lon1, lat1, lon2, lat2) {
  for (const poly of GB_ESTUARY_BARRIERS) {
    for (let i = 0; i < poly.length - 1; i += 1) {
      const [cx, cy] = poly[i];
      const [dx, dy] = poly[i + 1];
      if (_segIntersects(lon1, lat1, lon2, lat2, cx, cy, dx, dy)) {
        return true;
      }
    }
  }
  return false;
}

function getPhysicalOsmGraph() {
  if (physicalOsmGraph) return physicalOsmGraph;

  const rawLines = [];
  for (const feat of rawGridFeatures) {
    const p = feat?.properties || {};
    const lay = p.layer;
    if (lay === "construction" || p.hvdc_kind === "interconnector" || p.hvdc_kind === "subsea_ac") {
      continue;
    }
    const kv = lay === "hvdc" ? 500 : lay === "400kv" ? 400 : lay === "275kv" ? 275 : 132;
    const g = feat?.geometry;
    if (!g) continue;
    const cls = g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : [];
    for (const cl of cls) {
      if (Array.isArray(cl) && cl.length >= 2) {
        rawLines.push({ coords: cl, kv, buried: false });
      }
    }
  }
  for (const feat of rawSubtx132Features) {
    const g = feat?.geometry;
    if (!g) continue;
    const cls = g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : [];
    for (const cl of cls) {
      if (Array.isArray(cl) && cl.length >= 2) {
        rawLines.push({ coords: cl, kv: 132, buried: false });
      }
    }
  }
  for (const feat of rawSubtxInferredFeatures) {
    const p = feat?.properties || {};
    if (p.kind !== "healed_bridge" && p.kind !== "underground_tx") continue;
    const g = feat?.geometry;
    if (g?.type === "LineString" && Array.isArray(g.coordinates) && g.coordinates.length >= 2) {
      rawLines.push({ coords: g.coordinates, kv: Number(p.kv || 132), buried: true });
    }
  }

  // Detect shared junction cells (~180 m grid) so T-junctions & crossings are navigable nodes
  const cellTouch = new Map();
  const cellKey = (lon, lat) => `${Math.round(lon * 420)},${Math.round(lat * 640)}`;
  for (let li = 0; li < rawLines.length; li += 1) {
    const seen = new Set();
    const cl = rawLines[li].coords;
    for (let i = 0; i < cl.length; i += 1) {
      const k = cellKey(cl[i][0], cl[i][1]);
      if (!seen.has(k)) {
        seen.add(k);
        cellTouch.set(k, (cellTouch.get(k) || 0) + 1);
      }
    }
  }

  const nodes = []; // [lon, lat]
  const nodeBuckets = new Map();
  const adj = [];

  function getOrAddNode(lon, lat) {
    const cx = Math.floor(lon / 0.003);
    const cy = Math.floor(lat / 0.003);
    let bestId = -1;
    let bestD = 0.22; // 220 m junction merge
    for (let dx = -2; dx <= 2; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        const list = nodeBuckets.get(`${cx + dx},${cy + dy}`);
        if (!list) continue;
        for (const nid of list) {
          const d = approxDistKm(lat, lon, nodes[nid][1], nodes[nid][0]);
          if (d < bestD) {
            bestD = d;
            bestId = nid;
          }
        }
      }
    }
    if (bestId >= 0) return bestId;
    const nid = nodes.length;
    nodes.push([lon, lat]);
    adj.push([]);
    const bk = `${cx},${cy}`;
    if (!nodeBuckets.has(bk)) nodeBuckets.set(bk, []);
    nodeBuckets.get(bk).push(nid);
    return nid;
  }

  for (const item of rawLines) {
    const cl = item.coords;
    let segStart = 0;
    let uNode = getOrAddNode(cl[0][0], cl[0][1]);
    for (let i = 1; i < cl.length; i += 1) {
      const isEnd = i === cl.length - 1;
      const isShared = !isEnd && (cellTouch.get(cellKey(cl[i][0], cl[i][1])) || 0) >= 2;
      if (!isEnd && !isShared) continue;
      const vNode = getOrAddNode(cl[i][0], cl[i][1]);
      if (vNode !== uNode) {
        const subCoords = cl.slice(segStart, i + 1);
        let lenKm = 0;
        for (let k = 1; k < subCoords.length; k += 1) {
          lenKm += approxDistKm(
            subCoords[k - 1][1],
            subCoords[k - 1][0],
            subCoords[k][1],
            subCoords[k][0]
          );
        }
        lenKm = Math.max(0.05, lenKm);
        adj[uNode].push({ to: vNode, lenKm, kv: item.kv, buried: item.buried, coords: subCoords, rev: false });
        adj[vNode].push({ to: uNode, lenKm, kv: item.kv, buried: item.buried, coords: subCoords, rev: true });
        uNode = vNode;
        segStart = i;
      }
    }
  }

  physicalOsmGraph = { nodes, nodeBuckets, adj };
  return physicalOsmGraph;
}

function findPhysicalOsmPath(fromLonLat, toLonLat, targetKv = 400) {
  const graph = getPhysicalOsmGraph();
  if (!graph || !graph.nodes.length) return null;

  const [fx, fy] = fromLonLat;
  const [tx, ty] = toLonLat;
  const crowKm = approxDistKm(fy, fx, ty, tx);
  if (crowKm < 0.05) return null;

  const snapRadiusKm = Math.min(2.2, Math.max(1.2, crowKm * 0.25));
  const collectNear = (lon, lat, rKm) => {
    const hits = [];
    const span = Math.max(2, Math.ceil((rKm / 65) / 0.003) + 1);
    const cx = Math.floor(lon / 0.003);
    const cy = Math.floor(lat / 0.003);
    for (let dx = -span; dx <= span; dx += 1) {
      for (let dy = -span; dy <= span; dy += 1) {
        const list = graph.nodeBuckets.get(`${cx + dx},${cy + dy}`);
        if (!list) continue;
        for (const nid of list) {
          const d = approxDistKm(lat, lon, graph.nodes[nid][1], graph.nodes[nid][0]);
          if (d <= rKm) hits.push([nid, d]);
        }
      }
    }
    hits.sort((a, b) => a[1] - b[1]);
    return hits.slice(0, 10);
  };

  const starts = collectNear(fx, fy, snapRadiusKm);
  const goals = collectNear(tx, ty, snapRadiusKm);
  if (!starts.length || !goals.length) return null;

  const goalDistMap = new Map(goals);
  const maxCost = Math.max(8.0, crowKm * 2.55);
  const n = graph.nodes.length;
  const dist = new Float64Array(n);
  dist.fill(Infinity);
  const prevNode = new Int32Array(n);
  prevNode.fill(-1);
  const prevEdge = new Array(n);

  // Compact binary min-heap of [cost, nid]
  const heap = [];
  const push = (cost, nid) => {
    heap.push([cost, nid]);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      const tmp = heap[p];
      heap[p] = heap[i];
      heap[i] = tmp;
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      const len = heap.length;
      while (true) {
        const l = (i << 1) + 1;
        const r = l + 1;
        let m = i;
        if (l < len && heap[l][0] < heap[m][0]) m = l;
        if (r < len && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        const tmp = heap[m];
        heap[m] = heap[i];
        heap[i] = tmp;
        i = m;
      }
    }
    return top;
  };

  for (const [sid, sd] of starts) {
    const initCost = sd * 1.4;
    if (initCost < dist[sid]) {
      dist[sid] = initCost;
      push(initCost, sid);
    }
  }

  let bestGoal = -1;
  let bestGoalTotal = maxCost;
  const kvTarget = Number(targetKv || 400);

  while (heap.length) {
    const [curCost, u] = pop();
    if (curCost > dist[u] + 1e-6 || curCost > bestGoalTotal) continue;
    if (goalDistMap.has(u)) {
      const tot = curCost + goalDistMap.get(u) * 1.4;
      if (tot < bestGoalTotal) {
        bestGoalTotal = tot;
        bestGoal = u;
      }
    }
    const edges = graph.adj[u];
    for (let i = 0; i < edges.length; i += 1) {
      const e = edges[i];
      let kvMult = 1.0;
      if (kvTarget >= 380) {
        kvMult = e.kv >= 380 ? 1.0 : e.kv >= 250 ? 1.2 : 1.85;
      } else if (kvTarget >= 250) {
        kvMult = e.kv === 275 ? 1.0 : e.kv >= 380 ? 1.15 : 1.55;
      } else {
        kvMult = e.kv <= 132 ? 1.0 : e.kv === 275 ? 1.35 : 1.7;
      }
      const stepCost = e.lenKm * kvMult * (e.buried ? 1.12 : 1.0);
      const nc = curCost + stepCost;
      if (nc < dist[e.to] && nc <= bestGoalTotal) {
        dist[e.to] = nc;
        prevNode[e.to] = u;
        prevEdge[e.to] = e;
        push(nc, e.to);
      }
    }
  }

  if (bestGoal < 0) return null;

  // Reconstruct stitched physical OSM polyline coordinates
  const edgeChain = [];
  let cur = bestGoal;
  while (prevNode[cur] >= 0) {
    edgeChain.push(prevEdge[cur]);
    cur = prevNode[cur];
  }
  if (!edgeChain.length) return null;
  edgeChain.reverse();

  const stitched = [];
  const firstPt = edgeChain[0].rev
    ? edgeChain[0].coords[edgeChain[0].coords.length - 1]
    : edgeChain[0].coords[0];
  if (approxDistKm(fy, fx, firstPt[1], firstPt[0]) > 0.04) {
    stitched.push([fx, fy]);
  }
  for (const e of edgeChain) {
    const pts = e.rev ? [...e.coords].reverse() : e.coords;
    for (let k = 0; k < pts.length; k += 1) {
      if (
        !stitched.length ||
        Math.abs(stitched[stitched.length - 1][0] - pts[k][0]) > 1e-6 ||
        Math.abs(stitched[stitched.length - 1][1] - pts[k][1]) > 1e-6
      ) {
        stitched.push(pts[k]);
      }
    }
  }
  const lastPt = stitched[stitched.length - 1];
  if (approxDistKm(ty, tx, lastPt[1], lastPt[0]) > 0.04) {
    stitched.push([tx, ty]);
  }
  return stitched.length >= 2 ? stitched : null;
}

function getOsmPolylinesForEdge(edgeId, rawFlowMw) {
  const results = [];
  const eid = Number(edgeId);
  if (!Number.isFinite(eid)) return results;

  const edgeMeta = rawFlowEdgesById.get(eid);
  if (edgeMeta?.hvdc) {
    const hvdcRoute = getDomesticHvdcRouteForEdge(edgeMeta);
    if (hvdcRoute && hvdcRoute.length >= 2) {
      results.push(Number(rawFlowMw || 0) < 0 ? [...hvdcRoute].reverse() : hvdcRoute);
      return results;
    }
  }

  for (const seg of rawFlowSegments) {
    const [fi, pi, segEid, sign] = seg;
    if (Number(segEid) !== eid) continue;
    const feat = rawGridFeatures[fi];
    const geom = feat?.geometry;
    if (!geom) continue;
    const rawCoords =
      geom.type === "LineString" && pi === 0
        ? geom.coordinates
        : geom.type === "MultiLineString"
          ? geom.coordinates?.[pi]
          : null;
    if (!Array.isArray(rawCoords) || rawCoords.length < 2) continue;
    const directedSign = Number(rawFlowMw || 0) * Number(sign || 1);
    const coords = directedSign < 0 ? [...rawCoords].reverse() : rawCoords;
    results.push(coords);
  }

  for (const seg of rawSubtxSegments) {
    const [fi, pi, mode, refId, sign] = seg;
    if (mode !== "e" || Number(refId) !== eid) continue;
    const feat = rawSubtx132Features[fi];
    const geom = feat?.geometry;
    if (!geom) continue;
    const rawCoords =
      geom.type === "LineString" && pi === 0
        ? geom.coordinates
        : geom.type === "MultiLineString"
          ? geom.coordinates?.[pi]
          : null;
    if (!Array.isArray(rawCoords) || rawCoords.length < 2) continue;
    const directedSign = Number(rawFlowMw || 0) * Number(sign || 1);
    const coords = directedSign < 0 ? [...rawCoords].reverse() : rawCoords;
    results.push(coords);
  }
  return results;
}

function getWireTraced132kvPolylinesForGsp(gspId) {
  const results = [];
  if (!gspId) return results;
  for (const seg of rawSubtxSegments) {
    const [fi, pi, mode, refId, sign] = seg;
    if (mode !== "t" || String(refId) !== String(gspId)) continue;
    const feat = rawSubtx132Features[fi];
    const geom = feat?.geometry;
    if (!geom) continue;
    const rawCoords =
      geom.type === "LineString" && pi === 0
        ? geom.coordinates
        : geom.type === "MultiLineString"
          ? geom.coordinates?.[pi]
          : null;
    if (!Array.isArray(rawCoords) || rawCoords.length < 2) continue;
    const coords = Number(sign || 1) < 0 ? [...rawCoords].reverse() : rawCoords;
    results.push(coords);
  }
  return results;
}

function polylineMidpoint(coords) {
  if (!Array.isArray(coords) || !coords.length) return null;
  if (coords.length === 1) return coords[0];
  let total = 0;
  const lens = [];
  for (let i = 0; i < coords.length - 1; i += 1) {
    const l = Math.hypot(coords[i + 1][0] - coords[i][0], coords[i + 1][1] - coords[i][1]);
    lens.push(l);
    total += l;
  }
  const half = total * 0.5;
  let acc = 0;
  for (let i = 0; i < lens.length; i += 1) {
    if (acc + lens[i] >= half && lens[i] > 1e-9) {
      const t = (half - acc) / lens[i];
      return [
        coords[i][0] + t * (coords[i + 1][0] - coords[i][0]),
        coords[i][1] + t * (coords[i + 1][1] - coords[i][1]),
      ];
    }
    acc += lens[i];
  }
  return coords[Math.floor(coords.length / 2)];
}

function applySpotlightDimming(map, dimActive) {
  if (!layersInitialized || dimActive === currentSpotlightDimmed) return;
  currentSpotlightDimmed = dimActive;
  for (const [layerId, prop, dimVal] of SPOTLIGHT_DIM_TARGETS) {
    if (!map.getLayer(layerId)) continue;
    const key = `${layerId}|${prop}`;
    if (dimActive) {
      if (!savedSpotlightOpacities.has(key)) {
        savedSpotlightOpacities.set(key, map.getPaintProperty(layerId, prop));
      }
      map.setPaintProperty(layerId, prop, dimVal);
    } else if (savedSpotlightOpacities.has(key)) {
      map.setPaintProperty(layerId, prop, savedSpotlightOpacities.get(key));
    }
  }
}

export function setNodeFlowIsolation(map, payload) {
  if (!layersInitialized) return;
  const lineSrc = map.getSource(NODE_ISOLATION_SOURCE);
  const labelSrc = map.getSource(NODE_ISOLATION_LABELS_SOURCE);
  const setVis = (id, vis) => {
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, "visibility", vis ? "visible" : "none");
    }
  };

  const hasLinks = Array.isArray(payload?.links) && payload.links.length > 0;
  const traced132 = payload?.gspId ? getWireTraced132kvPolylinesForGsp(payload.gspId) : [];

  if (!payload || (!hasLinks && !traced132.length)) {
    currentIsolationActive = false;
    applySpotlightDimming(map, false);
    lineSrc?.setData({ type: "FeatureCollection", features: [] });
    labelSrc?.setData({ type: "FeatureCollection", features: [] });
    setVis(LAYER_ISOLATE_GLOW, false);
    setVis(LAYER_ISOLATE_LINE, false);
    setVis(LAYER_ISOLATE_SPECULATIVE, false);
    setVis(LAYER_ISOLATE_ANIM, false);
    setVis(LAYER_ISOLATE_ARROWS, false);
    setVis(LAYER_ISOLATE_LABELS, false);
    return;
  }

  currentIsolationActive = true;
  applySpotlightDimming(map, Boolean(payload.dimBackground));
  const visOn = currentGbActive;
  setVis(LAYER_ISOLATE_GLOW, visOn);
  setVis(LAYER_ISOLATE_LINE, visOn);
  setVis(LAYER_ISOLATE_SPECULATIVE, visOn);
  setVis(LAYER_ISOLATE_ANIM, visOn && currentAnimateFlows);
  setVis(LAYER_ISOLATE_ARROWS, visOn);
  setVis(LAYER_ISOLATE_LABELS, visOn);

  const lineFeatures = [];
  const labelFeatures = [];

  (payload.links || []).forEach((link, idx) => {
    const hasExplicitCoords = Array.isArray(link.coords) && link.coords.length >= 2;
    if (!hasExplicitCoords && (!Array.isArray(link.from) || !Array.isArray(link.to))) return;
    const absMw = Math.abs(Number(link.mw || 0));
    const dir = link.dir || "idle";

    // Explicit pre-built cable/spur geometry (e.g., generator connection spurs)
    if (hasExplicitCoords) {
      lineFeatures.push({
        type: "Feature",
        geometry: { type: "LineString", coordinates: link.coords },
        properties: {
          kind: "isolated_flow",
          dir,
          abs_mw: absMw,
          title: link.title || "",
          mw_label: link.mw_label || "",
          sub: link.sub || "",
        },
      });
      if (link.label) {
        const mid = polylineMidpoint(link.coords);
        if (mid) {
          labelFeatures.push({
            type: "Feature",
            geometry: { type: "Point", coordinates: mid },
            properties: { dir, label: link.label },
          });
        }
      }
      return;
    }

    // Domestic HVDC edges always use their exact subsea HVDC polyline rather than overland OSM routing
    const edgeMeta = link.edge_id != null ? rawFlowEdgesById.get(Number(link.edge_id)) : null;
    if (edgeMeta?.hvdc) {
      const hvdcLines = getOsmPolylinesForEdge(link.edge_id, link.raw_flow_mw ?? link.mw);
      if (hvdcLines.length) {
        for (const coords of hvdcLines) {
          lineFeatures.push({
            type: "Feature",
            geometry: { type: "LineString", coordinates: coords },
            properties: {
              kind: "isolated_flow",
              dir,
              abs_mw: absMw,
              title: link.title || "",
              mw_label: link.mw_label || "",
              sub: link.sub || "",
            },
          });
        }
        if (link.label) {
          const mid = polylineMidpoint(hvdcLines[0]);
          if (mid) {
            labelFeatures.push({
              type: "Feature",
              geometry: { type: "Point", coordinates: mid },
              properties: { dir, label: link.label },
            });
          }
        }
        return;
      }
    }

    // Inferred 66/33 kV primary feeder cone (no 66/33 kV OSM wires): follow the exact straight
    // cone geometry (or route along the real 132 kV line to its T-tap point if tapped) instead of
    // snapping onto unrelated nearby transmission lines or bowing off the cone.
    if (Array.isArray(link.tapPoint) && link.tapPoint.length === 2) {
      const tapPath = findPhysicalOsmPath(link.from, link.tapPoint, 132);
      if (tapPath && tapPath.length >= 2) {
        const lastTap = tapPath[tapPath.length - 1];
        const finalCoords =
          approxDistKm(link.to[1], link.to[0], lastTap[1], lastTap[0]) > 0.04
            ? [...tapPath, link.to]
            : tapPath;
        lineFeatures.push({
          type: "Feature",
          geometry: { type: "LineString", coordinates: finalCoords },
          properties: {
            kind: "isolated_flow",
            dir,
            abs_mw: absMw,
            title: link.title || "",
            mw_label: link.mw_label || "",
            sub: link.sub || "",
          },
        });
        if (link.label) {
          const mid = polylineMidpoint(finalCoords);
          if (mid) {
            labelFeatures.push({
              type: "Feature",
              geometry: { type: "Point", coordinates: mid },
              properties: { dir, label: link.label },
            });
          }
        }
        return;
      }
    }

    if (link.straightFeeder) {
      const coords = [link.from, link.to];
      const midpoint = [(link.from[0] + link.to[0]) * 0.5, (link.from[1] + link.to[1]) * 0.5];
      lineFeatures.push({
        type: "Feature",
        geometry: { type: "LineString", coordinates: coords },
        properties: {
          kind: "isolated_flow",
          speculative: 1,
          dir,
          abs_mw: absMw,
          title: link.title || "",
          mw_label: link.mw_label || "",
          sub: link.sub || "Inferred 66/33 kV distribution feeder",
        },
      });
      if (link.label) {
        labelFeatures.push({
          type: "Feature",
          geometry: { type: "Point", coordinates: midpoint },
          properties: { dir, label: link.label },
        });
      }
      return;
    }

    // Route Spotlight directly along the REAL contiguous physical OSM + buried-cable
    // shortest path connecting `from` -> `to`; fall back to edge-projected OSM segments
    // or a curved arc only if no physical OSM route exists.
    const routedPath = findPhysicalOsmPath(link.from, link.to, link.kv || 400);
    if (routedPath && routedPath.length >= 2) {
      lineFeatures.push({
        type: "Feature",
        geometry: { type: "LineString", coordinates: routedPath },
        properties: {
          kind: "isolated_flow",
          dir,
          abs_mw: absMw,
          title: link.title || "",
          mw_label: link.mw_label || "",
          sub: link.sub || "",
        },
      });
      if (link.label) {
        const mid = polylineMidpoint(routedPath);
        if (mid) {
          labelFeatures.push({
            type: "Feature",
            geometry: { type: "Point", coordinates: mid },
            properties: { dir, label: link.label },
          });
        }
      }
      return;
    }

    const osmLines =
      link.edge_id != null ? getOsmPolylinesForEdge(link.edge_id, link.raw_flow_mw ?? link.mw) : [];

    if (osmLines.length) {
      let bestLine = osmLines[0];
      let bestLen = -1;
      for (const coords of osmLines) {
        const len = approxPolylineLenDeg(coords);
        if (len > bestLen) {
          bestLen = len;
          bestLine = coords;
        }
        lineFeatures.push({
          type: "Feature",
          geometry: { type: "LineString", coordinates: coords },
          properties: {
            kind: "isolated_flow",
            dir,
            abs_mw: absMw,
            title: link.title || "",
            mw_label: link.mw_label || "",
            sub: link.sub || "",
          },
        });
      }
      if (link.label) {
        const mid = polylineMidpoint(bestLine);
        if (mid) {
          labelFeatures.push({
            type: "Feature",
            geometry: { type: "Point", coordinates: mid },
            properties: { dir, label: link.label },
          });
        }
      }
      return;
    }

    const bow = link.bow != null ? link.bow : (idx % 2 === 0 ? 0.055 : -0.055);
    const { coords, midpoint } = buildCurvedArc(link.from, link.to, bow);

    lineFeatures.push({
      type: "Feature",
      geometry: { type: "LineString", coordinates: coords },
      properties: {
        kind: "isolated_flow",
        speculative: 1,
        dir,
        abs_mw: absMw,
        title: link.title || "",
        mw_label: link.mw_label || "",
        sub: link.sub ? `${link.sub} (unmapped route)` : "Speculative / unmapped route",
      },
    });

    if (link.label) {
      labelFeatures.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: midpoint },
        properties: {
          dir,
          label: link.label,
        },
      });
    }
  });

  // If a GSP is selected, also light up its real wire-traced 132 kV OSM feeders in downstream amber
  if (traced132.length) {
    for (const coords of traced132) {
      lineFeatures.push({
        type: "Feature",
        geometry: { type: "LineString", coordinates: coords },
        properties: {
          kind: "isolated_flow",
          dir: "out",
          abs_mw: 40,
          title: `${payload.gspName || payload.gspId} → 132 kV Distribution Feeder`,
          mw_label: "132 kV Wire-Traced",
          sub: "Downstream 132 kV sub-transmission circuit fed from this GSP",
        },
      });
    }
  }

  lineSrc?.setData({ type: "FeatureCollection", features: lineFeatures });
  labelSrc?.setData({ type: "FeatureCollection", features: labelFeatures });
}

function closestPointOnSegmentKm(lon, lat, ax, ay, bx, by) {
  const cosLat = Math.max(0.3, Math.cos((lat * Math.PI) / 180));
  const px = (lon - ax) * 111.32 * cosLat;
  const py = (lat - ay) * 111.32;
  const vx = (bx - ax) * 111.32 * cosLat;
  const vy = (by - ay) * 111.32;
  const v2 = vx * vx + vy * vy;
  const t = v2 < 1e-12 ? 0 : Math.max(0, Math.min(1, (px * vx + py * vy) / v2));
  const tx = ax + (bx - ax) * t;
  const ty = ay + (by - ay) * t;
  const dx = px - vx * t;
  const dy = py - vy * t;
  return { distKm: Math.hypot(dx, dy), lon: tx, lat: ty };
}

function rebuildPrimaryFeeders(map) {
  if (!layersInitialized || !rawPrimaryPayload || !Array.isArray(rawPrimaryPayload.items)) return;

  const primaries = [];
  const hubs = [];
  const HUB_CELL = 0.25;
  const hubBuckets = new Map();

  function registerHub(hub) {
    if (!Number.isFinite(hub.lon) || !Number.isFinite(hub.lat)) return;
    const hIdx = hubs.length;
    hubs.push(hub);
    const bk = `${Math.floor(hub.lon / HUB_CELL)},${Math.floor(hub.lat / HUB_CELL)}`;
    if (!hubBuckets.has(bk)) hubBuckets.set(bk, []);
    hubBuckets.get(bk).push(hIdx);
  }

  for (const g of rawGspList) {
    registerHub({
      id: g.id,
      kind: "gsp",
      name: g.name || g.id,
      lon: Number(g.lon),
      lat: Number(g.lat),
      gspId: g.id,
      dnoId: g.dno_region_id != null ? Number(g.dno_region_id) : null,
    });
  }

  for (const e of rawEtysSiteList) {
    if (Number(e.max_kv || 400) <= 132 && !e.is_gsp) {
      registerHub({
        id: e.id,
        kind: "etys",
        name: e.name || e.id,
        lon: Number(e.lon),
        lat: Number(e.lat),
        gspId: "",
        dnoId: e.dno_region_id != null ? Number(e.dno_region_id) : null,
      });
    }
  }

  for (const row of rawPrimaryPayload.items) {
    const id = Number(row[0]);
    const name = row[1];
    const tier = row[2];
    const kv = row[3];
    const gspId = row[6] || "";
    const dnoId = row[7] != null ? Number(row[7]) : null;
    const lat = Number(row[8]);
    const lon = Number(row[9]);
    const parentBspId = row[11] != null ? Number(row[11]) : null;
    if (tier === "bsp") {
      registerHub({
        id,
        kind: "bsp",
        name,
        lon,
        lat,
        gspId,
        dnoId,
      });
    } else if (tier === "primary") {
      primaries.push({ id, name, kv, gspId, dnoId, lat, lon, parentBspId });
    }
  }

  // Spatial bucket index of all 132 kV line segments so primaries sitting just off a passing
  // 132 kV circuit (e.g. Strathloanhead) tap cleanly into the line instead of being marooned.
  const SEG_CELL = 0.04;
  const segs132 = [];
  const segBuckets = new Map();
  for (const feat of rawSubtx132Features) {
    const geom = feat?.geometry;
    if (!geom) continue;
    const lines =
      geom.type === "LineString"
        ? [geom.coordinates]
        : geom.type === "MultiLineString"
          ? geom.coordinates
          : [];
    const lineName = feat.properties?.name || "132 kV Circuit";
    for (const cl of lines) {
      for (let i = 0; i < cl.length - 1; i += 1) {
        const ax = Number(cl[i][0]);
        const ay = Number(cl[i][1]);
        const bx = Number(cl[i + 1][0]);
        const by = Number(cl[i + 1][1]);
        const sidx = segs132.length;
        segs132.push([ax, ay, bx, by, lineName]);
        const x0 = Math.floor(Math.min(ax, bx) / SEG_CELL);
        const x1 = Math.floor(Math.max(ax, bx) / SEG_CELL);
        const y0 = Math.floor(Math.min(ay, by) / SEG_CELL);
        const y1 = Math.floor(Math.max(ay, by) / SEG_CELL);
        for (let cx = x0; cx <= x1; cx += 1) {
          for (let cy = y0; cy <= y1; cy += 1) {
            const bk = `${cx},${cy}`;
            if (!segBuckets.has(bk)) segBuckets.set(bk, []);
            segBuckets.get(bk).push(sidx);
          }
        }
      }
    }
  }

  function nearest132Tap(lon, lat, maxKm) {
    if (!segs132.length) return null;
    const cx = Math.floor(lon / SEG_CELL);
    const cy = Math.floor(lat / SEG_CELL);
    let best = null;
    const seen = new Set();
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        const list = segBuckets.get(`${cx + dx},${cy + dy}`);
        if (!list) continue;
        for (const sidx of list) {
          if (seen.has(sidx)) continue;
          seen.add(sidx);
          const s = segs132[sidx];
          const hit = closestPointOnSegmentKm(lon, lat, s[0], s[1], s[2], s[3]);
          if (hit.distKm <= maxKm && (!best || hit.distKm < best.distKm)) {
            best = { ...hit, name: s[4] };
          }
        }
      }
    }
    return best;
  }

  const feederFeatures = [];

  function pushPrimaryConeAndPulse(upLon, upLat, p, upName, upKind, distKm) {
    const commonProps = {
      primary_id: p.id,
      primary_name: p.name,
      kv: p.kv,
      upstream_name: upName,
      upstream_kind: upKind,
      dist_km: Number(distKm.toFixed(1)),
    };
    const cone = buildTaperedConeRing(upLon, upLat, p.lon, p.lat, 3.4, 0.22);
    if (cone) {
      feederFeatures.push({
        type: "Feature",
        geometry: { type: "Polygon", coordinates: [cone.ring] },
        properties: { ...commonProps, kind: "primary_cone" },
      });
    }
    feederFeatures.push({
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [
          [Number(upLon.toFixed(5)), Number(upLat.toFixed(5))],
          [p.lon, p.lat],
        ],
      },
      properties: { ...commonProps, kind: "primary_pulse" },
    });
  }

  function nearestRealHub(p, maxKm) {
    const cx = Math.floor(p.lon / HUB_CELL);
    const cy = Math.floor(p.lat / HUB_CELL);
    let best = null;
    let bestScore = Infinity;
    for (let dx = -4; dx <= 4; dx += 1) {
      for (let dy = -2; dy <= 2; dy += 1) {
        const list = hubBuckets.get(`${cx + dx},${cy + dy}`);
        if (!list) continue;
        for (const hIdx of list) {
          const h = hubs[hIdx];
          const d = approxDistKm(p.lat, p.lon, h.lat, h.lon);
          if (d > maxKm) continue;
          let mult = 1.0;
          if (p.parentBspId != null && h.kind === "bsp" && h.id === p.parentBspId) {
            mult = 0.85;
          } else if (h.gspId && p.gspId && h.gspId === p.gspId) {
            mult = 0.90;
          } else if (h.dnoId != null && p.dnoId != null && h.dnoId === p.dnoId) {
            mult = 0.95;
          }
          const score = d * mult;
          if (score < bestScore) {
            if (crossesMajorEstuary(h.lon, h.lat, p.lon, p.lat)) continue;
            bestScore = score;
            best = { ...h, distKm: d };
          }
        }
      }
    }
    return best;
  }

  // Known SSEN 33 kV island subsea distribution landing hubs so Scottish islands
  // (Orkney, Shetland outer islands, Outer Hebrides, Mull, Islay, Arran) wire cleanly
  // to their real subsea cables instead of floating marooned.
  const ISLAND_SUBSEA_HUBS = [
    {
      id: "island-orkney",
      name: "Kirkwall (Orkney 33 kV Subsea)",
      lon: -2.960,
      lat: 58.980,
      gspId: "THSO_P",
      dnoId: 17,
      cable: [[-3.536, 58.587], [-3.320, 58.745], [-3.185, 58.855], [-2.960, 58.980]],
      fromName: "Thurso GSP",
    },
    {
      id: "island-uist",
      name: "Lochmaddy / Uist (33 kV Subsea)",
      lon: -7.170,
      lat: 57.595,
      gspId: "ARMO_P",
      dnoId: 17,
      cable: [[-6.646, 57.554], [-6.910, 57.575], [-7.170, 57.595]],
      fromName: "Ardmore GSP (Skye)",
    },
    {
      id: "island-mull",
      name: "Craignure (Mull 33 kV Subsea)",
      lon: -5.706,
      lat: 56.471,
      gspId: "TAYN_P",
      dnoId: 17,
      cable: [[-5.475, 56.415], [-5.590, 56.445], [-5.706, 56.471]],
      fromName: "Oban / Taynuilt GSP",
    },
    {
      id: "island-islay",
      name: "Port Ellen / Bowmore (Islay 33 kV Subsea)",
      lon: -6.190,
      lat: 55.760,
      gspId: "CRSS1",
      dnoId: 17,
      cable: [[-5.465, 55.815], [-5.840, 55.790], [-6.190, 55.760]],
      fromName: "Kintyre (Crossaig BSP)",
    },
    {
      id: "island-arran",
      name: "Brodick (Arran 33 kV Subsea)",
      lon: -5.148,
      lat: 55.578,
      gspId: "CRSS1",
      dnoId: 17,
      cable: [[-5.465, 55.595], [-5.300, 55.588], [-5.148, 55.578]],
      fromName: "Kintyre (Carradale)",
    },
    {
      id: "island-yell-shetland",
      name: "Yell / Unst (Shetland 33 kV Subsea)",
      lon: -1.075,
      lat: 60.595,
      gspId: "KERG_HVDC",
      dnoId: 17,
      cable: [[-1.295, 60.270], [-1.185, 60.455], [-1.075, 60.595]],
      fromName: "Kergord HVDC (Shetland)",
    },
  ];

  for (const ih of ISLAND_SUBSEA_HUBS) {
    registerHub({
      id: ih.id,
      kind: "gsp",
      name: ih.name,
      lon: ih.lon,
      lat: ih.lat,
      gspId: ih.gspId,
      dnoId: ih.dnoId,
      isIslandHub: true,
      cable: ih.cable,
      fromName: ih.fromName,
    });
  }

  for (const ih of ISLAND_SUBSEA_HUBS) {
    feederFeatures.push({
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: ih.cable,
      },
      properties: {
        kind: "primary_pulse",
        primary_name: ih.name,
        kv: 33,
        upstream_name: ih.fromName,
        upstream_kind: "subsea_33kv",
      },
    });
  }

  primaryUpstreamById = new Map();
  primariesByUpstreamHub = new Map();
  const addHubChild = (kind, hubId, primaryId) => {
    if (!kind || hubId == null || hubId === "") return;
    const key = `${kind}:${hubId}`;
    if (!primariesByUpstreamHub.has(key)) primariesByUpstreamHub.set(key, []);
    primariesByUpstreamHub.get(key).push(primaryId);
  };

  // Connect every 66/33 kV primary directly to its nearest real upstream hub
  // (132 kV passing line tap <= 1.5 km, or nearest 132 kV BSP / GSP / ETYS-132kV / island subsea hub <= 45 km).
  // Never daisy-chain primary-to-primary across rural gaps or ignore adjacent cross-border BSPs.
  for (const p of primaries) {
    const bestHub = nearestRealHub(p, 45.0);
    const tap = nearest132Tap(p.lon, p.lat, 1.5);
    const useTap = Boolean(
      tap &&
      tap.distKm > 0.04 &&
      (!bestHub || tap.distKm < bestHub.distKm) &&
      !crossesMajorEstuary(tap.lon, tap.lat, p.lon, p.lat)
    );

    if (bestHub) {
      primaryUpstreamById.set(p.id, {
        ...bestHub,
        tap: useTap ? { lon: tap.lon, lat: tap.lat, name: tap.name || "132 kV Circuit", distKm: tap.distKm } : null,
      });
      addHubChild(bestHub.kind, bestHub.id, p.id);
      if (bestHub.isIslandHub && bestHub.gspId) {
        addHubChild("gsp", bestHub.gspId, p.id);
        addHubChild("etys", bestHub.gspId, p.id);
      }
    }

    if (useTap) {
      pushPrimaryConeAndPulse(tap.lon, tap.lat, p, tap.name || "132 kV Circuit", "132kv_tap", tap.distKm);
    } else if (bestHub && bestHub.distKm > 0.04) {
      pushPrimaryConeAndPulse(bestHub.lon, bestHub.lat, p, bestHub.name, bestHub.kind, bestHub.distKm);
    }
  }

  const feederSrc = map.getSource(PRIMARY_FEEDERS_SOURCE);
  if (feederSrc) {
    feederSrc.setData({ type: "FeatureCollection", features: feederFeatures });
  }
}

export function setStaticPrimarySubs(map, primaryPayload) {
  if (!layersInitialized || !primaryPayload || !Array.isArray(primaryPayload.items)) return;
  rawPrimaryPayload = primaryPayload;
  // Build fast hub list (GSPs + ETYS sites) so duplicate OSM BSP squares within 0.75 km
  // of a GSP/ETYS yard are tagged and cleanly suppressed when transmission hubs are shown.
  const hubs = [];
  for (const g of rawGspList) {
    if (typeof g.lat === "number" && typeof g.lon === "number") hubs.push([g.lat, g.lon]);
  }
  for (const e of rawEtysSiteList) {
    if (typeof e.lat === "number" && typeof e.lon === "number") hubs.push([e.lat, e.lon]);
  }

  const features = primaryPayload.items.map((row) => {
    const isBsp = row[2] === "bsp";
    const lat = Number(row[8]);
    const lon = Number(row[9]);
    let dupHub = 0;
    if (isBsp && hubs.length) {
      for (const [hLat, hLon] of hubs) {
        if (Math.abs(lat - hLat) < 0.01 && Math.abs(lon - hLon) < 0.016) {
          if (approxDistKm(lat, lon, hLat, hLon) <= 0.75) {
            dupHub = 1;
            break;
          }
        }
      }
    }
    return {
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [lon, lat],
      },
      properties: {
        id: row[0],
        name: row[1],
        tier: row[2],
        kv: row[3],
        v_label: row[4],
        op: row[5],
        gsp_id: row[6],
        dno_id: row[7],
        traced: row[10] ? 1 : 0,
        parent_bsp_id: row[11] ?? null,
        dup_hub: dupHub,
      },
    };
  });

  const src = map.getSource(PRIMARY_SUBS_SOURCE);
  if (src) {
    src.setData({ type: "FeatureCollection", features });
  }

  rebuildPrimaryFeeders(map);
}

export function setSelectedPrimarySubOnMap(map, sub, parentGsp) {
  if (!layersInitialized) return;
  map.setFilter(LAYER_PRIMARY_SELECTED, ["==", ["get", "id"], sub ? Number(sub.id) : -1]);
  const linkSrc = map.getSource(PRIMARY_LINK_SOURCE);
  if (!linkSrc) return;
  if (sub && parentGsp && typeof parentGsp.lon === "number" && typeof parentGsp.lat === "number") {
    linkSrc.setData({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: {
            type: "LineString",
            coordinates: [
              [parentGsp.lon, parentGsp.lat],
              [sub.lon, sub.lat],
            ],
          },
          properties: {},
        },
      ],
    });
  } else {
    linkSrc.setData({ type: "FeatureCollection", features: [] });
  }
}

export function setSelectedGspOnMap(map, gspId) {
  if (!layersInitialized) return;
  map.setFilter(LAYER_GSPS_SELECTED, ["==", ["get", "id"], gspId || ""]);
  if (map.getLayer(LAYER_GSP_REGIONS_SELECTED)) {
    map.setFilter(LAYER_GSP_REGIONS_SELECTED, ["==", ["get", "id"], gspId || ""]);
  }
}

export function setStaticGspRegions(map, geojson) {
  if (!geojson || !Array.isArray(geojson.features)) return;
  rawGspRegionFeatures = geojson.features;
  gspRegionsSourceDirty = true;
  if (currentDsoMode === "demand" && lastGspDemandMapForRegions) {
    flushGspRegionsSource(map);
  }
}

function flushGspRegionsSource(map) {
  if (!layersInitialized || !rawGspRegionFeatures.length) return;
  const demMap = lastGspDemandMapForRegions || {};
  const enriched = rawGspRegionFeatures.map((feat) => {
    const props = feat.properties || {};
    const ids = Array.isArray(props.gsp_ids) && props.gsp_ids.length ? props.gsp_ids : [props.id];
    let totalMw = 0;
    let hasAny = false;
    for (const gid of ids) {
      const entry = demMap[gid];
      const v =
        typeof entry === "number"
          ? entry
          : entry && typeof entry === "object"
            ? Number(entry.demand_mw ?? entry.mw ?? NaN)
            : NaN;
      if (Number.isFinite(v)) {
        totalMw += Math.max(0, v);
        hasAny = true;
      }
    }
    const areaKm2 = Number(props.area_km2 || 0);
    const demandMw = hasAny ? Math.round(totalMw * 10) / 10 : null;
    const density =
      demandMw != null && areaKm2 > 0
        ? Math.round((demandMw / areaKm2) * 10000) / 10000
        : null;
    return {
      ...feat,
      properties: {
        ...props,
        demand_mw: demandMw,
        density_mw_km2: density,
      },
    };
  });
  const src = map.getSource(GSP_REGIONS_SOURCE);
  if (src) {
    src.setData({ type: "FeatureCollection", features: enriched });
    gspRegionsSourceDirty = false;
  }
}

export function updateGspRegionsLayer(map, gspDemandMap) {
  lastGspDemandMapForRegions = gspDemandMap || {};
  gspRegionsSourceDirty = true;
  if (currentDsoMode === "demand") {
    flushGspRegionsSource(map);
  }
}

export function setStaticIslandGrids(map, geojson) {
  if (!layersInitialized || !geojson || !Array.isArray(geojson.features)) return;
  const src = map.getSource(ISLAND_GRIDS_SOURCE);
  if (src) {
    src.setData(geojson);
  }
}

export function setSelectedIslandFeatureOnMap(map, featureId) {
  if (!layersInitialized || !map.getLayer(LAYER_ISLAND_SELECTED)) return;
  map.setFilter(LAYER_ISLAND_SELECTED, ["==", ["get", "id"], featureId || ""]);
}

export function setStaticBoundaries(map, geojson) {
  if (!geojson || !Array.isArray(geojson.features)) return;
  rawBoundaryFeatures = geojson.features.filter(
    (f) => f?.properties?.kind === "constraint_boundary"
  );
  rawDnoFeatures = geojson.features.filter(
    (f) => f?.properties?.kind === "dno_region"
  );

  boundaryLabelPoints = new Map();
  boundaryPropsById = new Map();
  for (const feat of rawBoundaryFeatures) {
    const id = feat.properties?.id;
    const pt = feat.properties?.label_point;
    if (id) {
      boundaryPropsById.set(id, feat.properties);
    }
    if (id && Array.isArray(pt) && pt.length === 2) {
      boundaryLabelPoints.set(id, pt);
    }
  }
}

export function getDnoRegionMetadata(regionId) {
  const feat = rawDnoFeatures.find(
    (f) => Number(f.properties?.region_id) === Number(regionId)
  );
  return feat ? feat.properties : null;
}

export function updateDnoCarbonLayer(map, dnoCarbonMap) {
  if (!layersInitialized || !rawDnoFeatures.length) return;
  const live = dnoCarbonMap || {};

  const enriched = rawDnoFeatures.map((feat) => {
    const props = feat.properties || {};
    const entry = live[String(props.region_id)] || null;
    const topFuels = Array.isArray(entry?.top_fuels)
      ? entry.top_fuels
          .filter((f) => f.perc > 0.5)
          .slice(0, 3)
          .map((f) => `${f.fuel} ${Math.round(f.perc)}%`)
          .join(" · ")
      : "";

    return {
      ...feat,
      properties: {
        ...props,
        forecast: entry?.forecast ?? null,
        index: entry?.index ?? "",
        top_fuels_text: topFuels,
        bm_demand_mw: entry?.bm_demand_mw ?? null,
        est_total_demand_mw: entry?.est_total_demand_mw ?? null,
        embedded_export_mw: entry?.embedded_export_mw ?? null,
        tx_generation_mw: entry?.tx_generation_mw ?? null,
        net_balance_mw: entry?.net_balance_mw ?? null,
      },
    };
  });

  const src = map.getSource(DNO_CARBON_SOURCE);
  if (src) {
    src.setData({ type: "FeatureCollection", features: enriched });
  }
}

export function updateBoundaryFlows(map, liveBoundaries) {
  if (!layersInitialized || !rawBoundaryFeatures.length) return;

  for (const marker of boundaryMarkers) {
    marker.remove();
  }
  boundaryMarkers = [];

  const liveMap = liveBoundaries || {};
  const enriched = rawBoundaryFeatures.map((feat) => {
    const props = feat.properties || {};
    const live = liveMap[props.id] || null;
    const flowMw = live?.flow_mw ?? null;
    const limitMw = live?.limit_mw ?? null;
    const utilPct = live?.utilization_pct ?? null;
    const isOver = Boolean(live?.is_over_limit);
    const overMw = Number(live?.over_limit_mw || 0);
    const isPrimary = props.tier === "primary" || props.id === "B6";

    let severity = "unknown";
    if (isOver || (utilPct != null && utilPct >= 90)) {
      severity = "high";
    } else if (utilPct != null && utilPct >= 75) {
      severity = "medium";
    } else if (utilPct != null) {
      severity = "normal";
    }

    const enrichedProps = {
      ...props,
      kind: "constraint_boundary",
      flow_mw: flowMw,
      limit_mw: limitMw,
      utilization_pct: utilPct,
      is_over_limit: isOver,
      over_limit_mw: overMw,
      severity,
      timestamp_local: live?.timestamp_local ?? null,
    };
    if (props.id) {
      boundaryPropsById.set(props.id, enrichedProps);
    }

    if (Array.isArray(props.label_point) && props.label_point.length === 2 && live) {
      const el = document.createElement("button");
      el.type = "button";
      el.dataset.boundaryId = props.id || "";
      const tierClass = isPrimary ? "primary" : "secondary";
      el.className = `boundary-pill ${severity} ${tierClass}${selectedBoundaryIdOnMap === props.id ? " active" : ""}`;
      const flowText = flowMw != null ? `${Math.round(flowMw).toLocaleString("en-GB")}` : "—";
      const limitText = limitMw != null ? `${Math.round(limitMw).toLocaleString("en-GB")}` : "—";

      const compactPct = isOver
        ? "Over limit"
        : utilPct != null
          ? `${Math.round(utilPct)}%`
          : "";
      el.innerHTML = `<span class="boundary-pill-id">${escapeHtml(props.short_label || props.id)}</span>${compactPct ? `<span class="boundary-pill-pct">${compactPct}</span>` : ""}`;

      const ariaNote = isOver
        ? `Pre-BM forecast ${flowText} MW exceeds ${limitText} MW limit by +${Math.round(overMw).toLocaleString("en-GB")} MW`
        : `${flowText} / ${limitText} MW (${utilPct != null ? Math.round(utilPct) + "%" : "—"})`;
      el.setAttribute("aria-label", `${props.name || props.id}: ${ariaNote}. Click to inspect.`);
      if (!currentGbActive || !currentBoundariesVisible) {
        el.style.display = "none";
      }

      const hoverFeat = { properties: enrichedProps };
      el.addEventListener("mouseenter", () => {
        if (!currentGbActive || !currentBoundariesVisible) return;
        showLineHoverPopup(map, props.label_point, hoverFeat);
      });
      el.addEventListener("mouseleave", () => {
        if (hoverPopup) hoverPopup.remove();
      });
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        if (hoverPopup) hoverPopup.remove();
        onSelectBoundaryCallback?.(props.id);
      });

      const marker = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat(props.label_point)
        .addTo(map);
      boundaryMarkers.push(marker);
    }

    return {
      ...feat,
      properties: enrichedProps,
    };
  });

  const src = map.getSource(BOUNDARIES_SOURCE);
  if (src) {
    src.setData({ type: "FeatureCollection", features: enriched });
  }
  updateBoundaryMarkerZoomFade(map);
}

export function updateInterconnectorFlows(map, liveInterconnectors, liveContext = {}) {
  if (!layersInitialized || !rawInterconnectorFeatures.length) return;

  const flowByCode = new Map();
  for (const row of Array.isArray(liveInterconnectors) ? liveInterconnectors : []) {
    if (row.fuel_type) {
      flowByCode.set(row.fuel_type, Number(row.mw) || 0);
    }
  }

  for (const marker of interconnectorMarkers) {
    marker.remove();
  }
  interconnectorMarkers = [];

  const liveFeatures = rawInterconnectorFeatures.map((feat) => {
    const props = feat.properties || {};
    const code = props.interconnector_code;
    const mw = flowByCode.get(code) ?? 0;
    const flowDir = mw > 0.5 ? "import" : mw < -0.5 ? "export" : "idle";

    const orientedGeom =
      flowDir === "export"
        ? reverseGeometryCoords(feat.geometry)
        : feat.geometry;

    if (Array.isArray(props.midpoint) && props.midpoint.length === 2) {
      const el = document.createElement("div");
      el.className = `ic-flow-pill ${flowDir}`;
      const arrow = flowDir === "import" ? "▶" : flowDir === "export" ? "◀" : "•";
      el.innerHTML = `<span class="ic-pill-name">${escapeHtml(props.short_name || code)}</span><span class="ic-pill-mw">${arrow} ${escapeHtml(formatSignedMW(mw, mw !== 0))}</span>`;
      el.title = `${props.name}: ${formatSignedMW(mw, true)} (${flowDir === "import" ? "importing to GB" : flowDir === "export" ? "exporting from GB" : "idle"})`;
      if (!currentGbActive || !currentHvdcVisible) {
        el.style.display = "none";
      }

      const marker = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat(props.midpoint)
        .addTo(map);
      interconnectorMarkers.push(marker);
    }

    return {
      type: "Feature",
      geometry: orientedGeom,
      properties: {
        ...props,
        mw,
        abs_mw: Math.abs(mw),
        flow_dir: flowDir,
      },
    };
  });

  // Annual-report-anchored, live-demand-scaled estimates for unmetered British Isles
  // 90 kV AC subsea interconnectors (Isle of Man, Jersey Normandie 1–3, Guernsey GJ1).
  if (rawSubseaAcFeatures.length) {
    const supplyMw = Number(liveContext?.supplyMw || 31000);
    const demandFactor = Math.max(0.55, Math.min(1.55, supplyMw / 31000));
    const priceGbp =
      liveContext?.imbalancePriceGbp != null ? Number(liveContext.imbalancePriceGbp) : null;

    // Guernsey Electricity 2024/25: ~365 GWh/yr, ~91-92% imported via GJ1 (60 MW cap)
    const guernseyMw = Math.min(58, Math.max(18, Math.round(38 * demandFactor)));
    // Jersey Electricity 2024/25: ~625 GWh/yr, ~94% imported from EDF France (+ GJ1 transit)
    const jerseyOwnMw = Math.max(32, Math.round(67 * demandFactor));
    const normandieMw = Math.min(280, jerseyOwnMw + guernseyMw);

    // Manx Utilities 2024/25: ~360 GWh/yr (~9% annual net import); Pulrose 87 MW CCGT
    // exports surplus when GB prices are elevated (> £95/MWh) and imports when GB is cheap.
    let iomMwToGb = -Math.max(4, Math.round(6 * demandFactor)); // negative = GB -> IoM
    let iomReason = "Est. from Manx Utilities 2024/25 stats (~9% annual UK import)";
    if (priceGbp != null && priceGbp >= 95) {
      iomMwToGb = Math.min(36, Math.round(14 + (priceGbp - 95) * 0.1));
      iomReason = `Est. Pulrose export at high GB price (£${Math.round(priceGbp)}/MWh) · Manx Utilities annual model`;
    } else if (priceGbp != null && priceGbp <= 45) {
      iomMwToGb = -Math.min(35, Math.round(18 * demandFactor));
      iomReason = `Est. UK import at low GB price (£${Math.round(priceGbp)}/MWh) · Manx Utilities annual model`;
    }

    for (const feat of rawSubseaAcFeatures) {
      const props = feat.properties || {};
      const name = String(props.name || "");
      const coords = feat.geometry?.coordinates || [];
      if (coords.length < 2) continue;

      let absMw = 0;
      let flowDir = "import";
      let reverseGeom = false;
      let shortLabel = "";
      let dirLabel = "";
      let basisNote = "";

      if (name.includes("Isle of Man")) {
        // Raw coords go Bispham (GB) -> Douglas (IoM).
        absMw = Math.abs(iomMwToGb);
        if (iomMwToGb > 0) {
          // IoM -> GB (reverse raw coords)
          reverseGeom = true;
          flowDir = "import";
          dirLabel = "Est. Export IoM → GB (90 kV AC)";
          shortLabel = `IoM ~${absMw} MW*`;
        } else {
          // GB -> IoM (forward raw coords)
          reverseGeom = false;
          flowDir = "export";
          dirLabel = "Est. Import GB → IoM (90 kV AC)";
          shortLabel = `IoM ~${absMw} MW*`;
        }
        basisNote = iomReason;
      } else if (name.includes("Normandie")) {
        // Raw coords go Normandy (FR) -> Jersey (always importing from EDF France)
        absMw = normandieMw;
        reverseGeom = false;
        flowDir = "import";
        dirLabel = "Est. Import FR → Jersey (90 kV AC)";
        shortLabel = `Jersey ~${absMw} MW*`;
        basisNote = `Est. ~${jerseyOwnMw} MW Jersey (~94% EDF) + ~${guernseyMw} MW GJ1 transit (JEC 2024/25 stats)`;
      } else if (name.includes("GJ1")) {
        // Raw coords go Jersey -> Guernsey (always importing from France via Jersey)
        absMw = guernseyMw;
        reverseGeom = false;
        flowDir = "import";
        dirLabel = "Est. Import JE → Guernsey (90 kV AC)";
        shortLabel = `Guernsey ~${absMw} MW*`;
        basisNote = "Est. from Guernsey Electricity 2024/25 stats (~91–92% cable import, 60 MW cap)";
      } else {
        continue;
      }

      const orientedGeom = reverseGeom ? reverseGeometryCoords(feat.geometry) : feat.geometry;
      const midPt = coords[Math.floor(coords.length / 2)];
      if (Array.isArray(midPt) && midPt.length === 2) {
        const el = document.createElement("div");
        el.className = `ic-flow-pill ${flowDir} est`;
        el.innerHTML = `<span class="ic-pill-name">${escapeHtml(shortLabel.split(" ")[0])}</span><span class="ic-pill-mw">~${absMw} MW*</span>`;
        el.title = `${name} (${dirLabel}): ~${absMw} MW estimated · ${basisNote}`;
        if (!currentGbActive || !currentHvdcVisible) {
          el.style.display = "none";
        }
        const marker = new maplibregl.Marker({ element: el, anchor: "center" })
          .setLngLat(midPt)
          .addTo(map);
        interconnectorMarkers.push(marker);
      }

      liveFeatures.push({
        type: "Feature",
        geometry: orientedGeom,
        properties: {
          ...props,
          mw: flowDir === "export" ? -absMw : absMw,
          abs_mw: absMw,
          flow_dir: flowDir,
          dir_label: dirLabel,
          basis_note: basisNote,
          estimated: 1,
        },
      });
    }
  }

  const icSrc = map.getSource(IC_LIVE_SOURCE);
  if (icSrc) {
    icSrc.setData({ type: "FeatureCollection", features: liveFeatures });
  }
  updateBoundaryMarkerZoomFade(map);
}

export function setGridLayerVisibility(
  map,
  {
    kv400 = true,
    kv275 = true,
    kv132 = true,
    gsps = true,
    etysSubs = true,
    primarySubs = true,
    hvdc = true,
    construction = true,
    boundaries = true,
    dsoMode = "off",
    animateFlows = true,
    gbActive = true,
  }
) {
  if (!layersInitialized) return;
  currentGbActive = gbActive;
  currentHvdcVisible = hvdc;
  currentBoundariesVisible = boundaries;
  currentDsoMode = dsoMode;
  currentAnimateFlows = animateFlows;
  currentGspsVisible = gsps;

  if (!gbActive && hoverPopup) {
    hoverPopup.remove();
  }

  const setVis = (layerId, visible) => {
    if (map.getLayer(layerId)) {
      map.setLayoutProperty(layerId, "visibility", gbActive && visible ? "visible" : "none");
    }
  };

  const dsoVisible = dsoMode !== "off";
  const gspDemandVisible = dsoMode === "demand" && rawGspRegionFeatures.length > 0;
  if (gbActive && gspDemandVisible && gspRegionsSourceDirty) {
    flushGspRegionsSource(map);
  }
  setVis(LAYER_DNO_FILL, dsoVisible && !gspDemandVisible);
  setVis(LAYER_DNO_OUTLINE, dsoVisible);
  setVis(LAYER_DNO_SELECTED, dsoVisible && !gspDemandVisible);
  setVis(LAYER_GSP_REGIONS_FILL, gspDemandVisible);
  setVis(LAYER_GSP_REGIONS_OUTLINE, gspDemandVisible);
  setVis(LAYER_GSP_REGIONS_SELECTED, gspDemandVisible);
  if (gbActive && dsoVisible && !gspDemandVisible && map.getLayer(LAYER_DNO_FILL)) {
    map.setPaintProperty(LAYER_DNO_FILL, "fill-color", getDsoFillColorExpression(dsoMode));
  }

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const effectiveAnim = animateFlows && !reducedMotion;

  setVis(LAYER_132KV_SCOTLAND, kv132);
  setVis(LAYER_132KV_SCOTLAND_ANIM, kv132 && effectiveAnim);
  setVis(LAYER_132KV_DSO, kv132);
  setVis(LAYER_132KV_DSO_ANIM, kv132 && effectiveAnim);
  setVis(LAYER_132KV_BRIDGES, kv132);
  setVis(LAYER_132KV_BRIDGES_CORE, kv132);
  setVis(LAYER_132KV_BRIDGES_ANIM, kv132 && effectiveAnim);
  const ugKvClauses = [];
  if (kv400) ugKvClauses.push([">=", ["get", "kv"], 380]);
  if (kv275) ugKvClauses.push(["all", [">=", ["get", "kv"], 250], ["<", ["get", "kv"], 380]]);
  if (kv132) ugKvClauses.push(["<", ["get", "kv"], 250]);
  const ugTxVisible = ugKvClauses.length > 0;
  setVis(LAYER_UG_TX, ugTxVisible);
  setVis(LAYER_UG_TX_CORE, ugTxVisible);
  setVis(LAYER_UG_TX_ANIM, ugTxVisible && effectiveAnim);
  if (gbActive && ugTxVisible) {
    const ugFilter = [
      "all",
      ["==", ["get", "kind"], "underground_tx"],
      ugKvClauses.length === 1 ? ugKvClauses[0] : ["any", ...ugKvClauses],
    ];
    for (const lid of [LAYER_UG_TX, LAYER_UG_TX_CORE, LAYER_UG_TX_ANIM]) {
      if (map.getLayer(lid)) map.setFilter(lid, ugFilter);
    }
  }
  setVis(LAYER_UG_CONES, kv132);
  setVis(LAYER_UG_PULSES, kv132 && effectiveAnim);
  setVis(LAYER_GSPS, gsps);
  setVis(LAYER_GSPS_SELECTED, gsps);
  setVis(LAYER_ETYS_400, etysSubs);
  setVis(LAYER_ETYS_275, etysSubs);
  setVis(LAYER_ETYS_132, etysSubs);
  setVis(LAYER_ETYS_SELECTED, etysSubs || gsps);
  if (gbActive && etysSubs) {
    // When GSP diamonds are visible, hide ETYS markers at GSP sites so icons never stack
    // (clicking the GSP diamond opens the unified GSP + ETYS drawer). When GSPs are OFF,
    // display all ETYS substations.
    const gspClause = gsps ? ["==", ["get", "is_gsp"], 0] : ["==", 1, 1];
    if (map.getLayer(LAYER_ETYS_400)) {
      map.setFilter(LAYER_ETYS_400, ["all", [">=", ["get", "max_kv"], 400], gspClause]);
    }
    if (map.getLayer(LAYER_ETYS_275)) {
      map.setFilter(LAYER_ETYS_275, ["all", [">=", ["get", "max_kv"], 275], ["<", ["get", "max_kv"], 400], gspClause]);
    }
    if (map.getLayer(LAYER_ETYS_132)) {
      map.setFilter(LAYER_ETYS_132, ["all", ["<", ["get", "max_kv"], 275], gspClause]);
    }
  }
  setVis(LAYER_BSP_SUBS, primarySubs);
  if (gbActive && primarySubs && map.getLayer(LAYER_BSP_SUBS)) {
    // Suppress duplicate OSM 132 kV BSP squares within 0.75 km of an already-shown GSP/ETYS hub
    const bspFilter =
      gsps || etysSubs
        ? ["all", ["==", ["get", "tier"], "bsp"], ["==", ["get", "dup_hub"], 0]]
        : ["==", ["get", "tier"], "bsp"];
    map.setFilter(LAYER_BSP_SUBS, bspFilter);
  }
  setVis(LAYER_PRIMARY_SUBS, primarySubs);
  setVis(LAYER_PRIMARY_CONES, primarySubs);
  setVis(LAYER_PRIMARY_PULSES, primarySubs && effectiveAnim);
  setVis(LAYER_PRIMARY_SELECTED, primarySubs);
  setVis(LAYER_PRIMARY_LINK, primarySubs);
  setVis(LAYER_ISOLATE_GLOW, currentIsolationActive);
  setVis(LAYER_ISOLATE_LINE, currentIsolationActive);
  setVis(LAYER_ISOLATE_SPECULATIVE, currentIsolationActive);
  setVis(LAYER_ISOLATE_ANIM, currentIsolationActive && effectiveAnim);
  setVis(LAYER_ISOLATE_ARROWS, currentIsolationActive);
  setVis(LAYER_ISOLATE_LABELS, currentIsolationActive);

  setVis(LAYER_400KV_GLOW, kv400);
  setVis(LAYER_400KV, kv400);
  setVis(LAYER_275KV, kv275);
  setVis(LAYER_CONSTRUCTION, construction);
  setVis(LAYER_HVDC_DOMESTIC, hvdc);

  setVis(LAYER_CURTAIL_HALO, true);
  setVis(LAYER_STATION_SPURS, true);
  setVis(LAYER_STATION_SPURS_OFFLINE, true);
  setVis(LAYER_STATION_SPURS_ANIM, effectiveAnim);
  setVis(LAYER_OUTAGE_RING, true);
  setVis(LAYER_STORAGE_DISCHARGE, true);
  setVis(LAYER_CHARGING, true);
  setVis(LAYER_SELECTED, true);
  setVis(LAYER_CIRCLES, true);

  const activeBuckets = [];
  if (kv400) activeBuckets.push("400kv");
  if (kv275) activeBuckets.push("275kv");
  if (hvdc) activeBuckets.push("hvdc");
  const hasCorridorBuckets = activeBuckets.length > 0;
  // Keep directional chevrons visible even when marching dashes are paused.
  setVis(LAYER_CORRIDOR_FLOW_ANIM, effectiveAnim && hasCorridorBuckets);
  setVis(LAYER_CORRIDOR_FLOW_ARROWS, hasCorridorBuckets);
  if (gbActive && hasCorridorBuckets) {
    const bucketFilter = ["in", ["get", "kv_bucket"], ["literal", activeBuckets]];
    map.setFilter(LAYER_CORRIDOR_FLOW_ANIM, bucketFilter);
    map.setFilter(
      LAYER_CORRIDOR_FLOW_ARROWS,
      ["all", ["==", ["get", "show_arrow"], 1], bucketFilter]
    );
  }

  setVis(LAYER_IC_GLOW, hvdc);
  setVis(LAYER_IC_LINES, hvdc);
  setVis(LAYER_IC_ANIM, hvdc && effectiveAnim);
  setVis(LAYER_IC_ARROWS, hvdc);
  setVis(LAYER_BOUNDARIES_PRIMARY_GLOW, boundaries);
  setVis(LAYER_BOUNDARIES_PRIMARY, boundaries);
  setVis(LAYER_BOUNDARIES_SECONDARY, boundaries);

  setVis(LAYER_ISLAND_SUBSEA_GLOW, hvdc);
  setVis(LAYER_ISLAND_SUBSEA, hvdc);
  setVis(LAYER_ISLAND_SUBSEA_ANIM, hvdc && effectiveAnim);
  setVis(LAYER_ISLAND_SUBSEA_LV, hvdc || primarySubs);
  setVis(LAYER_ISLAND_BACKBONE, primarySubs || kv132);
  setVis(LAYER_ISLAND_SUBS, primarySubs);
  setVis(LAYER_ISLAND_STATIONS, true);
  setVis(LAYER_ISLAND_MICROGRIDS, true);
  setVis(LAYER_ISLAND_SELECTED, true);

  for (const marker of interconnectorMarkers) {
    marker.getElement().style.display = gbActive && hvdc ? "" : "none";
  }
  for (const marker of boundaryMarkers) {
    marker.getElement().style.display = gbActive && boundaries ? "" : "none";
  }
  updateBoundaryMarkerZoomFade(map);

  if (gbActive && effectiveAnim) {
    startFlowAnimationLoop(map);
  } else {
    stopFlowAnimationLoop();
  }
}

export function setSelectedDsoRegionOnMap(map, regionId) {
  if (!layersInitialized) return;
  map.setFilter(
    LAYER_DNO_SELECTED,
    ["==", ["get", "region_id"], regionId != null ? Number(regionId) : -1]
  );
}

export function updateStationData(map, stations) {
  if (!layersInitialized) return;
  const source = map.getSource(STATIONS_SOURCE);
  if (source) {
    source.setData(stationsToGeoJSON(stations));
  }

  // Sync live power station grid-connection spurs (oriented along power flow direction)
  const spurSrc = map.getSource(STATION_SPURS_SOURCE);
  if (spurSrc && rawStationSpurFeatures.length) {
    const stById = new Map((Array.isArray(stations) ? stations : []).map((s) => [s.id, s]));
    const features = [];
    for (const feat of rawStationSpurFeatures) {
      const props = feat.properties || {};
      const st = stById.get(props.station_id);
      if (!st) continue;
      const mw = Number(st.mw || 0);
      const status = st.status || (mw > 0.5 ? "generating" : mw < -0.5 ? "charging" : "offline");
      const rawCoords = feat.geometry?.coordinates || [];
      if (rawCoords.length < 2) continue;
      // Generating: Station -> Substation; Charging/Pumping: Substation -> Station
      const coords = status === "charging" ? [...rawCoords].reverse() : rawCoords;
      features.push({
        type: "Feature",
        geometry: { type: "LineString", coordinates: coords },
        properties: {
          ...props,
          mw,
          abs_mw: Math.abs(mw),
          status,
          fuel: st.fuel || props.fuel || "OTHER",
          is_active: Math.abs(mw) > 0.5 ? 1 : 0,
          has_curtailment: Number(st.curtailed_mw || 0) > 0.5 ? 1 : 0,
          has_outage: Number(st.outage_mw || 0) > 0.5 ? 1 : 0,
        },
      });
    }
    spurSrc.setData({ type: "FeatureCollection", features });
  }
}

export function setStationFilters(
  map,
  { activeFuel = null, showOffline = true, specialFilter = null }
) {
  if (!layersInitialized) return;
  const clauses = [];

  if (activeFuel) {
    clauses.push(["==", ["get", "fuel"], activeFuel]);
  }
  if (specialFilter === "curtailed") {
    clauses.push(["==", ["get", "has_curtailment"], 1]);
  } else if (specialFilter === "outages") {
    clauses.push(["==", ["get", "has_outage"], 1]);
  } else if (!showOffline) {
    clauses.push(["==", ["get", "is_active"], 1]);
  }

  const combinedFilter =
    clauses.length === 0
      ? null
      : clauses.length === 1
        ? clauses[0]
        : ["all", ...clauses];

  map.setFilter(LAYER_CIRCLES, combinedFilter);
  map.setFilter(
    LAYER_STORAGE_DISCHARGE,
    ["all", ["==", ["get", "is_storage"], 1], ["==", ["get", "status"], "generating"], ...clauses]
  );
  map.setFilter(LAYER_CHARGING, ["all", ["==", ["get", "status"], "charging"], ...clauses]);
  map.setFilter(LAYER_CURTAIL_HALO, ["all", ["==", ["get", "has_curtailment"], 1], ...clauses]);
  map.setFilter(LAYER_OUTAGE_RING, ["all", ["==", ["get", "has_outage"], 1], ...clauses]);
  if (map.getLayer(LAYER_STATION_SPURS)) {
    map.setFilter(LAYER_STATION_SPURS, ["all", ["!=", ["get", "status"], "offline"], ...clauses]);
  }
  if (map.getLayer(LAYER_STATION_SPURS_ANIM)) {
    map.setFilter(LAYER_STATION_SPURS_ANIM, ["all", ["!=", ["get", "status"], "offline"], ...clauses]);
  }
  if (map.getLayer(LAYER_STATION_SPURS_OFFLINE)) {
    map.setFilter(
      LAYER_STATION_SPURS_OFFLINE,
      showOffline
        ? ["all", ["==", ["get", "status"], "offline"], ...clauses]
        : ["==", ["get", "station_id"], ""]
    );
  }
}

export function setSelectedStationOnMap(map, stationId) {
  if (!layersInitialized) return;
  map.setFilter(LAYER_SELECTED, ["==", ["get", "id"], stationId || ""]);
}

const USER_LOC_SOURCE = "user-location-live";
const LAYER_USER_LOC_FEEDER_GLOW = "user-loc-feeder-glow";
const LAYER_USER_LOC_FEEDER = "user-loc-feeder-line";
const LAYER_USER_LOC_HALO = "user-loc-halo";
const LAYER_USER_LOC_DOT = "user-loc-dot";

/**
 * Displays or clears the user's live GPS location marker and dashed local supply line
 * connecting their position to their nearest 33/66 kV Primary Substation (or GSP).
 */
export function updateUserLocationOnMap(map, loc) {
  if (!map || !layersInitialized) return;

  if (!map.getSource(USER_LOC_SOURCE)) {
    map.addSource(USER_LOC_SOURCE, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addLayer({
      id: LAYER_USER_LOC_FEEDER_GLOW,
      type: "line",
      source: USER_LOC_SOURCE,
      filter: ["==", ["get", "kind"], "feeder"],
      paint: {
        "line-color": "#38bdf8",
        "line-width": 7,
        "line-opacity": 0.24,
        "line-blur": 3,
      },
    });
    map.addLayer({
      id: LAYER_USER_LOC_FEEDER,
      type: "line",
      source: USER_LOC_SOURCE,
      filter: ["==", ["get", "kind"], "feeder"],
      paint: {
        "line-color": "#38bdf8",
        "line-width": 2.4,
        "line-dasharray": [2.2, 2.2],
        "line-opacity": 0.92,
      },
    });
    map.addLayer({
      id: LAYER_USER_LOC_HALO,
      type: "circle",
      source: USER_LOC_SOURCE,
      filter: ["==", ["get", "kind"], "pin"],
      paint: {
        "circle-radius": 18,
        "circle-color": "#38bdf8",
        "circle-opacity": 0.22,
        "circle-stroke-width": 1.6,
        "circle-stroke-color": "#38bdf8",
        "circle-stroke-opacity": 0.65,
      },
    });
    map.addLayer({
      id: LAYER_USER_LOC_DOT,
      type: "circle",
      source: USER_LOC_SOURCE,
      filter: ["==", ["get", "kind"], "pin"],
      paint: {
        "circle-radius": 7,
        "circle-color": "#38bdf8",
        "circle-stroke-width": 2.6,
        "circle-stroke-color": "#ffffff",
      },
    });
  }

  const src = map.getSource(USER_LOC_SOURCE);
  if (!src) return;

  if (!loc || typeof loc.lat !== "number" || typeof loc.lon !== "number") {
    src.setData({ type: "FeatureCollection", features: [] });
    return;
  }

  const features = [
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [loc.lon, loc.lat] },
      properties: { kind: "pin", accuracy: Number(loc.accuracy || 50) },
    },
  ];
  if (
    loc.nearestNode &&
    typeof loc.nearestNode.lon === "number" &&
    typeof loc.nearestNode.lat === "number" &&
    (loc.nearestDistKm == null || loc.nearestDistKm <= 60)
  ) {
    features.push({
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [
          [loc.nearestNode.lon, loc.nearestNode.lat],
          [loc.lon, loc.lat],
        ],
      },
      properties: { kind: "feeder" },
    });
  }
  src.setData({ type: "FeatureCollection", features });
}
