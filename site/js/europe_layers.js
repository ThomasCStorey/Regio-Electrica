/**
 * MapLibre GL JS layers for the Continental Europe View (Phase 1 — Keyless):
 * - 42 European Bidding Zones choropleth (Spot Price EUR/MWh | Carbon gCO2/kWh | Net Flow GW)
 * - Zone center callout labels (e.g. €84, 42g, +3.2GW)
 * - 56 Cross-border AC & subsea HVDC physical flow corridors oriented along live `cbpf` sign
 * - Smooth directional marching-dash animation + flow chevrons
 */

const EU_ZONES_SOURCE = "eu-zones-live";
const EU_ZONE_LABELS_SOURCE = "eu-zone-labels-live";
const EU_BORDERS_SOURCE = "eu-borders-live";
const EU_GRID_SOURCE = "eu-grid-static";
const EU_STATIONS_SOURCE = "eu-stations-live";

const LAYER_EU_ZONES_FILL = "eu-zones-fill";
const LAYER_EU_ZONES_OUTLINE = "eu-zones-outline";
const LAYER_EU_ZONES_SELECTED = "eu-zones-selected";
const LAYER_EU_GRID_400 = "eu-grid-400kv";
const LAYER_EU_GRID_HVDC = "eu-grid-hvdc";
const LAYER_EU_BORDERS_UNMETERED = "eu-borders-unmetered";
const LAYER_EU_BORDERS_GLOW = "eu-borders-glow";
const LAYER_EU_BORDERS_LINE = "eu-borders-line";
const LAYER_EU_BORDERS_ANIM = "eu-borders-anim";
const LAYER_EU_BORDERS_ARROWS = "eu-borders-arrows";
const LAYER_EU_STATIONS_SELECTED = "eu-stations-selected";
const LAYER_EU_STATIONS = "eu-stations-circles";
const LAYER_EU_ZONE_LABELS = "eu-zone-labels";

const EU_STATION_FUEL_COLORS = {
  nuclear: "#a855f7",
  wind: "#22c55e",
  solar: "#facc15",
  hydro: "#06b6d4",
  geothermal: "#ec4899",
  gas: "#f97316",
  coal: "#64748b",
  biomass: "#84cc16",
  oil: "#94a3b8",
  other: "#cbd5e1",
};

const EU_DASH_SEQUENCE = [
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

let euInitialized = false;
let euHoverPopup = null;
let rawZoneFeatures = [];
let rawBorderFeatures = [];
let rawEuGridGeoJson = null;
let rawEuStationsPayload = null;
let euStationsById = new Map();
let zoneCenters = new Map();
let currentEuActive = false;
let currentEuMode = "price"; // "price" | "carbon" | "balance"
let currentEuAnimate = true;
let euAnimFrameId = null;
let lastEuStep = -1;

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatSignedEur(val, decimals = 0) {
  const n = Number(val);
  if (!Number.isFinite(n)) return "—";
  return `${n < 0 ? "−" : ""}€${Math.abs(n).toFixed(decimals)}`;
}

function createEuFlowArrowImage(color = "#38bdf8", size = 24) {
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

function getEuFillColorExpr(mode) {
  if (mode === "carbon") {
    return [
      "case",
      ["==", ["get", "carbon_gco2_kwh"], null],
      "rgba(51, 65, 85, 0.45)",
      [
        "interpolate",
        ["linear"],
        ["get", "carbon_gco2_kwh"],
        15, "#10b981",
        80, "#84cc16",
        180, "#eab308",
        320, "#f97316",
        520, "#ef4444",
      ],
    ];
  }
  if (mode === "balance") {
    return [
      "case",
      ["==", ["get", "net_balance_mw"], null],
      "rgba(51, 65, 85, 0.45)",
      [
        "interpolate",
        ["linear"],
        ["get", "net_balance_mw"],
        -5000, "#ef4444",
        -1500, "#f97316",
        0, "#475569",
        1500, "#22c55e",
        6000, "#10b981",
      ],
    ];
  }
  // Default: Spot Price (EUR/MWh)
  return [
    "case",
    ["==", ["get", "price_eur_mwh"], null],
    "rgba(51, 65, 85, 0.42)",
    [
      "interpolate",
      ["linear"],
      ["get", "price_eur_mwh"],
      -10, "#22d3ee",
      25, "#10b981",
      75, "#eab308",
      130, "#f97316",
      210, "#ef4444",
    ],
  ];
}

function startEuAnimationLoop(map) {
  if (euAnimFrameId !== null) return;
  if (!currentEuActive || !currentEuAnimate || !euInitialized) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  function tick(ts) {
    if (!currentEuActive || !currentEuAnimate || !euInitialized) {
      euAnimFrameId = null;
      return;
    }
    if (!document.hidden) {
      const step = Math.floor(ts / 85) % EU_DASH_SEQUENCE.length;
      if (step !== lastEuStep) {
        lastEuStep = step;
        if (map.getLayer(LAYER_EU_BORDERS_ANIM)) {
          map.setPaintProperty(LAYER_EU_BORDERS_ANIM, "line-dasharray", EU_DASH_SEQUENCE[step]);
        }
      }
    }
    euAnimFrameId = requestAnimationFrame(tick);
  }
  euAnimFrameId = requestAnimationFrame(tick);
}

function stopEuAnimationLoop() {
  if (euAnimFrameId !== null) {
    cancelAnimationFrame(euAnimFrameId);
    euAnimFrameId = null;
  }
}

export function getEuropeZoneCenter(zoneId) {
  return zoneCenters.get(zoneId) || null;
}

export function getEuropeStationById(stationId) {
  return euStationsById.get(stationId) || null;
}

export function initEuropeLayers(map, { onSelectZone, onSelectStation, onClearSelection }) {
  if (euInitialized) return;

  if (!map.hasImage("flow-arrow-import")) {
    map.addImage("flow-arrow-import", createEuFlowArrowImage("#38bdf8"));
  }

  map.addSource(EU_ZONES_SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  map.addSource(EU_GRID_SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  map.addSource(EU_ZONE_LABELS_SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  map.addSource(EU_BORDERS_SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });
  map.addSource(EU_STATIONS_SOURCE, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
  });

  map.addLayer({
    id: LAYER_EU_ZONES_FILL,
    type: "fill",
    source: EU_ZONES_SOURCE,
    layout: { visibility: "none" },
    paint: {
      "fill-color": getEuFillColorExpr("price"),
      "fill-opacity": 0.44,
    },
  });

  map.addLayer({
    id: LAYER_EU_ZONES_OUTLINE,
    type: "line",
    source: EU_ZONES_SOURCE,
    layout: { visibility: "none" },
    paint: {
      "line-color": "rgba(226, 232, 240, 0.36)",
      "line-width": ["interpolate", ["linear"], ["zoom"], 3, 0.7, 6, 1.5],
    },
  });

  map.addLayer({
    id: LAYER_EU_ZONES_SELECTED,
    type: "line",
    source: EU_ZONES_SOURCE,
    filter: ["==", ["get", "zone_id"], ""],
    layout: { visibility: "none" },
    paint: {
      "line-color": "#f8fafc",
      "line-width": 2.6,
      "line-opacity": 0.96,
    },
  });

  // European 380–750 kV AC supergrid backbone & subsea HVDC cables (PyPSA-Eur OSM, ODbL)
  map.addLayer({
    id: LAYER_EU_GRID_400,
    type: "line",
    source: EU_GRID_SOURCE,
    filter: ["==", ["get", "kind"], "eu_400kv"],
    layout: { visibility: "none", "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": "#38bdf8",
      "line-width": ["interpolate", ["linear"], ["zoom"], 3.2, 0.45, 5.5, 1.0, 8.0, 1.8],
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 3.2, 0.22, 5.5, 0.42, 8.0, 0.65],
    },
  });

  map.addLayer({
    id: LAYER_EU_GRID_HVDC,
    type: "line",
    source: EU_GRID_SOURCE,
    filter: ["==", ["get", "kind"], "eu_hvdc"],
    layout: { visibility: "none", "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": [
        "case",
        ["==", ["get", "cable_type"], "AC Subsea"],
        "#22d3ee",
        "#c084fc",
      ],
      "line-width": ["interpolate", ["linear"], ["zoom"], 3.2, 1.3, 6.0, 2.3, 8.5, 3.0],
      "line-dasharray": [4, 2.2],
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 3.2, 0.68, 6.0, 0.88],
    },
  });

  // Always show unmetered subsea border links (e.g., IT-MT Malta-Sicily 200 MW) when borders are visible
  map.addLayer({
    id: LAYER_EU_BORDERS_UNMETERED,
    type: "line",
    source: EU_BORDERS_SOURCE,
    filter: ["all", ["==", ["get", "kind"], "hvdc"], ["<", ["get", "abs_mw"], 25]],
    layout: { visibility: "none", "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": "#c084fc",
      "line-width": ["interpolate", ["linear"], ["zoom"], 3.2, 1.6, 6.0, 2.6],
      "line-dasharray": [3, 2.5],
      "line-opacity": 0.78,
    },
  });

  map.addLayer({
    id: LAYER_EU_BORDERS_GLOW,
    type: "line",
    source: EU_BORDERS_SOURCE,
    filter: [">=", ["get", "abs_mw"], 25],
    layout: { visibility: "none", "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": [
        "case",
        ["==", ["get", "kind"], "hvdc"],
        "#a855f7",
        "#38bdf8",
      ],
      "line-width": ["interpolate", ["linear"], ["get", "abs_mw"], 50, 3.0, 2500, 9.0],
      "line-opacity": 0.22,
      "line-blur": 4,
    },
  });

  map.addLayer({
    id: LAYER_EU_BORDERS_LINE,
    type: "line",
    source: EU_BORDERS_SOURCE,
    filter: [">=", ["get", "abs_mw"], 25],
    layout: { visibility: "none", "line-join": "round", "line-cap": "round" },
    paint: {
      "line-color": [
        "case",
        ["==", ["get", "kind"], "hvdc"],
        "#c084fc",
        "#0284c7",
      ],
      "line-width": ["interpolate", ["linear"], ["get", "abs_mw"], 50, 1.3, 1200, 2.8, 3000, 4.4],
      "line-opacity": 0.85,
    },
  });

  map.addLayer({
    id: LAYER_EU_BORDERS_ANIM,
    type: "line",
    source: EU_BORDERS_SOURCE,
    filter: [">=", ["get", "abs_mw"], 25],
    layout: { visibility: "none", "line-join": "round", "line-cap": "butt" },
    paint: {
      "line-color": [
        "case",
        ["==", ["get", "kind"], "hvdc"],
        "#f3e8ff",
        "#e0f2fe",
      ],
      "line-width": ["interpolate", ["linear"], ["get", "abs_mw"], 50, 1.3, 1200, 2.6, 3000, 4.2],
      "line-opacity": 0.92,
      "line-dasharray": EU_DASH_SEQUENCE[0],
    },
  });

  map.addLayer({
    id: LAYER_EU_BORDERS_ARROWS,
    type: "symbol",
    source: EU_BORDERS_SOURCE,
    filter: [">=", ["get", "abs_mw"], 80],
    layout: {
      visibility: "none",
      "symbol-placement": "line",
      "symbol-spacing": 110,
      "icon-image": "flow-arrow-import",
      "icon-size": ["interpolate", ["linear"], ["zoom"], 3.5, 0.48, 6, 0.72],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "icon-rotation-alignment": "map",
    },
  });

  // Major European power stations (> 100 MW, WRI GPPD CC BY 4.0)
  map.addLayer({
    id: LAYER_EU_STATIONS_SELECTED,
    type: "circle",
    source: EU_STATIONS_SOURCE,
    filter: ["==", ["get", "id"], ""],
    layout: { visibility: "none" },
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["sqrt", ["max", 50, ["get", "cap_mw"]]], 7, 8, 35, 14, 70, 20],
      "circle-color": "rgba(248, 250, 252, 0.16)",
      "circle-stroke-color": "#f8fafc",
      "circle-stroke-width": 2.2,
    },
  });

  map.addLayer({
    id: LAYER_EU_STATIONS,
    type: "circle",
    source: EU_STATIONS_SOURCE,
    layout: {
      visibility: "none",
      "circle-sort-key": ["get", "cap_mw"],
    },
    paint: {
      "circle-radius": [
        "interpolate",
        ["linear"],
        ["zoom"],
        3.2, ["interpolate", ["linear"], ["sqrt", ["max", 50, ["get", "cap_mw"]]], 7, 1.8, 35, 4.2, 75, 7.2],
        6.5, ["interpolate", ["linear"], ["sqrt", ["max", 50, ["get", "cap_mw"]]], 7, 3.2, 35, 7.5, 75, 12.5],
      ],
      "circle-color": [
        "match",
        ["get", "fuel"],
        "nuclear", EU_STATION_FUEL_COLORS.nuclear,
        "wind", EU_STATION_FUEL_COLORS.wind,
        "solar", EU_STATION_FUEL_COLORS.solar,
        "hydro", EU_STATION_FUEL_COLORS.hydro,
        "geothermal", EU_STATION_FUEL_COLORS.geothermal,
        "gas", EU_STATION_FUEL_COLORS.gas,
        "coal", EU_STATION_FUEL_COLORS.coal,
        "biomass", EU_STATION_FUEL_COLORS.biomass,
        "oil", EU_STATION_FUEL_COLORS.oil,
        EU_STATION_FUEL_COLORS.other,
      ],
      "circle-opacity": [
        "interpolate",
        ["linear"],
        ["get", "cf_pct"],
        0, 0.35,
        25, 0.68,
        70, 0.9,
      ],
      "circle-stroke-color": "#0b0f17",
      "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 3.5, 0.6, 6.5, 1.3],
    },
  });

  map.addLayer({
    id: LAYER_EU_ZONE_LABELS,
    type: "symbol",
    source: EU_ZONE_LABELS_SOURCE,
    layout: {
      visibility: "none",
      "text-field": ["get", "label_text"],
      "text-font": ["Noto Sans Bold"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 3.2, 9.5, 5.5, 11.5],
      "text-allow-overlap": false,
      "text-padding": 3,
    },
    paint: {
      "text-color": "#f8fafc",
      "text-halo-color": "rgba(11, 15, 23, 0.9)",
      "text-halo-width": 1.6,
    },
  });

  euHoverPopup = new maplibregl.Popup({
    closeButton: false,
    closeOnClick: false,
    offset: 12,
    className: "station-hover-popup",
  });

  map.on("mousemove", LAYER_EU_STATIONS, (e) => {
    if (!currentEuActive) return;
    map.getCanvas().style.cursor = "pointer";
    const feat = e.features && e.features[0];
    if (!feat) return;
    const p = feat.properties || {};
    const color = EU_STATION_FUEL_COLORS[p.fuel] || "#94a3b8";
    const capMw = Math.round(Number(p.cap_mw || 0));
    const estMw = p.est_mw != null ? Math.round(Number(p.est_mw)) : null;
    const cfPct = p.cf_pct != null ? Math.round(Number(p.cf_pct)) : null;
    const estText =
      estMw != null && cfPct != null
        ? `~${estMw.toLocaleString("en-GB")} MW (${cfPct}% country ${p.fuel} CF)`
        : `${capMw.toLocaleString("en-GB")} MW capacity`;
    euHoverPopup
      .setLngLat(feat.geometry.coordinates.slice())
      .setHTML(
        `<div class="popup-name">${escapeHtml(p.name)} <span style="opacity:0.65">(${escapeHtml(p.cc)})</span></div>
         <div class="popup-meta">
           <span class="fuel-swatch" style="background:${color}"></span>
           <span style="text-transform:capitalize;">${escapeHtml(p.fuel)} · ${capMw.toLocaleString("en-GB")} MW</span>
           <span class="popup-mw">${escapeHtml(estText)}</span>
         </div>
         <div class="popup-sub">Est. from live country fuel mix · Click to inspect</div>`
      )
      .addTo(map);
  });

  map.on("mouseleave", LAYER_EU_STATIONS, () => {
    map.getCanvas().style.cursor = "";
    if (euHoverPopup) euHoverPopup.remove();
  });

  map.on("mousemove", LAYER_EU_BORDERS_LINE, (e) => {
    if (!currentEuActive) return;
    const stHits = map.queryRenderedFeatures(e.point, { layers: [LAYER_EU_STATIONS] });
    if (stHits.length) return;
    map.getCanvas().style.cursor = "pointer";
    const feat = e.features && e.features[0];
    if (!feat) return;
    const p = feat.properties || {};
    const absMw = Math.round(Number(p.abs_mw || 0));
    const dirLabel = `${String(p.flow_from || "").toUpperCase()} → ${String(p.flow_to || "").toUpperCase()}`;
    const color = p.kind === "hvdc" ? "#c084fc" : "#38bdf8";
    const kindLabel = p.kind === "hvdc" ? "HVDC Interconnector" : "AC Cross-Border";
    euHoverPopup
      .setLngLat(e.lngLat)
      .setHTML(
        `<div class="popup-name">${escapeHtml(dirLabel)}</div>
         <div class="popup-meta">
           <span class="fuel-swatch" style="background:${color}"></span>
           <span>${kindLabel}</span>
           <span class="popup-mw">${absMw.toLocaleString("en-GB")} MW</span>
         </div>
         <div class="popup-sub">Measured physical flow (Energy-Charts / Elexon)</div>`
      )
      .addTo(map);
  });

  map.on("mouseleave", LAYER_EU_BORDERS_LINE, () => {
    map.getCanvas().style.cursor = "";
    if (euHoverPopup) euHoverPopup.remove();
  });

  map.on("mousemove", LAYER_EU_BORDERS_UNMETERED, (e) => {
    if (!currentEuActive) return;
    const stHits = map.queryRenderedFeatures(e.point, { layers: [LAYER_EU_STATIONS, LAYER_EU_BORDERS_LINE] });
    if (stHits.length) return;
    map.getCanvas().style.cursor = "pointer";
    const feat = e.features && e.features[0];
    if (!feat) return;
    const p = feat.properties || {};
    const title = p.name || `${String(p.from_cc || "").toUpperCase()} ↔ ${String(p.to_cc || "").toUpperCase()} Interconnector`;
    const isMetered = Boolean(p.is_metered);
    const mwBadge = isMetered ? `${Math.round(Number(p.abs_mw || 0)).toLocaleString("en-GB")} MW (Idle)` : "Unmetered";
    const subTxt = isMetered
      ? "Metered HVDC interconnector currently idle / near 0 MW"
      : "Active grid link (live flow not published in Energy-Charts CBPF)";
    euHoverPopup
      .setLngLat(e.lngLat)
      .setHTML(
        `<div class="popup-name">${escapeHtml(title)}</div>
         <div class="popup-meta">
           <span class="fuel-swatch" style="background:#c084fc"></span>
           <span>Subsea Interconnector</span>
           <span class="popup-mw">${escapeHtml(mwBadge)}</span>
         </div>
         <div class="popup-sub">${escapeHtml(subTxt)}</div>`
      )
      .addTo(map);
  });

  map.on("mouseleave", LAYER_EU_BORDERS_UNMETERED, () => {
    map.getCanvas().style.cursor = "";
    if (euHoverPopup) euHoverPopup.remove();
  });

  map.on("mousemove", LAYER_EU_GRID_HVDC, (e) => {
    if (!currentEuActive) return;
    const higher = map.queryRenderedFeatures(e.point, {
      layers: [LAYER_EU_STATIONS, LAYER_EU_BORDERS_LINE, LAYER_EU_BORDERS_UNMETERED],
    });
    if (higher.length) return;
    map.getCanvas().style.cursor = "pointer";
    const feat = e.features && e.features[0];
    if (!feat) return;
    const p = feat.properties || {};
    const isAc = p.cable_type === "AC Subsea";
    const color = isAc ? "#22d3ee" : "#c084fc";
    const kvStr = p.kv ? `${p.kv} kV` : "";
    const kindStr = [kvStr, p.cable_type || "HVDC Cable"].filter(Boolean).join(" ");
    const capStr = p.p_nom_mw ? `${Number(p.p_nom_mw).toLocaleString("en-GB")} MW` : "";
    euHoverPopup
      .setLngLat(e.lngLat)
      .setHTML(
        `<div class="popup-name">${escapeHtml(p.name || "European Subsea / HVDC Cable")}</div>
         <div class="popup-meta">
           <span class="fuel-swatch" style="background:${color}"></span>
           <span>${escapeHtml(kindStr)}</span>
           ${capStr ? `<span class="popup-mw">${escapeHtml(capStr)}</span>` : ""}
         </div>
         ${p.route ? `<div class="popup-sub">${escapeHtml(p.route)}</div>` : ""}`
      )
      .addTo(map);
  });

  map.on("mouseleave", LAYER_EU_GRID_HVDC, () => {
    map.getCanvas().style.cursor = "";
    if (euHoverPopup) euHoverPopup.remove();
  });

  map.on("mousemove", LAYER_EU_ZONES_FILL, (e) => {
    if (!currentEuActive) return;
    const higherHits = map.queryRenderedFeatures(e.point, {
      layers: [LAYER_EU_STATIONS, LAYER_EU_BORDERS_LINE, LAYER_EU_BORDERS_UNMETERED, LAYER_EU_GRID_HVDC],
    });
    if (higherHits.length) return;
    map.getCanvas().style.cursor = "pointer";
    const feat = e.features && e.features[0];
    if (!feat) return;
    const p = feat.properties || {};
    const priceStr =
      p.price_eur_mwh != null ? `${formatSignedEur(p.price_eur_mwh, 0)}/MWh` : "Price n/a";
    const carbonStr =
      p.carbon_gco2_kwh != null ? `${Math.round(p.carbon_gco2_kwh)} gCO₂/kWh` : "Carbon n/a";
    const genStr =
      p.generation_mw != null ? `${(Number(p.generation_mw) / 1000).toFixed(1)} GW gen` : "";
    const bal = Number(p.net_balance_mw || 0);
    const balStr =
      p.net_balance_mw != null
        ? `${bal >= 0 ? "+" : "−"}${(Math.abs(bal) / 1000).toFixed(1)} GW`
        : "";
    let headline = priceStr;
    if (currentEuMode === "carbon") headline = carbonStr;
    else if (currentEuMode === "balance") headline = balStr || "—";

    euHoverPopup
      .setLngLat(e.lngLat)
      .setHTML(
        `<div class="popup-name">${escapeHtml(p.name)} <span style="opacity:0.65">(${escapeHtml(p.zone_id)})</span></div>
         <div class="popup-meta">
           <span>${escapeHtml(p.sync_area || "EU")} Grid</span>
           <span class="popup-mw">${escapeHtml(headline)}</span>
         </div>
         <div class="popup-sub">${escapeHtml([priceStr, carbonStr, genStr].filter(Boolean).join(" · "))} · Click to inspect</div>`
      )
      .addTo(map);
  });

  map.on("mouseleave", LAYER_EU_ZONES_FILL, () => {
    map.getCanvas().style.cursor = "";
    if (euHoverPopup) euHoverPopup.remove();
  });

  map.on("click", LAYER_EU_STATIONS, (e) => {
    if (!currentEuActive) return;
    const feat = e.features && e.features[0];
    if (!feat?.properties?.id) return;
    e.originalEvent.stopPropagation();
    onSelectStation?.(feat.properties.id);
  });

  map.on("click", LAYER_EU_ZONES_FILL, (e) => {
    if (!currentEuActive) return;
    const stHits = map.queryRenderedFeatures(e.point, { layers: [LAYER_EU_STATIONS] });
    if (stHits.length) return;
    const feat = e.features && e.features[0];
    if (!feat?.properties?.zone_id) return;
    e.originalEvent.stopPropagation();
    onSelectZone?.(feat.properties.zone_id);
  });

  map.on("click", (e) => {
    if (!currentEuActive) return;
    const hits = map.queryRenderedFeatures(e.point, {
      layers: [LAYER_EU_STATIONS, LAYER_EU_ZONES_FILL],
    });
    if (!hits.length) {
      onClearSelection?.();
    }
  });

  euInitialized = true;
  startEuAnimationLoop(map);
}

export function setStaticEuropeAssets(zonesGeo, bordersGeo, gridGeo = null, stationsPayload = null) {
  rawZoneFeatures = Array.isArray(zonesGeo?.features) ? zonesGeo.features : [];
  rawBorderFeatures = Array.isArray(bordersGeo?.features) ? bordersGeo.features : [];
  if (gridGeo && Array.isArray(gridGeo.features)) {
    rawEuGridGeoJson = gridGeo;
  }
  if (stationsPayload && Array.isArray(stationsPayload.items)) {
    rawEuStationsPayload = stationsPayload;
  }
  zoneCenters = new Map();
  for (const f of rawZoneFeatures) {
    const zid = f.properties?.zone_id;
    const c = f.properties?.center;
    if (zid && Array.isArray(c) && c.length === 2) {
      zoneCenters.set(zid, c);
    }
  }
}

export function updateEuropeLiveData(map, europeLive, mode = "price") {
  if (!euInitialized || !rawZoneFeatures.length) return;
  const zonesMap = europeLive?.zones || {};
  const bordersMap = europeLive?.borders || {};

  const enrichedZones = [];
  const labelPoints = [];

  for (const feat of rawZoneFeatures) {
    const props = feat.properties || {};
    const live = zonesMap[props.zone_id] || {};
    const price = live.price_eur_mwh ?? null;
    const carbon = live.carbon_gco2_kwh ?? null;
    const bal = live.net_balance_mw ?? null;

    enrichedZones.push({
      ...feat,
      properties: {
        ...props,
        price_eur_mwh: price,
        carbon_gco2_kwh: carbon,
        generation_mw: live.generation_mw ?? null,
        load_mw: live.load_mw ?? null,
        net_balance_mw: bal,
        renewable_pct: live.renewable_pct ?? null,
      },
    });

    if (Array.isArray(props.center) && props.center.length === 2) {
      let labelText = props.zone_id;
      if (mode === "price" && price != null) {
        labelText = formatSignedEur(Math.round(price), 0);
      } else if (mode === "carbon" && carbon != null) {
        labelText = `${Math.round(carbon)}g`;
      } else if (mode === "balance" && bal != null) {
        const gw = (Math.abs(bal) / 1000).toFixed(1);
        labelText = `${bal >= 0 ? "+" : "−"}${gw}`;
      }
      labelPoints.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: props.center },
        properties: {
          zone_id: props.zone_id,
          label_text: labelText,
        },
      });
    }
  }

  const enrichedBorders = [];
  for (const feat of rawBorderFeatures) {
    const props = feat.properties || {};
    const isMetered = props.id != null && Object.prototype.hasOwnProperty.call(bordersMap, props.id);
    const rawMw = isMetered ? Number(bordersMap[props.id] ?? 0) : 0;
    const absMw = Math.abs(rawMw);
    const coords = feat.geometry?.coordinates || [];
    const orientedCoords = rawMw < 0 ? [...coords].reverse() : coords;
    const flowFrom = rawMw >= 0 ? props.from_cc : props.to_cc;
    const flowTo = rawMw >= 0 ? props.to_cc : props.from_cc;

    enrichedBorders.push({
      type: "Feature",
      geometry: { type: "LineString", coordinates: orientedCoords },
      properties: {
        ...props,
        is_metered: isMetered ? 1 : 0,
        flow_mw: rawMw,
        abs_mw: absMw,
        flow_from: flowFrom,
        flow_to: flowTo,
      },
    });
  }

  map.getSource(EU_ZONES_SOURCE)?.setData({ type: "FeatureCollection", features: enrichedZones });
  map.getSource(EU_ZONE_LABELS_SOURCE)?.setData({ type: "FeatureCollection", features: labelPoints });
  map.getSource(EU_BORDERS_SOURCE)?.setData({ type: "FeatureCollection", features: enrichedBorders });

  if (rawEuGridGeoJson) {
    map.getSource(EU_GRID_SOURCE)?.setData(rawEuGridGeoJson);
  }

  // Enrich major European power stations with live country-fuel capacity factor estimates
  if (rawEuStationsPayload && Array.isArray(rawEuStationsPayload.items)) {
    const countriesMap = europeLive?.countries || {};
    const fleetCapMap = rawEuStationsPayload.fleet_capacity_mw || {};
    const stationFeatures = [];
    euStationsById = new Map();

    // Compute live CF per (COUNTRY_ISO2, fuel) from Energy-Charts / Elexon country fuel mix
    const cfLookup = new Map();
    for (const [ccLower, cData] of Object.entries(countriesMap)) {
      const cc = ccLower.toUpperCase();
      const capByFuel = fleetCapMap[cc] || {};
      const liveByFuel = {};
      for (const f of cData.fuels || []) {
        const fk = String(f.fuel || "").toLowerCase();
        // WRI GPPD classifies both hard-coal and lignite power plants as "coal"
        const mappedFk = fk === "lignite" ? "coal" : fk;
        liveByFuel[mappedFk] = (liveByFuel[mappedFk] || 0) + Number(f.mw || 0);
      }
      for (const [fk, fleetMw] of Object.entries(capByFuel)) {
        if (fleetMw > 0 && liveByFuel[fk] != null) {
          const cf = Math.max(0, Math.min(1.0, liveByFuel[fk] / fleetMw));
          cfLookup.set(`${cc}:${fk}`, cf);
        }
      }
    }

    for (const row of rawEuStationsPayload.items) {
      const [id, name, cc, fuel, capMw, lat, lon, year, owner] = row;
      const lookupCc = cc === "LU" ? "DE" : cc;
      const cf = cfLookup.has(`${lookupCc}:${fuel}`) ? cfLookup.get(`${lookupCc}:${fuel}`) : null;
      const estMw = cf != null ? Math.round(Number(capMw) * cf * 10) / 10 : null;
      const cfPct = cf != null ? Math.round(cf * 100) : 15;
      const stObj = {
        id,
        name,
        cc,
        fuel,
        cap_mw: Number(capMw),
        lat: Number(lat),
        lon: Number(lon),
        year,
        owner,
        est_mw: estMw,
        cf_pct: cf != null ? Math.round(cf * 100) : null,
      };
      euStationsById.set(id, stObj);
      stationFeatures.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: [Number(lon), Number(lat)] },
        properties: {
          id,
          name,
          cc,
          fuel,
          cap_mw: Number(capMw),
          est_mw: estMw,
          cf_pct: cfPct,
        },
      });
    }
    map.getSource(EU_STATIONS_SOURCE)?.setData({ type: "FeatureCollection", features: stationFeatures });
  }
}

export function setEuropeLayerState(
  map,
  {
    active = false,
    mode = "price",
    showBorders = true,
    showGrid = true,
    showStations = true,
    animateFlows = true,
  }
) {
  if (!euInitialized) return;
  currentEuActive = active;
  currentEuMode = mode;
  currentEuAnimate = animateFlows;

  if (!active && euHoverPopup) {
    euHoverPopup.remove();
  }

  const setVis = (id, vis) => {
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, "visibility", vis ? "visible" : "none");
    }
  };

  setVis(LAYER_EU_ZONES_FILL, active);
  setVis(LAYER_EU_ZONES_OUTLINE, active);
  setVis(LAYER_EU_ZONES_SELECTED, active);
  setVis(LAYER_EU_GRID_400, active && showGrid);
  setVis(LAYER_EU_GRID_HVDC, active && showGrid);
  setVis(LAYER_EU_ZONE_LABELS, active);
  setVis(LAYER_EU_BORDERS_UNMETERED, active && showBorders);
  setVis(LAYER_EU_BORDERS_GLOW, active && showBorders);
  setVis(LAYER_EU_BORDERS_LINE, active && showBorders);
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  setVis(LAYER_EU_BORDERS_ANIM, active && showBorders && animateFlows && !reducedMotion);
  setVis(LAYER_EU_BORDERS_ARROWS, active && showBorders);
  setVis(LAYER_EU_STATIONS, active && showStations);
  setVis(LAYER_EU_STATIONS_SELECTED, active && showStations);

  if (active && animateFlows && !reducedMotion) {
    startEuAnimationLoop(map);
  } else {
    stopEuAnimationLoop();
  }

  if (active && map.getLayer(LAYER_EU_ZONES_FILL)) {
    map.setPaintProperty(LAYER_EU_ZONES_FILL, "fill-color", getEuFillColorExpr(mode));
  }
}

export function setSelectedEuropeZoneOnMap(map, zoneId) {
  if (!euInitialized) return;
  map.setFilter(LAYER_EU_ZONES_SELECTED, ["==", ["get", "zone_id"], zoneId || ""]);
}

export function setSelectedEuropeStationOnMap(map, stationId) {
  if (!euInitialized) return;
  map.setFilter(LAYER_EU_STATIONS_SELECTED, ["==", ["get", "id"], stationId || ""]);
}
