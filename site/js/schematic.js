/**
 * Interactive Full-Network GB Electricity Schematic View.
 *
 * Supports two live-animated modes over the COMPLETE 4,560-node GB hierarchy:
 *   1. `geo`       — Strict Beck/Metro-style Geographic Schematic:
 *                    • All 475 ETYS/GSP sites snapped to unique integer grid cells
 *                    • True 0°/45°/90° octilinear routing for every circuit & feeder
 *                    • Conflict-free half-grid placement for power stations & ICs
 *                    • Priority screen-space label collision avoidance
 *   2. `hierarchy` — Pure Voltage Hierarchy fitted dynamically to your display's
 *                    aspect ratio:
 *                    • Vertical axis = Voltage Tier going UP from 33 kV Primaries
 *                      → 66 kV → 132 kV BSP → 132 kV TX/GSP → 275 kV → 400 kV → Gen/IC
 *                    • Top Transmission Owner (TO) bands: SHET · SPT · NGET
 *                    • Mid Transmission/Distribution boundary with 14 clickable DSO
 *                      operator & licence area columns (SSEN · SPEN · ENWL · NPg · NGED · UKPN)
 */

import { getFuelColor, getFuelLabel } from "./layers.js";

const GEO_GRID = 24; // Uniform integer schematic grid unit for Geo Schematic

const IC_LAYOUT_HINTS = {
  INTFR: { site: "SELL_1", dcol: 3, drow: 1, hOffset: -22, label: "IFA (FR)" },
  INTELEC: { site: "SELL_1", dcol: 3, drow: 0, hOffset: 22, label: "ElecLink (FR)" },
  INTNEM: { site: "RICH_J", dcol: 3, drow: -1, hOffset: 10, label: "Nemo (BE)" },
  INTNED: { site: "GRAI", dcol: 3, drow: -1, hOffset: 12, label: "BritNed (NL)" },
  INTIFA2: { site: "CHIL", dcol: 0, drow: 3, hOffset: 0, label: "IFA2 (FR)" },
  INTVKL: { site: "BICF_1", dcol: 3, drow: -1, hOffset: 12, label: "Viking (DK)" },
  INTNSL: { site: "BLYT4", dcol: 3, drow: -1, hOffset: 12, label: "NSL (NO)" },
  INTIRL: { site: "AUCH2-", dcol: -3, drow: 0, hOffset: -12, label: "Moyle (NI)" },
  INTEW: { site: "CONQA1", dcol: -3, drow: 0, hOffset: -12, label: "EWIC (IE)" },
  INTGRNL: { site: "PEMB_1", dcol: -3, drow: 1, hOffset: -12, label: "Greenlink (IE)" },
};

// 14 GB DNO Licence Areas ordered North -> South, grouped under their 3 Transmission Owners (TO)
const DNO_ORDER = [
  { id: 1, short: "N. Scotland", dso: "SSEN", to: "SHET", dsoColor: "#38bdf8" },
  { id: 2, short: "S. Scotland", dso: "SPEN", to: "SPT", dsoColor: "#f59e0b" },
  { id: 4, short: "NE England", dso: "NPg", to: "NGET", dsoColor: "#a78bfa" },
  { id: 3, short: "NW England", dso: "ENWL", to: "NGET", dsoColor: "#fb7185" },
  { id: 5, short: "Yorkshire", dso: "NPg", to: "NGET", dsoColor: "#a78bfa" },
  { id: 6, short: "N. Wales/Mersey", dso: "SPEN", to: "NGET", dsoColor: "#f59e0b" },
  { id: 9, short: "E. Midlands", dso: "NGED", to: "NGET", dsoColor: "#34d399" },
  { id: 8, short: "W. Midlands", dso: "NGED", to: "NGET", dsoColor: "#34d399" },
  { id: 10, short: "E. England", dso: "UKPN", to: "NGET", dsoColor: "#60a5fa" },
  { id: 7, short: "S. Wales", dso: "NGED", to: "NGET", dsoColor: "#34d399" },
  { id: 11, short: "SW England", dso: "NGED", to: "NGET", dsoColor: "#34d399" },
  { id: 12, short: "S. England", dso: "SSEN", to: "NGET", dsoColor: "#38bdf8" },
  { id: 13, short: "London", dso: "UKPN", to: "NGET", dsoColor: "#60a5fa" },
  { id: 14, short: "SE England", dso: "UKPN", to: "NGET", dsoColor: "#60a5fa" },
];

const TO_META = {
  SHET: { label: "SSEN TRANSMISSION", short: "SSEN Tx", colorKey: "SHET" },
  SPT: { label: "SP TRANSMISSION", short: "SP Tx", colorKey: "SPT" },
  NGET: { label: "NATIONAL GRID (NGET)", short: "NGET", colorKey: "NGET" },
};

// Vertical voltage-axis bands in Hierarchy mode (high voltage UP -> distribution DOWN)
const HIERARCHY_BANDS = [
  { id: "gen", label: "GEN & HVDC IC", mobileLabel: "GEN / IC", sub: "265 Plants · 10 ICs", y: 155, colorKey: "inflow", halfH: 72 },
  { id: "kv400", label: "400 kV SUPERGRID", mobileLabel: "400 kV", sub: "193 National Hubs", y: 365, colorKey: "kv400", halfH: 72 },
  { id: "kv275", label: "275 kV SUPERGRID", mobileLabel: "275 kV", sub: "105 Regional Rings", y: 565, colorKey: "kv275", halfH: 68 },
  { id: "kv132tx", label: "132 kV TX / GSP", mobileLabel: "132 TX", sub: "177 Grid Supply Points", y: 765, colorKey: "gsp", halfH: 68 },
  // Transmission / Distribution Governance Boundary sits cleanly at y = 895
  { id: "bsp", label: "132 kV BSP", mobileLabel: "132 BSP", sub: "855 Bulk Supply Points", y: 1030, colorKey: "kv132", halfH: 76 },
  { id: "kv66", label: "66 kV PRIMARY", mobileLabel: "66 kV", sub: "233 EHV Primaries", y: 1225, colorKey: "kv66", halfH: 64 },
  { id: "kv33", label: "33 kV PRIMARY", mobileLabel: "33 kV", sub: "2,723 Dist. Primaries", y: 1425, colorKey: "kv33", halfH: 88 },
];
const HIER_TX_DSO_DIVIDER_Y = 898;
const HIER_TO_HEADER_Y = 48;

const THEME_PALETTES = {
  ftl: {
    bg: "#08101a",
    bandTint: "rgba(74, 216, 255, 0.032)",
    grid: "rgba(74, 216, 255, 0.085)",
    gridMajor: "rgba(74, 216, 255, 0.19)",
    text: "#e8f4ff",
    textMuted: "#7fa4c4",
    kv400: "#4ad8ff",
    kv275: "#a78bfa",
    gsp: "#e879f9",
    kv132: "#14b8a6",
    kv66: "#38e8c6",
    kv33: "#5eead4",
    hvdc: "#e879f9",
    inflow: "#58f258",
    outflow: "#f7b538",
    reticle: "#58f258",
    nodeFill: "#0d1a29",
    axisBg: "rgba(10, 18, 29, 0.93)",
    axisBorder: "#4e6c88",
    toColors: { SHET: "#4ad8ff", SPT: "#f7b538", NGET: "#58f258" },
    dsoColors: { SSEN: "#4ad8ff", SPEN: "#f7b538", NPg: "#a78bfa", ENWL: "#ff6b7a", NGED: "#58f258", UKPN: "#7dd3fc" },
    upperLabels: true,
    fontHead: '"Chakra Petch", sans-serif',
    fontMono: '"Share Tech Mono", ui-monospace, monospace',
  },
  lcars: {
    bg: "#040508",
    bandTint: "rgba(242, 166, 90, 0.03)",
    grid: "rgba(242, 166, 90, 0.085)",
    gridMajor: "rgba(143, 168, 232, 0.18)",
    text: "#f6efe2",
    textMuted: "#b6abc9",
    kv400: "#7ec8e3",
    kv275: "#b988c9",
    gsp: "#f2a65a",
    kv132: "#8fa8e8",
    kv66: "#5eead4",
    kv33: "#7ec8e3",
    hvdc: "#f2a65a",
    inflow: "#7ec8e3",
    outflow: "#f2a65a",
    reticle: "#f2a65a",
    nodeFill: "#0b0c14",
    axisBg: "rgba(5, 6, 10, 0.95)",
    axisBorder: "#f2a65a",
    toColors: { SHET: "#7ec8e3", SPT: "#f2a65a", NGET: "#8fa8e8" },
    dsoColors: { SSEN: "#7ec8e3", SPEN: "#f2a65a", NPg: "#b988c9", ENWL: "#e88d67", NGED: "#8fa8e8", UKPN: "#f2a65a" },
    upperLabels: true,
    fontHead: '"Antonio", sans-serif',
    fontMono: '"Antonio", sans-serif',
  },
  standard: {
    bg: "#0b0f17",
    bandTint: "rgba(148, 163, 184, 0.025)",
    grid: "rgba(148, 163, 184, 0.075)",
    gridMajor: "rgba(148, 163, 184, 0.16)",
    text: "#f1f5f9",
    textMuted: "#94a3b8",
    kv400: "#38bdf8",
    kv275: "#a78bfa",
    gsp: "#e879f9",
    kv132: "#14b8a6",
    kv66: "#2dd4bf",
    kv33: "#5eead4",
    hvdc: "#e879f9",
    inflow: "#34d399",
    outflow: "#fb923c",
    reticle: "#38bdf8",
    nodeFill: "#111827",
    axisBg: "rgba(13, 18, 28, 0.93)",
    axisBorder: "rgba(148, 163, 184, 0.24)",
    toColors: { SHET: "#38bdf8", SPT: "#f59e0b", NGET: "#22c55e" },
    dsoColors: { SSEN: "#38bdf8", SPEN: "#f59e0b", NPg: "#a78bfa", ENWL: "#fb7185", NGED: "#34d399", UKPN: "#60a5fa" },
    upperLabels: false,
    fontHead: "Inter, -apple-system, BlinkMacSystemFont, sans-serif",
    fontMono: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  },
};

function getThemePalette() {
  const t = document.documentElement.dataset.theme || "ftl";
  return THEME_PALETTES[t] || THEME_PALETTES.standard;
}

function fmtThemeLabel(text, pal) {
  return pal.upperLabels ? String(text || "").toUpperCase() : String(text || "");
}

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Strict 0° / 45° / 90° octilinear Beck/metro schematic polyline between two points.
 * Always produces at most one clean diagonal bend (or dead-straight H/V/45° line).
 */
function computeOctilinearPoints(x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  if (adx < 0.5 || ady < 0.5 || Math.abs(adx - ady) < 0.5) {
    return [
      [x1, y1],
      [x2, y2],
    ];
  }
  if (adx > ady) {
    // Horizontal run + clean 45° diagonal into target
    const diag = ady;
    const midX = x2 - Math.sign(dx) * diag;
    return [
      [x1, y1],
      [midX, y1],
      [x2, y2],
    ];
  }
  // Vertical run + clean 45° diagonal into target
  const diag = adx;
  const midY = y2 - Math.sign(dy) * diag;
  return [
    [x1, y1],
    [x1, midY],
    [x2, y2],
  ];
}

function computeHierarchyArcPoints(x1, y1, x2, y2) {
  // Same-tier horizontal connections arch cleanly upward so bus ties never overlap
  if (Math.abs(y1 - y2) < 42) {
    const span = Math.abs(x2 - x1);
    const lift = Math.min(95, Math.max(16, span * 0.14));
    const mx = (x1 + x2) * 0.5;
    const cy = Math.min(y1, y2) - lift;
    const pts = [];
    const steps = 10;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const inv = 1 - t;
      pts.push([
        inv * inv * x1 + 2 * inv * t * mx + t * t * x2,
        inv * inv * y1 + 2 * inv * t * cy + t * t * y2,
      ]);
    }
    return pts;
  }
  // Inter-tier vertical step-up/step-down connection: clean orthogonal S-bend
  const midY = (y1 + y2) * 0.5;
  return [
    [x1, y1],
    [x1, midY],
    [x2, midY],
    [x2, y2],
  ];
}

function polylineLength(pts) {
  let len = 0;
  for (let i = 1; i < pts.length; i += 1) {
    len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  return len;
}

function samplePolylineAt(pts, dist) {
  let acc = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const segLen = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (acc + segLen >= dist && segLen > 1e-6) {
      const t = (dist - acc) / segLen;
      return {
        x: pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t,
        y: pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t,
        ang: Math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0]),
      };
    }
    acc += segLen;
  }
  const last = pts[pts.length - 1];
  const prev = pts[Math.max(0, pts.length - 2)];
  return { x: last[0], y: last[1], ang: Math.atan2(last[1] - prev[1], last[0] - prev[0]) };
}

function pointToPolylineDist(px, py, pts) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i += 1) {
    const ax = pts[i - 1][0];
    const ay = pts[i - 1][1];
    const bx = pts[i][0];
    const by = pts[i][1];
    const vx = bx - ax;
    const vy = by - ay;
    const v2 = vx * vx + vy * vy;
    const t = v2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / v2));
    const d = Math.hypot(px - (ax + vx * t), py - (ay + vy * t));
    if (d < best) best = d;
  }
  return best;
}

/**
 * Distribute items across [xStart, xEnd] sorted by desired parent alignment,
 * automatically staggering dense rows into 2-3 tidy vertical sub-rows inside
 * the band so narrow/aspect-fitted displays stay clean and readable!
 */
function distributeBandItems(items, xStart, xEnd, baseY, desiredFn, maxSubRows = 1, rowSpacing = 22) {
  if (!items.length) return;
  const sorted = [...items].sort((a, b) => desiredFn(a) - desiredFn(b));
  const span = Math.max(12, xEnd - xStart);
  const n = sorted.length;
  const rows = maxSubRows > 1 && n > Math.max(4, span / 16) ? Math.min(maxSubRows, Math.ceil(n / Math.max(4, span / 14))) : 1;

  for (let i = 0; i < n; i += 1) {
    const rowIdx = i % rows;
    const colIdx = Math.floor(i / rows);
    const colsInRow = Math.ceil((n - rowIdx) / rows);
    const frac = colsInRow <= 1 ? 0.5 : colIdx / (colsInRow - 1);
    const evenX = xStart + frac * span;
    const want = Math.max(xStart, Math.min(xEnd, desiredFn(sorted[i])));
    sorted[i].hx = want * 0.35 + evenX * 0.65;
    sorted[i].hy = baseY + (rowIdx - (rows - 1) * 0.5) * rowSpacing;
  }
}

/**
 * Claim the closest unoccupied integer grid cell to (prefCol, prefRow) using an outward spiral.
 */
function claimNearestGridCell(occupied, prefCol, prefRow) {
  const key = (c, r) => `${c},${r}`;
  if (!occupied.has(key(prefCol, prefRow))) {
    occupied.add(key(prefCol, prefRow));
    return [prefCol, prefRow];
  }
  for (let rad = 1; rad <= 16; rad += 1) {
    let best = null;
    let bestD = Infinity;
    for (let dc = -rad; dc <= rad; dc += 1) {
      for (let dr = -rad; dr <= rad; dr += 1) {
        if (Math.abs(dc) !== rad && Math.abs(dr) !== rad) continue;
        const c = prefCol + dc;
        const r = prefRow + dr;
        if (occupied.has(key(c, r))) continue;
        const d = dc * dc + dr * dr;
        if (d < bestD) {
          bestD = d;
          best = [c, r];
        }
      }
    }
    if (best) {
      occupied.add(key(best[0], best[1]));
      return best;
    }
  }
  occupied.add(key(prefCol, prefRow));
  return [prefCol, prefRow];
}

export function createSchematicController(containerEl, callbacks = {}) {
  const canvas = containerEl?.querySelector("#schematic-canvas");
  const tooltipEl = containerEl?.querySelector("#schematic-tooltip");
  const searchInput = containerEl?.querySelector("#schematic-search-input");
  const searchResultsEl = containerEl?.querySelector("#schematic-search-results");
  const modeGeoBtn = containerEl?.querySelector("#schematic-mode-geo");
  const modeHierBtn = containerEl?.querySelector("#schematic-mode-hierarchy");
  const zoomInBtn = containerEl?.querySelector("#schematic-zoom-in");
  const zoomOutBtn = containerEl?.querySelector("#schematic-zoom-out");
  const fitBtn = containerEl?.querySelector("#schematic-fit-btn");
  const toggleDistBtn = containerEl?.querySelector("#schematic-dist-btn");
  const toggleStationsBtn = containerEl?.querySelector("#schematic-stations-btn");
  const backToMapBtn = containerEl?.querySelector("#schematic-back-map-btn");
  const breadcrumbEl = containerEl?.querySelector("#schematic-breadcrumb");

  if (!canvas) {
    return {
      setVisible() {},
      setLayoutMode() {},
      getLayoutMode: () => "geo",
      setData() {},
      setSelection() {},
      focusSelection() {},
      isVisible: () => false,
    };
  }

  const ctx = canvas.getContext("2d");

  const st = {
    visible: false,
    layoutMode: "geo", // "geo" | "hierarchy"
    width: 1200,
    height: 800,
    dpr: Math.min(window.devicePixelRatio || 1, 2),
    camX: 700,
    camY: 1100,
    zoom: 0.42,
    targetCamX: 700,
    targetCamY: 1100,
    targetZoom: 0.42,
    animatingCamera: false,

    showDist: true,
    showStations: true,

    layoutBuilt: false,
    stationsBuilt: false,
    distBuilt: false,
    occupiedHalfGrid: new Set(),
    hierWorldW: 2400,
    hierWorldH: 1540,
    lastBuiltAspect: 0,

    sitesById: new Map(),
    siteList: [],
    edges: [],
    stationsById: new Map(),
    stationNodes: [],
    icNodes: [],
    gspToSiteId: new Map(),
    dnoLanes: [], // [{ id, short, dso, to, dsoColor, x0, x1 }]
    toSpans: [], // [{ to, label, short, color, x0, x1 }]
    dsoHeaderRects: [], // Screen-space hitboxes for clickable DSO region headers

    // Distribution tier nodes (855 BSPs + 2,956 Primaries)
    distNodes: [],
    distById: new Map(),
    bspsBySiteId: new Map(),
    primariesByBspId: new Map(),
    primariesBySiteId: new Map(),

    // Live telemetry
    corridorFlows: {},
    etysSiteFlows: {},
    gspDemand: {},
    interconnectors: [],
    liveStationsById: new Map(),

    // Selection & hover
    selection: null,
    selectedDnoId: null,
    hoveredNode: null,
    hoveredEdge: null,
    hoveredDnoId: null,

    // Dragging
    dragging: false,
    dragMoved: false,
    dragStartX: 0,
    dragStartY: 0,
    dragCamStartX: 0,
    dragCamStartY: 0,

    rafId: null,
    pulsePhase: 0,
  };

  const getNodeXY = (n) => (st.layoutMode === "hierarchy" ? [n.hx, n.hy] : [n.gx, n.gy]);
  const getEdgePts = (e) => (st.layoutMode === "hierarchy" ? e.hPts : e.gPts);
  const getEdgeLen = (e) => (st.layoutMode === "hierarchy" ? e.hLen : e.gLen);

  function getUsableViewportBox() {
    const isMobile = window.innerWidth <= 780;
    const panelEl = document.getElementById("panel");
    const panelCollapsed = panelEl?.classList.contains("collapsed");
    const padLeft = isMobile
      ? st.layoutMode === "hierarchy"
        ? 70
        : 10
      : (panelCollapsed ? 18 : 386) + (st.layoutMode === "hierarchy" ? 136 : 0);
    const padRight = isMobile ? 10 : 36;
    const padTop = isMobile ? (panelCollapsed ? 102 : Math.round(st.height * 0.44)) : 64;
    const padBottom = isMobile ? 158 : 104;
    return {
      padLeft,
      padRight,
      padTop,
      padBottom,
      availW: Math.max(180, st.width - padLeft - padRight),
      availH: Math.max(180, st.height - padTop - padBottom),
    };
  }

  function worldToScreen(wx, wy) {
    return [
      (wx - st.camX) * st.zoom + st.width * 0.5,
      (wy - st.camY) * st.zoom + st.height * 0.5,
    ];
  }

  function screenToWorld(sx, sy) {
    return [
      (sx - st.width * 0.5) / st.zoom + st.camX,
      (sy - st.height * 0.5) / st.zoom + st.camY,
    ];
  }

  function projectGeoLonLat(lon, lat) {
    const lonMin = -6.6;
    const lonMax = 2.0;
    const latMin = 49.9;
    const latMax = 60.4;
    const W = 1560;
    const H = 2280;
    return [
      120 + ((lon - lonMin) / (lonMax - lonMin)) * (W - 240),
      120 + ((latMax - lat) / (latMax - latMin)) * (H - 240),
    ];
  }

  function buildHierarchyCoordinates() {
    if (!st.siteList.length) return;

    // Fit the Hierarchy world rectangle cleanly to the display's usable aspect ratio!
    const box = getUsableViewportBox();
    const usableAspect = box.availW / Math.max(200, box.availH);
    const hierH = st.showDist ? 1540 : 880;
    // Match rectangle aspect ratio (clamped to keep 14 DNO lanes comfortable)
    const targetW = Math.round(Math.max(1680, Math.min(4400, hierH * usableAspect * 1.02)));
    st.hierWorldW = targetW;
    st.hierWorldH = hierH;
    st.lastBuiltAspect = usableAspect;

    const WORLD_X0 = 60;
    const WORLD_X1 = WORLD_X0 + targetW;
    const TOTAL_W = WORLD_X1 - WORLD_X0;

    // Proportional DNO column widths (with clean minimum width so every DNO header is legible)
    const dnoWeight = new Map();
    for (const d of DNO_ORDER) dnoWeight.set(d.id, 18);
    for (const s of st.siteList) {
      const did = dnoWeight.has(s.dno_id) ? s.dno_id : 12;
      dnoWeight.set(did, dnoWeight.get(did) + 2.2);
    }
    for (const dn of st.distNodes) {
      const did = dnoWeight.has(dn.dno_id) ? dn.dno_id : 12;
      dnoWeight.set(did, dnoWeight.get(did) + (dn.tier === "bsp" ? 1.1 : 0.28));
    }

    let sumW = 0;
    for (const v of dnoWeight.values()) sumW += v;

    st.dnoLanes = [];
    const laneByDno = new Map();
    let curX = WORLD_X0;
    for (const d of DNO_ORDER) {
      const w = (dnoWeight.get(d.id) / sumW) * TOTAL_W;
      const lane = {
        id: d.id,
        short: d.short,
        dso: d.dso,
        to: d.to,
        dsoColor: d.dsoColor,
        x0: curX,
        x1: curX + w,
      };
      st.dnoLanes.push(lane);
      laneByDno.set(d.id, lane);
      curX += w;
    }

    // Group contiguous DNO lanes into the 3 Transmission Owner (TO) spans: SHET | SPT | NGET
    st.toSpans = [];
    for (const lane of st.dnoLanes) {
      const last = st.toSpans[st.toSpans.length - 1];
      if (last && last.to === lane.to) {
        last.x1 = lane.x1;
      } else {
        const meta = TO_META[lane.to] || { label: lane.to, short: lane.to, color: "#38bdf8" };
        st.toSpans.push({ to: lane.to, ...meta, x0: lane.x0, x1: lane.x1 });
      }
    }

    // Group ETYS sites by DNO & voltage band (with 2-row micro-stagger if dense)
    const sitesByDnoBand = new Map();
    for (const s of st.siteList) {
      const did = laneByDno.has(s.dno_id) ? s.dno_id : 12;
      const bandY = s.max_kv >= 380 ? 365 : s.max_kv >= 250 ? 565 : 765;
      const key = `${did}|${bandY}`;
      if (!sitesByDnoBand.has(key)) sitesByDnoBand.set(key, []);
      sitesByDnoBand.get(key).push(s);
    }
    for (const [key, list] of sitesByDnoBand.entries()) {
      const [didStr, yStr] = key.split("|");
      const lane = laneByDno.get(Number(didStr));
      const bandY = Number(yStr);
      const pad = Math.min(12, (lane.x1 - lane.x0) * 0.06);
      distributeBandItems(
        list,
        lane.x0 + pad,
        lane.x1 - pad,
        bandY,
        (s) => {
          const frac = Math.max(0, Math.min(1, (s.gx - 120) / 1320));
          return lane.x0 + pad + frac * (lane.x1 - lane.x0 - 2 * pad);
        },
        2,
        24
      );
    }

    // Power stations on top Generation rail (y = 155, up to 2 micro-rows) directly above host busbar
    const stationsByDno = new Map();
    for (const sNode of st.stationNodes) {
      const did = laneByDno.has(sNode.host.dno_id) ? sNode.host.dno_id : 12;
      if (!stationsByDno.has(did)) stationsByDno.set(did, []);
      stationsByDno.get(did).push(sNode);
    }
    for (const [did, list] of stationsByDno.entries()) {
      const lane = laneByDno.get(did);
      const pad = 8;
      distributeBandItems(list, lane.x0 + pad, lane.x1 - pad, 155, (sNode) => sNode.host.hx, 2, 24);
    }

    // Cross-border Interconnectors pinned at top rail (y = 95) above their coastal host
    for (const ic of st.icNodes) {
      ic.hx = ic.host.hx + (ic.hOffset ?? (ic.dcol > 0 ? 12 : -12));
      ic.hy = 98;
      ic.hPts = computeHierarchyArcPoints(ic.hx, ic.hy, ic.host.hx, ic.host.hy);
    }

    // Distribution Tier 4 (132 kV BSPs), Tier 5 (66 kV), Tier 6 (33 kV) — staggered cleanly in band!
    const bspsByDno = new Map();
    const p66ByDno = new Map();
    const p33ByDno = new Map();
    for (const dn of st.distNodes) {
      const parentSite = dn.parentSiteId ? st.sitesById.get(dn.parentSiteId) : null;
      const did = laneByDno.has(dn.dno_id)
        ? dn.dno_id
        : parentSite && laneByDno.has(parentSite.dno_id)
          ? parentSite.dno_id
          : 12;
      if (dn.tier === "bsp") {
        if (!bspsByDno.has(did)) bspsByDno.set(did, []);
        bspsByDno.get(did).push(dn);
      } else if (dn.kv >= 60) {
        if (!p66ByDno.has(did)) p66ByDno.set(did, []);
        p66ByDno.get(did).push(dn);
      } else {
        if (!p33ByDno.has(did)) p33ByDno.set(did, []);
        p33ByDno.get(did).push(dn);
      }
    }

    for (const [did, list] of bspsByDno.entries()) {
      const lane = laneByDno.get(did);
      const pad = 7;
      distributeBandItems(
        list,
        lane.x0 + pad,
        lane.x1 - pad,
        1030,
        (dn) => {
          const ps = dn.parentSiteId ? st.sitesById.get(dn.parentSiteId) : null;
          return ps ? ps.hx : (lane.x0 + lane.x1) * 0.5;
        },
        3,
        22
      );
    }
    for (const [did, list] of p66ByDno.entries()) {
      const lane = laneByDno.get(did);
      const pad = 6;
      distributeBandItems(
        list,
        lane.x0 + pad,
        lane.x1 - pad,
        1225,
        (dn) => {
          const pb = dn.parentBspId != null ? st.distById.get(dn.parentBspId) : null;
          if (pb) return pb.hx;
          const ps = dn.parentSiteId ? st.sitesById.get(dn.parentSiteId) : null;
          return ps ? ps.hx : (lane.x0 + lane.x1) * 0.5;
        },
        2,
        20
      );
    }
    for (const [did, list] of p33ByDno.entries()) {
      const lane = laneByDno.get(did);
      const pad = 5;
      distributeBandItems(
        list,
        lane.x0 + pad,
        lane.x1 - pad,
        1425,
        (dn) => {
          const pb = dn.parentBspId != null ? st.distById.get(dn.parentBspId) : null;
          if (pb) return pb.hx;
          const ps = dn.parentSiteId ? st.sitesById.get(dn.parentSiteId) : null;
          return ps ? ps.hx : (lane.x0 + lane.x1) * 0.5;
        },
        4,
        19
      );
    }

    for (const e of st.edges) {
      e.hPts = computeHierarchyArcPoints(e.u.hx, e.u.hy, e.v.hx, e.v.hy);
      e.hLen = polylineLength(e.hPts);
    }
  }

  function buildDistributionNodes(primarySubsPayload) {
    const items = primarySubsPayload?.items;
    if (!Array.isArray(items) || !items.length || !st.siteList.length) return;

    st.distNodes = [];
    st.distById = new Map();
    st.bspsBySiteId = new Map();
    st.primariesByBspId = new Map();
    st.primariesBySiteId = new Map();

    // Reserve ETYS grid cells (on quarter-grid = 6 units) so Geo distribution nodes never overlap parent hubs
    const subOccupied = new Set();
    const SUB_G = GEO_GRID / 4; // 6-unit fine schematic grid
    for (const s of st.siteList) {
      const sc = Math.round(s.gx / SUB_G);
      const sr = Math.round(s.gy / SUB_G);
      for (let dc = -1; dc <= 1; dc += 1) {
        for (let dr = -1; dr <= 1; dr += 1) {
          subOccupied.add(`${sc + dc},${sr + dr}`);
        }
      }
    }

    for (const row of items) {
      const id = Number(row[0]);
      const name = String(row[1] || `Substation ${id}`);
      const tier = String(row[2] || "primary");
      const kv = Number(row[3] || 33);
      const vLabel = String(row[4] || `${kv} kV`);
      const gspId = row[6] || "";
      const dnoId = row[7] != null ? Number(row[7]) : 12;
      const lat = Number(row[8]);
      const lon = Number(row[9]);
      const parentBspId = row[11] != null ? Number(row[11]) : null;
      const [rawX, rawY] = projectGeoLonLat(lon, lat);
      const [gc, gr] = claimNearestGridCell(subOccupied, Math.round(rawX / SUB_G), Math.round(rawY / SUB_G));

      let parentSiteId = gspId && st.gspToSiteId.has(gspId) ? st.gspToSiteId.get(gspId) : null;
      if (!parentSiteId && gspId && st.sitesById.has(gspId)) parentSiteId = gspId;

      const dn = {
        id,
        name,
        tier,
        kv,
        v_label: vLabel,
        gsp_id: gspId,
        dno_id: dnoId,
        parentSiteId,
        parentBspId,
        gx: gc * SUB_G,
        gy: gr * SUB_G,
        hx: gc * SUB_G,
        hy: tier === "bsp" ? 1030 : kv >= 60 ? 1225 : 1425,
      };
      st.distNodes.push(dn);
      st.distById.set(id, dn);
    }

    for (const dn of st.distNodes) {
      if (dn.tier === "bsp") {
        if (dn.parentSiteId) {
          if (!st.bspsBySiteId.has(dn.parentSiteId)) st.bspsBySiteId.set(dn.parentSiteId, []);
          st.bspsBySiteId.get(dn.parentSiteId).push(dn);
        }
      } else {
        const pb = dn.parentBspId != null ? st.distById.get(dn.parentBspId) : null;
        if (pb) {
          if (pb.parentSiteId) dn.parentSiteId = pb.parentSiteId;
          if (!st.primariesByBspId.has(pb.id)) st.primariesByBspId.set(pb.id, []);
          st.primariesByBspId.get(pb.id).push(dn);
        } else if (dn.parentSiteId) {
          if (!st.primariesBySiteId.has(dn.parentSiteId)) st.primariesBySiteId.set(dn.parentSiteId, []);
          st.primariesBySiteId.get(dn.parentSiteId).push(dn);
        }
      }
    }

    st.distBuilt = true;
    buildHierarchyCoordinates();
  }

  function buildLayout(etysSites, flowModel, gspsList, staticStations, spursGeoJson, primarySubsPayload) {
    if (!Array.isArray(etysSites) || !etysSites.length) return;

    st.sitesById = new Map();
    st.siteList = [];
    st.edges = [];
    st.gspToSiteId = new Map();

    for (const g of gspsList || []) {
      if (g?.id && g?.etys_site_id) {
        st.gspToSiteId.set(g.id, g.etys_site_id);
      }
    }

    for (const s of etysSites) {
      const lon = Number(s.lon);
      const lat = Number(s.lat);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      const [ax, ay] = projectGeoLonLat(lon, lat);
      const node = {
        id: s.id,
        name: s.name || s.id,
        max_kv: Number(s.max_kv || 132),
        is_gsp: Boolean(s.is_gsp),
        gsp_ids: Array.isArray(s.gsp_ids) ? s.gsp_ids : [],
        dno_id: s.dno_region_id != null ? Number(s.dno_region_id) : 12,
        circuits: Array.isArray(s.circuits) ? s.circuits : [],
        anchorX: ax,
        anchorY: ay,
        gx: ax,
        gy: ay,
        hx: ax,
        hy: 365,
        stations: [],
      };
      st.sitesById.set(s.id, node);
      st.siteList.push(node);
    }

    // 1. Geo Schematic: gentle repulsion followed by STRICT integer grid-cell quantization!
    //    Higher-voltage 400 kV hubs claim their ideal grid cells first so backbone spines stay straight.
    const n = st.siteList.length;
    const minSep = GEO_GRID * 1.1;
    const minSepSq = minSep * minSep;
    for (let iter = 0; iter < 26; iter += 1) {
      const fx = new Float64Array(n);
      const fy = new Float64Array(n);
      for (let i = 0; i < n; i += 1) {
        const a = st.siteList[i];
        fx[i] += (a.anchorX - a.gx) * 0.09;
        fy[i] += (a.anchorY - a.gy) * 0.09;
        for (let j = i + 1; j < n; j += 1) {
          const b = st.siteList[j];
          const dx = b.gx - a.gx;
          const dy = b.gy - a.gy;
          const d2 = dx * dx + dy * dy;
          if (d2 < minSepSq && d2 > 0.001) {
            const d = Math.sqrt(d2);
            const push = ((minSep - d) / d) * 0.45;
            fx[i] -= dx * push;
            fy[i] -= dy * push;
            fx[j] += dx * push;
            fy[j] += dy * push;
          }
        }
      }
      for (let i = 0; i < n; i += 1) {
        st.siteList[i].gx += Math.max(-12, Math.min(12, fx[i]));
        st.siteList[i].gy += Math.max(-12, Math.min(12, fy[i]));
      }
    }

    const occupiedGeoGrid = new Set();
    const sortedForGrid = [...st.siteList].sort(
      (a, b) => b.max_kv - a.max_kv || b.circuits.length - a.circuits.length
    );
    for (const s of sortedForGrid) {
      const prefCol = Math.round(s.gx / GEO_GRID);
      const prefRow = Math.round(s.gy / GEO_GRID);
      const [col, row] = claimNearestGridCell(occupiedGeoGrid, prefCol, prefRow);
      s.gcol = col;
      s.grow = row;
      s.gx = col * GEO_GRID;
      s.gy = row * GEO_GRID;
    }

    // 2. Deduplicated transmission circuits routed strictly on 0°/45°/90° octilinear paths
    const seenEdges = new Set();
    for (const s of st.siteList) {
      for (const c of s.circuits) {
        const eid = Number(c.edge_id);
        if (seenEdges.has(eid)) continue;
        const peer = st.sitesById.get(c.peer_site_id);
        if (!peer) continue;
        seenEdges.add(eid);
        const sign = Number(c.sign || 1);
        const uNode = sign >= 0 ? s : peer;
        const vNode = sign >= 0 ? peer : s;
        const gPts = computeOctilinearPoints(uNode.gx, uNode.gy, vNode.gx, vNode.gy);
        st.edges.push({
          edge_id: eid,
          u: uNode,
          v: vNode,
          kv: Number(c.kv || 400),
          hvdc: Boolean(c.hvdc),
          circuits: Number(c.circuits || 1),
          cap_mw: Number(c.cap_mw || 1800),
          name: `${uNode.name} – ${vNode.name}`,
          gPts,
          gLen: polylineLength(gPts),
          hPts: gPts,
          hLen: polylineLength(gPts),
        });
      }
    }

    // 3. Conflict-free half-grid satellite placement for Power Stations (never collides with busbars!)
    st.occupiedHalfGrid = new Set();
    for (const s of st.siteList) {
      st.occupiedHalfGrid.add(`${s.gcol * 2},${s.grow * 2}`);
    }
    buildStationNodes(staticStations, spursGeoJson, flowModel);

    // 4. All 10 Interconnectors resolved directly from flow_model.json `ic_bus` (fallback to hint)
    st.icNodes = [];
    const fmIcBus = flowModel?.ic_bus || {};
    const fmBuses = flowModel?.buses || [];
    for (const [code, hint] of Object.entries(IC_LAYOUT_HINTS)) {
      let hostSiteId = null;
      if (fmIcBus[code] != null) {
        const b = fmBuses[fmIcBus[code]];
        if (b && b[4] && st.sitesById.has(b[4])) hostSiteId = b[4];
      }
      const host = st.sitesById.get(hostSiteId || hint.site);
      if (!host) continue;
      const [icCol, icRow] = claimNearestGridCell(
        occupiedGeoGrid,
        host.gcol + hint.dcol,
        host.grow + hint.drow
      );
      const gx = icCol * GEO_GRID;
      const gy = icRow * GEO_GRID;
      st.icNodes.push({
        code,
        label: hint.label,
        host,
        dcol: hint.dcol,
        hOffset: hint.hOffset,
        gx,
        gy,
        hx: host.hx,
        hy: 98,
        gPts: computeOctilinearPoints(gx, gy, host.gx, host.gy),
        hPts: computeHierarchyArcPoints(host.hx, 98, host.hx, host.hy),
      });
    }

    st.layoutBuilt = true;
    if (primarySubsPayload) {
      buildDistributionNodes(primarySubsPayload);
    } else {
      buildHierarchyCoordinates();
    }
    fitWholeNetwork(false);
  }

  function buildStationNodes(staticStations, spursGeoJson, flowModel) {
    const stationsMap = staticStations?.stations || {};
    const stationEntries = Object.entries(stationsMap);
    if (!stationEntries.length) {
      st.stationNodes = [];
      st.stationsById = new Map();
      st.stationsBuilt = false;
      return;
    }

    const HALF_G = GEO_GRID / 2;
    const occupiedHalfGrid = new Set();
    for (const s of st.siteList) {
      s.stations = [];
      occupiedHalfGrid.add(`${s.gcol * 2},${s.grow * 2}`);
    }
    st.occupiedHalfGrid = occupiedHalfGrid;

    st.stationNodes = [];
    st.stationsById = new Map();
    const spurTargetByStation = new Map();
    for (const f of spursGeoJson?.features || []) {
      const p = f?.properties;
      if (p?.station_id && p?.target_id) {
        spurTargetByStation.set(p.station_id, p);
      }
    }
    const fmStationBus = flowModel?.station_bus || {};
    const fmBuses = flowModel?.buses || [];

    for (const [sid, sRec] of stationEntries) {
      let hostSiteId = null;
      const sp = spurTargetByStation.get(sid);
      if (sp?.target_id) {
        if (st.sitesById.has(sp.target_id)) hostSiteId = sp.target_id;
        else if (st.gspToSiteId.has(sp.target_id)) hostSiteId = st.gspToSiteId.get(sp.target_id);
      }
      if (!hostSiteId && fmStationBus[sid] != null) {
        const b = fmBuses[fmStationBus[sid]];
        if (b && b[4] && st.sitesById.has(b[4])) hostSiteId = b[4];
      }
      if (!hostSiteId) continue;
      const host = st.sitesById.get(hostSiteId);
      if (!host) continue;

      const [trueX, trueY] = projectGeoLonLat(Number(sRec.lon), Number(sRec.lat));
      const ddx = trueX - host.anchorX;
      const ddy = trueY - host.anchorY;
      const stepC = Math.abs(ddx) > 4 ? Math.sign(ddx) : 1;
      const stepR = Math.abs(ddy) > 4 ? Math.sign(ddy) : -1;
      const [hc, hr] = claimNearestGridCell(
        occupiedHalfGrid,
        host.gcol * 2 + stepC,
        host.grow * 2 + stepR
      );

      const sNode = {
        id: sid,
        name: sRec.name || sid,
        fuel: String(sRec.fuel || "OTHER").toUpperCase(),
        capacity_mw: Number(sRec.capacity_mw || 0),
        hostSiteId,
        host,
        gx: hc * HALF_G,
        gy: hr * HALF_G,
        hx: host.hx,
        hy: 155,
      };
      host.stations.push(sNode);
      st.stationNodes.push(sNode);
      st.stationsById.set(sid, sNode);
    }
    st.stationsBuilt = st.stationNodes.length > 0;
  }

  function fitWholeNetwork(animate = true) {
    if (!st.siteList.length) return;
    const box = getUsableViewportBox();

    if (st.layoutMode === "hierarchy") {
      // Rebuild hierarchy rectangle if display aspect ratio changed significantly
      const curAspect = box.availW / Math.max(200, box.availH);
      if (Math.abs(curAspect - st.lastBuiltAspect) / Math.max(0.1, st.lastBuiltAspect) > 0.09) {
        buildHierarchyCoordinates();
      }
      const minX = 40;
      const maxX = 80 + st.hierWorldW;
      const minY = 20;
      const maxY = st.showDist ? 1515 : 855;
      const spanX = maxX - minX;
      const spanY = maxY - minY;
      const z = Math.max(0.14, Math.min(2.2, Math.min(box.availW / spanX, box.availH / spanY)));
      // Center cleanly inside the usable viewport rectangle
      const targetScreenCx = box.padLeft + box.availW * 0.5;
      const targetScreenCy = box.padTop + box.availH * 0.5;
      const cx = (minX + maxX) * 0.5 - (targetScreenCx - st.width * 0.5) / z;
      const cy = (minY + maxY) * 0.5 - (targetScreenCy - st.height * 0.5) / z;
      if (animate) {
        st.targetCamX = cx;
        st.targetCamY = cy;
        st.targetZoom = z;
        st.animatingCamera = true;
      } else {
        st.camX = st.targetCamX = cx;
        st.camY = st.targetCamY = cy;
        st.zoom = st.targetZoom = z;
        st.animatingCamera = false;
      }
      return;
    }

    // Geo Schematic fit
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const s of st.siteList) {
      if (s.gx < minX) minX = s.gx;
      if (s.gx > maxX) maxX = s.gx;
      if (s.gy < minY) minY = s.gy;
      if (s.gy > maxY) maxY = s.gy;
    }
    const spanX = Math.max(200, maxX - minX + 140);
    const spanY = Math.max(200, maxY - minY + 120);
    const z = Math.max(0.16, Math.min(1.6, Math.min(box.availW / spanX, box.availH / spanY)));
    const targetScreenCx = box.padLeft + box.availW * 0.5;
    const targetScreenCy = box.padTop + box.availH * 0.5;
    const cx = (minX + maxX) * 0.5 - (targetScreenCx - st.width * 0.5) / z;
    const cy = (minY + maxY) * 0.5 - (targetScreenCy - st.height * 0.5) / z;
    if (animate) {
      st.targetCamX = cx;
      st.targetCamY = cy;
      st.targetZoom = z;
      st.animatingCamera = true;
    } else {
      st.camX = st.targetCamX = cx;
      st.camY = st.targetCamY = cy;
      st.zoom = st.targetZoom = z;
      st.animatingCamera = false;
    }
  }

  function focusWorldPoint(wx, wy, targetZoom = 1.35) {
    const box = getUsableViewportBox();
    const targetScreenCx = box.padLeft + box.availW * 0.5;
    const targetScreenCy = box.padTop + box.availH * 0.5;
    st.targetZoom = Math.max(st.zoom, targetZoom);
    st.targetCamX = wx - (targetScreenCx - st.width * 0.5) / st.targetZoom;
    st.targetCamY = wy - (targetScreenCy - st.height * 0.5) / st.targetZoom;
    st.animatingCamera = true;
  }

  function resize(allowRefit = true) {
    const rect = containerEl.getBoundingClientRect();
    st.width = Math.max(300, rect.width || window.innerWidth);
    st.height = Math.max(300, rect.height || window.innerHeight);
    st.dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(st.width * st.dpr);
    canvas.height = Math.round(st.height * st.dpr);
    canvas.style.width = `${st.width}px`;
    canvas.style.height = `${st.height}px`;
    const searchFocused = searchInput && document.activeElement === searchInput;
    if (allowRefit && st.layoutBuilt && st.layoutMode === "hierarchy" && !st.selection && !searchFocused) {
      fitWholeNetwork(false);
    }
  }

  function updateBreadcrumb() {
    if (!breadcrumbEl) return;
    if (st.selectedDnoId != null) {
      const lane = st.dnoLanes.find((l) => l.id === st.selectedDnoId);
      if (lane) {
        const toLbl = TO_META[lane.to]?.short || lane.to;
        breadcrumbEl.textContent = `DSO Region: ${lane.short} (${lane.dso}) · Transmission Owner: ${toLbl}`;
        return;
      }
    }
    if (!st.selection) {
      const compact = window.innerWidth <= 780;
      breadcrumbEl.textContent =
        st.layoutMode === "hierarchy"
          ? compact
            ? "Voltage Hierarchy · 33 kV → 400 kV → Gen"
            : "Voltage Hierarchy (33 kV → 400 kV → Gen) · 3 TOs · 14 DSOs · Click any node or DSO header"
          : compact
            ? "GB Geo Schematic · 0°/45°/90° · Tap any node"
            : "GB Beck/Metro Geo Schematic · Grid-Snapped 0°/45°/90° · Click any node to trace";
      return;
    }
    breadcrumbEl.textContent = st.selection.chainText || st.selection.label || "Selected node";
  }

  function drawHierarchyBackdrop(pal, w, h) {
    st.dsoHeaderRects = [];

    // 1. Horizontal Voltage Tier Bands
    for (let i = 0; i < HIERARCHY_BANDS.length; i += 1) {
      const band = HIERARCHY_BANDS[i];
      if (!st.showDist && (band.id === "bsp" || band.id === "kv66" || band.id === "kv33")) continue;
      const [, sy] = worldToScreen(0, band.y);
      const bandH = band.halfH * 2 * st.zoom;
      if (i % 2 === 0) {
        ctx.fillStyle = pal.bandTint;
        ctx.fillRect(0, sy - bandH * 0.5, w, bandH);
      }
      ctx.beginPath();
      ctx.strokeStyle = pal[band.colorKey] || pal.gridMajor;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 6]);
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;

    // 2. Vertical DNO Region Columns + Subtle Highlight for Selected/Hovered DNO
    const [, divSy] = worldToScreen(0, HIER_TX_DSO_DIVIDER_Y);
    const [, topBannerSy] = worldToScreen(0, HIER_TO_HEADER_Y);

    for (const lane of st.dnoLanes) {
      const [sx0] = worldToScreen(lane.x0, 0);
      const [sx1] = worldToScreen(lane.x1, 0);
      if (sx1 < -20 || sx0 > w + 20) continue;

      const laneCol = pal.dsoColors?.[lane.dso] || lane.dsoColor;
      const isSelDno = st.selectedDnoId === lane.id;
      const isHovDno = st.hoveredDnoId === lane.id;
      if (isSelDno || isHovDno) {
        ctx.fillStyle = laneCol;
        ctx.globalAlpha = isSelDno ? 0.085 : 0.045;
        ctx.fillRect(sx0, 0, sx1 - sx0, h);
        ctx.globalAlpha = 1;
      }

      ctx.beginPath();
      ctx.strokeStyle = isSelDno ? laneCol : pal.grid;
      ctx.globalAlpha = isSelDno ? 0.55 : 0.9;
      ctx.lineWidth = isSelDno ? 1.5 : 1;
      ctx.moveTo(sx0, 0);
      ctx.lineTo(sx0, h);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 3. Top Transmission Owner (TO) Region Banners: SSEN Tx | SP Tx | NGET
    const isMobile = window.innerWidth <= 780;
    const toBannerH = isMobile ? 19 : 22;
    const toMinY = isMobile ? 104 : 58;
    const toY = Math.max(toMinY, Math.min(h - 150, topBannerSy));
    for (const span of st.toSpans) {
      const [sx0] = worldToScreen(span.x0, 0);
      const [sx1] = worldToScreen(span.x1, 0);
      if (sx1 < -10 || sx0 > w + 10) continue;
      const bw = Math.max(10, sx1 - sx0 - 4);
      const spanCol = pal.toColors?.[span.to] || pal.kv400;
      ctx.save();
      ctx.fillStyle = pal.axisBg;
      ctx.strokeStyle = spanCol;
      ctx.lineWidth = 1.4;
      ctx.fillRect(sx0 + 2, toY - toBannerH * 0.5, bw, toBannerH);
      ctx.strokeRect(sx0 + 2, toY - toBannerH * 0.5, bw, toBannerH);
      ctx.fillStyle = spanCol;
      ctx.fillRect(sx0 + 2, toY - toBannerH * 0.5, bw, 3);

      ctx.font = `700 ${isMobile ? "9px" : "10px"} ${pal.fontHead}`;
      ctx.fillStyle = spanCol;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const labelTxt = bw > 220 ? span.label : bw > 70 ? span.short : span.short.split(" ")[0];
      ctx.fillText(fmtThemeLabel(labelTxt, pal), sx0 + 2 + bw * 0.5, toY + 1);
      ctx.restore();
    }

    // 4. Transmission -> Distribution Governance Divider & 14 Clickable DSO Region Headers
    if (st.showDist && divSy > (isMobile ? 96 : 70) && divSy < h - (isMobile ? 105 : 90)) {
      ctx.beginPath();
      ctx.strokeStyle = pal.gsp;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([8, 5]);
      ctx.moveTo(0, divSy);
      ctx.lineTo(w, divSy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;

      const pillH = isMobile ? 22 : 26;
      for (const lane of st.dnoLanes) {
        const [sx0] = worldToScreen(lane.x0, 0);
        const [sx1] = worldToScreen(lane.x1, 0);
        if (sx1 < -10 || sx0 > w + 10) continue;
        const bw = Math.max(8, sx1 - sx0 - 4);
        const rx = sx0 + 2;
        const ry = divSy - pillH * 0.5;
        st.dsoHeaderRects.push({ id: lane.id, x: rx, y: ry, w: bw, h: pillH, lane });

        const laneCol = pal.dsoColors?.[lane.dso] || lane.dsoColor;
        const isSel = st.selectedDnoId === lane.id;
        const isHov = st.hoveredDnoId === lane.id;
        ctx.save();
        ctx.fillStyle = isSel ? laneCol : pal.axisBg;
        ctx.strokeStyle = laneCol;
        ctx.lineWidth = isSel || isHov ? 1.8 : 1.1;
        ctx.fillRect(rx, ry, bw, pillH);
        ctx.strokeRect(rx, ry, bw, pillH);

        if (!isSel) {
          ctx.fillStyle = laneCol;
          ctx.fillRect(rx, ry, bw, 3);
        }

        if (bw >= 28) {
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = isSel ? "#060b12" : pal.text;
          ctx.font = `700 ${bw >= 72 ? "9.5px" : "8px"} ${pal.fontHead}`;
          const rawTitle = bw >= 86 ? lane.short : bw >= 50 ? lane.short.slice(0, 8) : lane.dso;
          ctx.fillText(fmtThemeLabel(rawTitle, pal), rx + bw * 0.5, ry + (bw >= 50 ? (isMobile ? 8 : 10) : pillH * 0.5 + 1));
          if (bw >= 50) {
            ctx.fillStyle = isSel ? "#060b12" : laneCol;
            ctx.font = `600 8px ${pal.fontMono}`;
            ctx.fillText(fmtThemeLabel(lane.dso, pal), rx + bw * 0.5, ry + (isMobile ? 17 : 20));
          }
        }
        ctx.restore();
      }
    }
  }

  function drawStickyVoltageAxis(pal, h) {
    const isMobile = window.innerWidth <= 780;
    const panelEl = document.getElementById("panel");
    const panelCollapsed = panelEl?.classList.contains("collapsed");
    const axisX = !isMobile && !panelCollapsed ? 388 : isMobile ? 6 : 10;
    const pillW = isMobile ? 58 : 128;
    const pillH = isMobile ? 20 : 28;
    const minSy = isMobile ? 96 : 54;
    const maxSy = h - (isMobile ? 116 : 98);

    for (const band of HIERARCHY_BANDS) {
      if (!st.showDist && (band.id === "bsp" || band.id === "kv66" || band.id === "kv33")) continue;
      const [, sy] = worldToScreen(0, band.y);
      if (sy < minSy || sy > maxSy) continue;
      const col = pal[band.colorKey] || pal.kv400;

      ctx.save();
      ctx.fillStyle = pal.axisBg;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.25;
      ctx.fillRect(axisX, sy - pillH * 0.5, pillW, pillH);
      ctx.strokeRect(axisX, sy - pillH * 0.5, pillW, pillH);

      ctx.fillStyle = col;
      ctx.fillRect(axisX, sy - pillH * 0.5, isMobile ? 3 : 4, pillH);

      ctx.fillStyle = col;
      ctx.font = `700 ${isMobile ? "8.5px" : "9.5px"} ${pal.fontHead}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      if (isMobile) {
        ctx.fillText(fmtThemeLabel(band.mobileLabel || band.label, pal), axisX + 6, sy + 0.5);
      } else {
        ctx.fillText(fmtThemeLabel(band.label, pal), axisX + 8, sy - 4.5);
        ctx.fillStyle = pal.textMuted;
        ctx.font = `500 8px ${pal.fontMono}`;
        ctx.fillText(fmtThemeLabel(band.sub, pal), axisX + 8, sy + 6.5);
      }
      ctx.restore();
    }
  }

  function drawFrame() {
    if (!st.visible || document.hidden) {
      st.rafId = null;
      return;
    }
    if (st.animatingCamera) {
      st.camX += (st.targetCamX - st.camX) * 0.16;
      st.camY += (st.targetCamY - st.camY) * 0.16;
      st.zoom += (st.targetZoom - st.zoom) * 0.16;
      if (
        Math.abs(st.targetCamX - st.camX) < 0.4 &&
        Math.abs(st.targetCamY - st.camY) < 0.4 &&
        Math.abs(st.targetZoom - st.zoom) < 0.004
      ) {
        st.camX = st.targetCamX;
        st.camY = st.targetCamY;
        st.zoom = st.targetZoom;
        st.animatingCamera = false;
      }
    }

    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!reducedMotion) {
      st.pulsePhase = (st.pulsePhase + 0.45) % 10000;
    }
    const pal = getThemePalette();
    const w = st.width;
    const h = st.height;
    const isHier = st.layoutMode === "hierarchy";

    // Screen-space label collision boxes so NO two labels ever overlap!
    const placedLabels = [];
    function tryDrawLabel(text, x, y, font, color, align = "center", baseline = "bottom", force = false) {
      ctx.font = font;
      const tw = ctx.measureText(text).width + 6;
      const th = 12;
      const bx = align === "center" ? x - tw * 0.5 : align === "right" ? x - tw : x;
      const by = baseline === "bottom" ? y - th : baseline === "top" ? y : y - th * 0.5;
      if (!force) {
        for (let i = 0; i < placedLabels.length; i += 1) {
          const b = placedLabels[i];
          if (bx < b[2] && bx + tw > b[0] && by < b[3] && by + th > b[1]) {
            return false;
          }
        }
      }
      placedLabels.push([bx, by, bx + tw, by + th]);
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.textBaseline = baseline;
      ctx.fillText(text, x, y);
      return true;
    }

    ctx.save();
    ctx.scale(st.dpr, st.dpr);

    // 1. Background & Blueprint Grid / Hierarchy Bands
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);

    // Draw crisp engineering blueprint grid (minor + major lines) in both Geo and Hierarchy views
    const stepWorld = st.zoom < 0.45 ? GEO_GRID * 4 : st.zoom < 1.0 ? GEO_GRID * 2 : GEO_GRID;
    const gridPx = Math.max(12, stepWorld * st.zoom);
    const majorPx = gridPx * 4;
    const offX = ((-st.camX * st.zoom + w * 0.5) % gridPx + gridPx) % gridPx;
    const offY = ((-st.camY * st.zoom + h * 0.5) % gridPx + gridPx) % gridPx;
    ctx.beginPath();
    ctx.strokeStyle = pal.grid;
    ctx.globalAlpha = isHier ? 0.55 : 1;
    ctx.lineWidth = 1;
    for (let x = offX; x < w; x += gridPx) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = offY; y < h; y += gridPx) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();

    if (!isHier) {
      const majOffX = ((-st.camX * st.zoom + w * 0.5) % majorPx + majorPx) % majorPx;
      const majOffY = ((-st.camY * st.zoom + h * 0.5) % majorPx + majorPx) % majorPx;
      ctx.beginPath();
      ctx.strokeStyle = pal.gridMajor;
      ctx.lineWidth = 1;
      for (let x = majOffX; x < w; x += majorPx) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
      }
      for (let y = majOffY; y < h; y += majorPx) {
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    if (isHier) {
      drawHierarchyBackdrop(pal, w, h);
    }

    // Active selection / DNO highlighting state
    const selSiteId = st.selection?.siteId || null;
    const selStationId = st.selection?.kind === "station" ? st.selection.id : null;
    const selDistId = st.selection?.kind === "primary" ? Number(st.selection.id) : null;
    const selDistNode = selDistId != null ? st.distById.get(selDistId) || null : null;
    const selDnoId = st.selectedDnoId;
    const hasSel = Boolean(selSiteId || selDistNode || selDnoId != null);

    const connectedSiteIds = new Set();
    const highlightedDistIds = new Set();
    if (selSiteId) connectedSiteIds.add(selSiteId);

    if (selDnoId != null) {
      for (const s of st.siteList) {
        if (s.dno_id === selDnoId) connectedSiteIds.add(s.id);
      }
      for (const dn of st.distNodes) {
        if (dn.dno_id === selDnoId) highlightedDistIds.add(dn.id);
      }
    } else if (selDistNode) {
      highlightedDistIds.add(selDistNode.id);
      if (selDistNode.parentBspId != null) highlightedDistIds.add(selDistNode.parentBspId);
      if (selDistNode.tier === "bsp") {
        for (const ch of st.primariesByBspId.get(selDistNode.id) || []) {
          highlightedDistIds.add(ch.id);
        }
      }
    } else if (selSiteId) {
      for (const bsp of st.bspsBySiteId.get(selSiteId) || []) {
        highlightedDistIds.add(bsp.id);
        for (const ch of st.primariesByBspId.get(bsp.id) || []) {
          highlightedDistIds.add(ch.id);
        }
      }
      for (const ch of st.primariesBySiteId.get(selSiteId) || []) {
        highlightedDistIds.add(ch.id);
      }
    }

    const selEdgeDir = new Map();
    if (selSiteId) {
      for (const e of st.edges) {
        if (e.u.id === selSiteId || e.v.id === selSiteId) {
          const rawMw = Number(st.corridorFlows[String(e.edge_id)] || 0);
          const isLeaving = (e.u.id === selSiteId && rawMw > 0.5) || (e.v.id === selSiteId && rawMw < -0.5);
          const isArriving = (e.v.id === selSiteId && rawMw > 0.5) || (e.u.id === selSiteId && rawMw < -0.5);
          selEdgeDir.set(e.edge_id, isArriving ? "in" : isLeaving ? "out" : "idle");
          connectedSiteIds.add(e.u.id);
          connectedSiteIds.add(e.v.id);
        }
      }
    } else if (selDnoId != null) {
      for (const e of st.edges) {
        if (e.u.dno_id === selDnoId || e.v.dno_id === selDnoId) {
          selEdgeDir.set(e.edge_id, e.u.dno_id === selDnoId && e.v.dno_id === selDnoId ? "in" : "out");
        }
      }
    }

    // 2. Distribution Step-Down Links (Strict octilinear in Geo, orthogonal drop + live pulses in Hierarchy)
    if (st.showDist && st.distNodes.length) {
      let distIdx = 0;
      for (const dn of st.distNodes) {
        distIdx += 1;
        const isHi = highlightedDistIds.has(dn.id);
        if (!isHi && !isHier && st.zoom < 1.15) continue;

        const parentNode =
          dn.tier === "primary" && dn.parentBspId != null
            ? st.distById.get(dn.parentBspId)
            : dn.parentSiteId
              ? st.sitesById.get(dn.parentSiteId)
              : null;
        if (!parentNode) continue;

        const [x1, y1] = getNodeXY(parentNode);
        const [x2, y2] = getNodeXY(dn);
        const [sx1, sy1] = worldToScreen(x1, y1);
        const [sx2, sy2] = worldToScreen(x2, y2);
        if (Math.max(sx1, sx2) < -20 || Math.min(sx1, sx2) > w + 20) continue;

        const isUpToSel =
          selDistNode && (dn.id === selDistNode.id || selDistNode.parentBspId === dn.id);
        const col = isHi
          ? selDnoId != null
            ? dn.tier === "bsp"
              ? pal.kv132
              : pal.kv33
            : isUpToSel
              ? pal.inflow
              : pal.outflow
          : dn.tier === "bsp"
            ? pal.kv132
            : dn.kv >= 60
              ? pal.kv66
              : pal.kv33;
        const baseAlpha = dn.tier === "bsp" ? 0.42 : dn.kv >= 60 ? 0.32 : 0.24;
        ctx.globalAlpha = hasSel ? (isHi ? (selDnoId != null ? 0.7 : 0.95) : 0.05) : baseAlpha;
        ctx.strokeStyle = col;
        ctx.lineWidth = isHi && selDnoId == null ? 2.3 : dn.tier === "bsp" ? 1.25 : 1.0;
        ctx.beginPath();
        let segPts = null;
        if (isHier) {
          const midY = (sy1 + sy2) * 0.5;
          ctx.moveTo(sx1, sy1);
          ctx.lineTo(sx1, midY);
          ctx.lineTo(sx2, midY);
          ctx.lineTo(sx2, sy2);
          segPts = [
            [sx1, sy1],
            [sx1, midY],
            [sx2, midY],
            [sx2, sy2],
          ];
        } else {
          // Strict 0°/45°/90° octilinear feeder leg in Geo Schematic
          const pts = computeOctilinearPoints(x1, y1, x2, y2);
          segPts = [];
          for (let k = 0; k < pts.length; k += 1) {
            const [px, py] = worldToScreen(pts[k][0], pts[k][1]);
            segPts.push([px, py]);
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
        }
        ctx.stroke();

        // Live downward step-down flow pulses on distribution feeders in Hierarchy (or highlighted in Geo)
        const shouldPulse =
          segPts &&
          (!hasSel || isHi) &&
          (isHi ||
            (isHier && (dn.tier === "bsp" || dn.kv >= 60 || st.zoom >= 0.65 || distIdx % 3 === 0)));
        if (shouldPulse) {
          const pLen = polylineLength(segPts);
          if (pLen > 12) {
            const speed = dn.tier === "bsp" ? 0.7 : dn.kv >= 60 ? 0.55 : 0.45;
            const dPos = ((st.pulsePhase * speed * 1.4 + (dn.id * 17) % 100) % pLen);
            const pt = samplePolylineAt(segPts, dPos);
            ctx.globalAlpha = isHi ? 0.96 : dn.tier === "bsp" ? 0.72 : 0.52;
            ctx.fillStyle = isHi ? "#ffffff" : col;
            const pr = isHi ? 2.6 : dn.tier === "bsp" ? 1.9 : 1.5;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, pr, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }

    // 3. ETYS Transmission Circuits
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const e of st.edges) {
      const rawMw = Number(st.corridorFlows[String(e.edge_id)] || 0);
      const absMw = Math.abs(rawMw);
      const isSelEdge = selEdgeDir.has(e.edge_id);
      const isHoverEdge = st.hoveredEdge === e;

      let strokeColor = e.hvdc
        ? pal.hvdc
        : e.kv >= 380
          ? pal.kv400
          : e.kv >= 250
            ? pal.kv275
            : pal.kv132;
      if (isSelEdge && selDnoId == null) {
        const dir = selEdgeDir.get(e.edge_id);
        strokeColor = dir === "in" ? pal.inflow : dir === "out" ? pal.outflow : pal.textMuted;
      }

      const pts = getEdgePts(e);
      const eLen = getEdgeLen(e);
      const baseWidth = e.hvdc ? 2.7 : e.kv >= 380 ? 2.2 : e.kv >= 250 ? 1.7 : 1.35;
      const lineW =
        (isSelEdge ? baseWidth + 1.5 : isHoverEdge ? baseWidth + 1.1 : baseWidth) *
        Math.min(1.5, Math.max(0.85, st.zoom * 0.98));
      const alpha = hasSel
        ? isSelEdge
          ? 0.96
          : 0.1
        : e.hvdc
          ? 0.92
          : e.kv >= 380
            ? isHier
              ? 0.68
              : 0.8
            : e.kv >= 250
              ? isHier
                ? 0.6
                : 0.66
              : isHier
                ? 0.54
                : 0.48;

      ctx.beginPath();
      for (let i = 0; i < pts.length; i += 1) {
        const [sx, sy] = worldToScreen(pts[i][0], pts[i][1]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = lineW;
      if (e.hvdc) ctx.setLineDash([7, 4]);
      ctx.stroke();
      if (e.hvdc) ctx.setLineDash([]);

      // Live directional flow ticks (lowered threshold to 5 MW so 132 kV / 275 kV circuits animate brightly!)
      if (absMw >= 5 && (!hasSel || isSelEdge)) {
        const dirPts = rawMw < 0 ? [...pts].reverse() : pts;
        const stepWorld = Math.max(22, 50 / Math.max(0.45, st.zoom));
        const speed = Math.min(2.6, 0.5 + absMw / 800);
        const offset = (st.pulsePhase * speed) % stepWorld;
        ctx.globalAlpha = isSelEdge ? 0.98 : 0.82;
        ctx.fillStyle = isSelEdge ? "#ffffff" : strokeColor;
        for (let d = offset; d < eLen; d += stepWorld) {
          const pt = samplePolylineAt(dirPts, d);
          const [sx, sy] = worldToScreen(pt.x, pt.y);
          if (sx < -20 || sx > w + 20 || sy < -20 || sy > h + 20) continue;
          const r = isSelEdge ? 3.3 : e.kv <= 132 ? 2.3 : 2.5;
          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(pt.ang);
          ctx.beginPath();
          ctx.moveTo(r * 1.45, 0);
          ctx.lineTo(-r, -r * 0.88);
          ctx.lineTo(-r * 0.4, 0);
          ctx.lineTo(-r, r * 0.88);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }

      if (isSelEdge && selDnoId == null && absMw >= 1) {
        const mid = samplePolylineAt(pts, eLen * 0.5);
        const [mx, my] = worldToScreen(mid.x, mid.y);
        const dir = selEdgeDir.get(e.edge_id);
        const txt = `${dir === "in" ? "+" : "−"}${Math.round(absMw)} MW`;
        ctx.globalAlpha = 0.96;
        ctx.font = `700 10px ${pal.fontMono}`;
        const tw = ctx.measureText(txt).width + 10;
        ctx.fillStyle = pal.axisBg;
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 1;
        ctx.fillRect(mx - tw * 0.5, my - 9, tw, 16);
        ctx.strokeRect(mx - tw * 0.5, my - 9, tw, 16);
        ctx.fillStyle = strokeColor;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(txt, mx, my - 1);
      }
    }

    // 4. 10 Cross-Border HVDC Interconnectors
    const icByCode = new Map((st.interconnectors || []).map((ic) => [ic.fuel_type, ic]));
    for (const ic of st.icNodes) {
      const liveIc = icByCode.get(ic.code);
      const mw = Number(liveIc?.mw || 0);
      const col = mw > 5 ? pal.kv400 : mw < -5 ? pal.outflow : pal.textMuted;
      const isSelIc = (selSiteId && ic.host.id === selSiteId) || (selDnoId != null && ic.host.dno_id === selDnoId);
      const icPts = isHier ? ic.hPts : ic.gPts;
      ctx.globalAlpha = hasSel ? (isSelIc ? 0.95 : 0.16) : 0.85;
      ctx.beginPath();
      for (let i = 0; i < icPts.length; i += 1) {
        const [sx, sy] = worldToScreen(icPts[i][0], icPts[i][1]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.strokeStyle = col;
      ctx.lineWidth = isSelIc ? 2.6 : 1.9;
      ctx.stroke();

      // Animated import/export pulse along interconnector lead-in
      if (Math.abs(mw) >= 5 && (!hasSel || isSelIc)) {
        const dirIcPts = mw < -5 ? [...icPts].reverse() : icPts;
        const icLen = polylineLength(dirIcPts);
        if (icLen > 10) {
          const stepIc = Math.max(24, 48 / Math.max(0.45, st.zoom));
          const offIc = (st.pulsePhase * 1.2) % stepIc;
          ctx.globalAlpha = 0.95;
          ctx.fillStyle = isSelIc ? "#ffffff" : col;
          for (let d = offIc; d < icLen; d += stepIc) {
            const pt = samplePolylineAt(dirIcPts, d);
            const [px, py] = worldToScreen(pt.x, pt.y);
            ctx.beginPath();
            ctx.arc(px, py, isSelIc ? 2.8 : 2.1, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      const [ix, iy] = worldToScreen(...getNodeXY(ic));
      ctx.fillStyle = pal.nodeFill;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.5;
      ctx.fillRect(ix - 5, iy - 5, 10, 10);
      ctx.strokeRect(ix - 5, iy - 5, 10, 10);

      if (st.zoom >= 0.34 || isSelIc) {
        const mwLabel = Math.abs(mw) >= 5 ? `${mw > 0 ? "+" : "−"}${Math.round(Math.abs(mw))} MW` : "0 MW";
        tryDrawLabel(fmtThemeLabel(`${ic.label} · ${mwLabel}`, pal), ix, iy - 7, `600 9.5px ${pal.fontMono}`, col, "center", "bottom", isSelIc);
      }
    }

    // 5. Power Stations (Strict octilinear taps in Geo, clean vertical drops in Hierarchy)
    if (st.showStations) {
      for (const sNode of st.stationNodes) {
        const isHostSel = (selSiteId && sNode.hostSiteId === selSiteId) || (selDnoId != null && sNode.host.dno_id === selDnoId);
        const isMeSel = selStationId && sNode.id === selStationId;
        if (!isHier && st.zoom < 0.62 && !isHostSel && !isMeSel) continue;

        const liveSt = st.liveStationsById.get(sNode.id);
        const mw = Number(liveSt?.mw || 0);
        const active = Math.abs(mw) > 0.5;
        const col = getFuelColor(sNode.fuel);
        const [wx1, wy1] = getNodeXY(sNode);
        const [wx2, wy2] = getNodeXY(sNode.host);
        const [sx, sy] = worldToScreen(wx1, wy1);
        const [hx, hy] = worldToScreen(wx2, wy2);
        if (sx < -30 || sx > w + 30 || sy < -30 || sy > h + 30) continue;

        ctx.globalAlpha = hasSel ? (isHostSel || isMeSel ? 0.96 : 0.08) : active ? (isHier ? 0.82 : 0.88) : 0.28;
        ctx.beginPath();
        let stPts = null;
        if (isHier) {
          const midY = (sy + hy) * 0.5;
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx, midY);
          ctx.lineTo(hx, midY);
          ctx.lineTo(hx, hy);
          stPts = [
            [sx, sy],
            [sx, midY],
            [hx, midY],
            [hx, hy],
          ];
        } else {
          const pts = computeOctilinearPoints(wx1, wy1, wx2, wy2);
          stPts = [];
          for (let k = 0; k < pts.length; k += 1) {
            const [px, py] = worldToScreen(pts[k][0], pts[k][1]);
            stPts.push([px, py]);
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
        }
        ctx.strokeStyle = mw < -0.5 ? pal.outflow : col;
        ctx.lineWidth = isMeSel ? 2.5 : isHostSel ? 1.9 : active ? 1.25 : 0.9;
        ctx.stroke();

        // Live generator-to-busbar injection pulse (reverses when charging/pumping)
        if (active && Math.abs(mw) >= 8 && (!hasSel || isHostSel || isMeSel) && stPts) {
          const dirStPts = mw < -0.5 ? [...stPts].reverse() : stPts;
          const pLen = polylineLength(dirStPts);
          if (pLen > 10) {
            const dPos = (st.pulsePhase * 1.3 + Math.abs(mw)) % pLen;
            const pt = samplePolylineAt(dirStPts, dPos);
            ctx.globalAlpha = isHostSel || isMeSel ? 0.98 : 0.85;
            ctx.fillStyle = isMeSel ? "#ffffff" : mw < -0.5 ? pal.outflow : col;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, isMeSel ? 2.8 : 2.1, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        const r =
          Math.max(2.4, Math.min(6.8, 2.3 + Math.sqrt(Math.max(10, sNode.capacity_mw || 20)) * 0.11)) *
          (isMeSel ? 1.35 : 1.0);
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fillStyle = active ? col : pal.nodeFill;
        ctx.fill();
        ctx.strokeStyle = isMeSel ? "#ffffff" : col;
        ctx.lineWidth = isMeSel ? 2.0 : 1.1;
        ctx.stroke();

        if (isMeSel || (isHostSel && selDnoId == null && st.zoom >= 0.65) || st.zoom >= 1.5) {
          const tag = active ? `${sNode.name} (${mw > 0 ? "+" : "−"}${Math.round(Math.abs(mw))} MW)` : sNode.name;
          tryDrawLabel(
            fmtThemeLabel(tag, pal),
            isHier ? sx : sx + r + 4,
            isHier ? sy - r - 3 : sy,
            `600 9px ${pal.fontMono}`,
            pal.text,
            isHier ? "center" : "left",
            isHier ? "bottom" : "middle",
            Boolean(isMeSel)
          );
        }
      }
    }

    // 6. Distribution Nodes (855 BSPs + 233 66 kV + 2,723 33 kV Primaries)
    if (st.showDist && st.distNodes.length) {
      for (const dn of st.distNodes) {
        const isMeSel = selDistId === dn.id;
        const isHi = highlightedDistIds.has(dn.id);
        const isHover = st.hoveredNode?.kind === "dist" && st.hoveredNode.node.id === dn.id;
        if (!isHier && !isHi && !isHover && st.zoom < (dn.tier === "bsp" ? 0.9 : 1.65)) continue;

        const [sx, sy] = worldToScreen(...getNodeXY(dn));
        if (sx < -18 || sx > w + 18 || sy < -18 || sy > h + 18) continue;

        const col = dn.tier === "bsp" ? pal.kv132 : dn.kv >= 60 ? pal.kv66 : pal.kv33;
        const r =
          (dn.tier === "bsp" ? 3.1 : dn.kv >= 60 ? 2.5 : 2.0) *
          (isMeSel ? 1.85 : isHi && selDnoId == null ? 1.35 : Math.min(1.45, Math.max(0.78, st.zoom * 0.95)));

        ctx.globalAlpha = hasSel ? (isHi || isHover ? 0.98 : 0.14) : dn.tier === "bsp" ? 0.92 : dn.kv >= 60 ? 0.86 : 0.8;
        ctx.fillStyle = isMeSel ? "#ffffff" : col;
        ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
        if (isMeSel || isHover) {
          ctx.strokeStyle = pal.reticle;
          ctx.lineWidth = 1.6;
          ctx.strokeRect(sx - r - 2, sy - r - 2, (r + 2) * 2, (r + 2) * 2);
        }

        if (isMeSel || isHover || (isHi && selDnoId == null && st.zoom >= 0.7) || (dn.tier === "bsp" && st.zoom >= 1.55) || st.zoom >= 2.5) {
          ctx.globalAlpha = 0.95;
          tryDrawLabel(
            fmtThemeLabel(dn.name, pal),
            sx,
            sy + r + 3,
            `${isMeSel ? "700 10px" : "500 8.5px"} ${pal.fontHead}`,
            isMeSel ? "#ffffff" : pal.text,
            "center",
            "top",
            Boolean(isMeSel || isHover)
          );
        }
      }
    }

    // 7. All 475 ETYS / GSP Supergrid Nodes (priority-ordered for clean non-overlapping labels!)
    const drawOrder = [...st.siteList].sort((a, b) => {
      const pa = (selSiteId === a.id ? 1000 : 0) + (connectedSiteIds.has(a.id) ? 500 : 0) + a.max_kv;
      const pb = (selSiteId === b.id ? 1000 : 0) + (connectedSiteIds.has(b.id) ? 500 : 0) + b.max_kv;
      return pb - pa;
    });

    for (const s of drawOrder) {
      const [sx, sy] = worldToScreen(...getNodeXY(s));
      if (sx < -30 || sx > w + 30 || sy < -30 || sy > h + 30) continue;

      const isSel = selSiteId === s.id;
      const isConn = connectedSiteIds.has(s.id);
      const isHover = st.hoveredNode?.kind === "site" && st.hoveredNode.node.id === s.id;
      const col = s.is_gsp ? pal.gsp : s.max_kv >= 380 ? pal.kv400 : s.max_kv >= 250 ? pal.kv275 : pal.kv132;
      const r = (s.max_kv >= 380 ? 4.4 : s.max_kv >= 250 ? 3.5 : 2.9) * Math.min(1.45, Math.max(0.75, st.zoom * 0.95));

      ctx.globalAlpha = hasSel ? (isSel || isConn ? 1.0 : 0.15) : 0.94;
      ctx.fillStyle = isSel ? col : pal.nodeFill;
      ctx.strokeStyle = isSel || isHover ? "#ffffff" : col;
      ctx.lineWidth = isSel ? 2.2 : isHover ? 1.8 : 1.4;

      if (s.is_gsp) {
        ctx.beginPath();
        ctx.moveTo(sx, sy - r * 1.25);
        ctx.lineTo(sx + r * 1.25, sy);
        ctx.lineTo(sx, sy + r * 1.25);
        ctx.lineTo(sx - r * 1.25, sy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      if (isSel) {
        const pulseR = r + 7 + Math.sin(st.pulsePhase * 0.14) * 3;
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = pal.reticle;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(sx, sy, pulseR, 0, Math.PI * 2);
        ctx.stroke();
      }

      const wantLabel =
        isSel ||
        isHover ||
        (hasSel && selDnoId == null && isConn) ||
        st.zoom >= 1.05 ||
        (st.zoom >= 0.52 && s.max_kv >= 380);
      if (wantLabel) {
        ctx.globalAlpha = isSel || isHover ? 1.0 : hasSel ? 0.92 : 0.86;
        tryDrawLabel(
          fmtThemeLabel(s.name, pal),
          sx,
          sy - r - 4,
          `${isSel ? "700 11px" : "600 9.5px"} ${pal.fontHead}`,
          isSel ? "#ffffff" : pal.text,
          "center",
          "bottom",
          Boolean(isSel || isHover)
        );
      }
    }

    // 8. Sticky Left Voltage-Tier Y-Axis (Hierarchy mode only)
    if (isHier) {
      drawStickyVoltageAxis(pal, h);
    }

    ctx.restore();
    st.rafId = requestAnimationFrame(drawFrame);
  }

  function startLoop() {
    if (st.rafId != null || !st.visible || document.hidden) return;
    st.rafId = requestAnimationFrame(drawFrame);
  }

  function stopLoop() {
    if (st.rafId != null) {
      cancelAnimationFrame(st.rafId);
      st.rafId = null;
    }
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      stopLoop();
    } else if (st.visible) {
      startLoop();
    }
  });

  function hitTestDsoHeader(sx, sy) {
    if (st.layoutMode !== "hierarchy") return null;
    for (const r of st.dsoHeaderRects) {
      if (sx >= r.x && sx <= r.x + r.w && sy >= r.y && sy <= r.y + r.h) {
        return r;
      }
    }
    return null;
  }

  function hitTest(sx, sy, isTouch = false) {
    const dsoHit = hitTestDsoHeader(sx, sy);
    if (dsoHit) return { kind: "dso", rect: dsoHit };

    const [wx, wy] = screenToWorld(sx, sy);
    const touchMul = isTouch ? 1.85 : 1.0;
    const nodeTol = (12 * touchMul) / st.zoom;

    let bestSite = null;
    let bestSiteD = nodeTol;
    for (const s of st.siteList) {
      const [nx, ny] = getNodeXY(s);
      const d = Math.hypot(wx - nx, wy - ny);
      if (d < bestSiteD) {
        bestSiteD = d;
        bestSite = s;
      }
    }
    if (bestSite) return { kind: "site", node: bestSite };

    const isHier = st.layoutMode === "hierarchy";
    const selSiteId = st.selection?.siteId || null;
    const selStationId = st.selection?.kind === "station" ? st.selection.id : null;
    const selDistId = st.selection?.kind === "primary" ? Number(st.selection.id) : null;
    const selDistNode = selDistId != null ? st.distById.get(selDistId) || null : null;
    const selDnoId = st.selectedDnoId;

    if (st.showStations) {
      let bestSt = null;
      let bestStD = (10 * touchMul) / st.zoom;
      for (const sNode of st.stationNodes) {
        const isHostSel =
          (selSiteId && sNode.hostSiteId === selSiteId) ||
          (selDnoId != null && sNode.host.dno_id === selDnoId);
        const isMeSel = selStationId && sNode.id === selStationId;
        if (!isHier && st.zoom < 0.62 && !isHostSel && !isMeSel) continue;
        const [nx, ny] = getNodeXY(sNode);
        const d = Math.hypot(wx - nx, wy - ny);
        if (d < bestStD) {
          bestStD = d;
          bestSt = sNode;
        }
      }
      if (bestSt) return { kind: "station", node: bestSt };
    }

    if (st.showDist && st.distNodes.length) {
      const highlightedDistIds = new Set();
      if (selDnoId != null) {
        for (const dn of st.distNodes) {
          if (dn.dno_id === selDnoId) highlightedDistIds.add(dn.id);
        }
      } else if (selDistNode) {
        highlightedDistIds.add(selDistNode.id);
        if (selDistNode.parentBspId != null) highlightedDistIds.add(selDistNode.parentBspId);
        if (selDistNode.tier === "bsp") {
          for (const ch of st.primariesByBspId.get(selDistNode.id) || []) {
            highlightedDistIds.add(ch.id);
          }
        }
      } else if (selSiteId) {
        for (const bsp of st.bspsBySiteId.get(selSiteId) || []) {
          highlightedDistIds.add(bsp.id);
          for (const ch of st.primariesByBspId.get(bsp.id) || []) {
            highlightedDistIds.add(ch.id);
          }
        }
        for (const ch of st.primariesBySiteId.get(selSiteId) || []) {
          highlightedDistIds.add(ch.id);
        }
      }

      let bestDist = null;
      let bestDistD = (9 * touchMul) / st.zoom;
      for (const dn of st.distNodes) {
        const isHi = highlightedDistIds.has(dn.id);
        if (!isHier && !isHi && st.zoom < (dn.tier === "bsp" ? 0.9 : 1.65)) continue;
        const [nx, ny] = getNodeXY(dn);
        const d = Math.hypot(wx - nx, wy - ny);
        if (d < bestDistD) {
          bestDistD = d;
          bestDist = dn;
        }
      }
      if (bestDist) return { kind: "dist", node: bestDist };
    }

    let bestEdge = null;
    let bestEdgeD = (7 * touchMul) / st.zoom;
    for (const e of st.edges) {
      const d = pointToPolylineDist(wx, wy, getEdgePts(e));
      if (d < bestEdgeD) {
        bestEdgeD = d;
        bestEdge = e;
      }
    }
    if (bestEdge) return { kind: "edge", edge: bestEdge };
    return null;
  }

  function handleSelectAtPoint(sx, sy, isTouch = false) {
    const hit = hitTest(sx, sy, isTouch);
    if (hit?.kind === "dso") {
      st.selectedDnoId = st.selectedDnoId === hit.rect.id ? null : hit.rect.id;
      if (st.selectedDnoId != null) {
        callbacks.onSelectDsoRegion?.(st.selectedDnoId);
      } else {
        callbacks.onClearSelection?.();
      }
      updateBreadcrumb();
    } else if (hit?.kind === "site") {
      st.selectedDnoId = null;
      const s = hit.node;
      if (s.is_gsp && s.gsp_ids?.length) callbacks.onSelectGsp?.(s.gsp_ids[0]);
      else callbacks.onSelectEtysSub?.(s.id);
    } else if (hit?.kind === "station") {
      st.selectedDnoId = null;
      callbacks.onSelectStation?.(hit.node.id);
    } else if (hit?.kind === "dist") {
      st.selectedDnoId = null;
      callbacks.onSelectPrimarySub?.(hit.node.id);
    } else if (!hit) {
      st.selectedDnoId = null;
      callbacks.onClearSelection?.();
      updateBreadcrumb();
    }
  }

  function showTooltip(sx, sy, hit) {
    if (!tooltipEl) return;
    if (!hit) {
      tooltipEl.hidden = true;
      return;
    }
    let html = "";
    if (hit.kind === "dso") {
      const l = hit.rect.lane;
      const toLbl = TO_META[l.to]?.label || l.to;
      html = `
        <div class="popup-name">${escapeHtml(l.short)} (${escapeHtml(l.dso)})</div>
        <div class="popup-meta">Transmission Owner: ${escapeHtml(toLbl)}</div>
        <div class="popup-sub">Click to isolate region &amp; open DSO inspector</div>
      `;
    } else if (hit.kind === "site") {
      const s = hit.node;
      const sf = st.etysSiteFlows[s.id];
      const gen = sf ? Math.round(sf[0]) : 0;
      const load = sf ? Math.round(sf[1]) : 0;
      const bspCnt = (st.bspsBySiteId.get(s.id) || []).length;
      const meta = s.is_gsp ? `GSP · ${s.max_kv} kV` : `ETYS ${s.max_kv} kV`;
      html = `
        <div class="popup-name">${escapeHtml(s.name)}</div>
        <div class="popup-meta">${escapeHtml(meta)} · ${s.circuits.length} circuits${bspCnt ? ` · ${bspCnt} BSPs` : ""}</div>
        ${gen || load ? `<div class="popup-sub">Gen ${gen} MW · Load ${load} MW</div>` : ""}
      `;
    } else if (hit.kind === "station") {
      const sNode = hit.node;
      const live = st.liveStationsById.get(sNode.id);
      const mw = live ? Math.round(Number(live.mw || 0)) : 0;
      html = `
        <div class="popup-name">${escapeHtml(sNode.name)}</div>
        <div class="popup-meta">${escapeHtml(getFuelLabel(sNode.fuel))} · <span class="popup-mw">${mw} MW</span></div>
        <div class="popup-sub">Connected to ${escapeHtml(sNode.host.name)} (${sNode.host.max_kv} kV)</div>
      `;
    } else if (hit.kind === "dist") {
      const dn = hit.node;
      const parentBsp = dn.parentBspId != null ? st.distById.get(dn.parentBspId) : null;
      const parentSite = dn.parentSiteId ? st.sitesById.get(dn.parentSiteId) : null;
      const tierTxt = dn.tier === "bsp" ? "132 kV Bulk Supply Point" : `${dn.kv} kV Primary Substation`;
      html = `
        <div class="popup-name">${escapeHtml(dn.name)}</div>
        <div class="popup-meta">${escapeHtml(tierTxt)}</div>
        <div class="popup-sub">${escapeHtml(parentBsp ? `← ${parentBsp.name} (BSP)` : parentSite ? `← ${parentSite.name} (GSP)` : "")}</div>
      `;
    } else if (hit.kind === "edge") {
      const e = hit.edge;
      const rawMw = Math.round(Number(st.corridorFlows[String(e.edge_id)] || 0));
      const absMw = Math.abs(rawMw);
      const fromName = rawMw >= 0 ? e.u.name : e.v.name;
      const toName = rawMw >= 0 ? e.v.name : e.u.name;
      const pct = e.cap_mw > 0 ? Math.round((absMw / e.cap_mw) * 100) : 0;
      html = `
        <div class="popup-name">${escapeHtml(fromName)} → ${escapeHtml(toName)}</div>
        <div class="popup-meta">${e.hvdc ? "HVDC" : `${e.kv} kV · ${e.circuits}×`} · <span class="popup-mw">${absMw} MW (${pct}%)</span></div>
      `;
    }
    tooltipEl.innerHTML = html;
    tooltipEl.hidden = false;
    tooltipEl.style.left = `${Math.min(st.width - 250, sx + 14)}px`;
    tooltipEl.style.top = `${Math.min(st.height - 95, sy + 14)}px`;
  }

  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      if (e.target !== canvas) {
      st.hoveredDnoId = null;
      st.hoveredNode = null;
      st.hoveredEdge = null;
      if (tooltipEl) tooltipEl.hidden = true;
      return;
    }
    const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const [wxBefore, wyBefore] = screenToWorld(sx, sy);
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      st.zoom = Math.max(0.14, Math.min(5.0, st.zoom * factor));
      st.targetZoom = st.zoom;
      st.camX = wxBefore - (sx - st.width * 0.5) / st.zoom;
      st.camY = wyBefore - (sy - st.height * 0.5) / st.zoom;
      st.targetCamX = st.camX;
      st.targetCamY = st.camY;
      st.animatingCamera = false;
    },
    { passive: false }
  );

  canvas.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    st.dragging = true;
    st.dragMoved = false;
    st.dragStartX = e.clientX;
    st.dragStartY = e.clientY;
    st.dragCamStartX = st.camX;
    st.dragCamStartY = st.camY;
    st.animatingCamera = false;
    canvas.style.cursor = "grabbing";
  });

  window.addEventListener("mousemove", (e) => {
    if (!st.visible) return;
    if (st.dragging) {
      const dx = e.clientX - st.dragStartX;
      const dy = e.clientY - st.dragStartY;
      if (Math.hypot(dx, dy) > 3) st.dragMoved = true;
      st.camX = st.dragCamStartX - dx / st.zoom;
      st.camY = st.dragCamStartY - dy / st.zoom;
      st.targetCamX = st.camX;
      st.targetCamY = st.camY;
      if (tooltipEl) tooltipEl.hidden = true;
      return;
    }
    if (e.target !== canvas) {
      st.hoveredDnoId = null;
      st.hoveredNode = null;
      st.hoveredEdge = null;
      if (tooltipEl) tooltipEl.hidden = true;
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    if (sx < 0 || sy < 0 || sx > rect.width || sy > rect.height) {
      if (tooltipEl) tooltipEl.hidden = true;
      return;
    }
    const hit = hitTest(sx, sy);
    st.hoveredDnoId = hit?.kind === "dso" ? hit.rect.id : null;
    st.hoveredNode = hit && (hit.kind === "site" || hit.kind === "station" || hit.kind === "dist") ? hit : null;
    st.hoveredEdge = hit?.kind === "edge" ? hit.edge : null;
    canvas.style.cursor = hit ? "pointer" : "grab";
    showTooltip(sx, sy, hit);
  });

  window.addEventListener("mouseup", (e) => {
    if (!st.dragging) return;
    st.dragging = false;
    canvas.style.cursor = "grab";
    if (!st.dragMoved && st.visible) {
      if (e.target !== canvas) {
      st.hoveredDnoId = null;
      st.hoveredNode = null;
      st.hoveredEdge = null;
      if (tooltipEl) tooltipEl.hidden = true;
      return;
    }
    const rect = canvas.getBoundingClientRect();
      handleSelectAtPoint(e.clientX - rect.left, e.clientY - rect.top, false);
    }
  });

  // Native Touch Gestures: 1-finger pan/tap, 2-finger pinch-to-zoom + pan, double-tap zoom!
  let touchMode = null; // "pan" | "pinch"
  let touchMoved = false;
  let touchStartX = 0;
  let touchStartY = 0;
  let touchCamStartX = 0;
  let touchCamStartY = 0;
  let pinchStartDist = 1;
  let pinchStartZoom = 1;
  let pinchWorldMidX = 0;
  let pinchWorldMidY = 0;
  let lastTapTs = 0;
  let lastTapX = 0;
  let lastTapY = 0;

  canvas.addEventListener(
    "touchstart",
    (e) => {
      if (!st.visible) return;
      if (tooltipEl) tooltipEl.hidden = true;
      st.animatingCamera = false;
      if (e.target !== canvas) {
      st.hoveredDnoId = null;
      st.hoveredNode = null;
      st.hoveredEdge = null;
      if (tooltipEl) tooltipEl.hidden = true;
      return;
    }
    const rect = canvas.getBoundingClientRect();
      if (e.touches.length === 1) {
        e.preventDefault();
        const t = e.touches[0];
        touchMode = "pan";
        touchMoved = false;
        touchStartX = t.clientX;
        touchStartY = t.clientY;
        touchCamStartX = st.camX;
        touchCamStartY = st.camY;
      } else if (e.touches.length >= 2) {
        e.preventDefault();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        touchMode = "pinch";
        touchMoved = true;
        pinchStartDist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
        pinchStartZoom = st.zoom;
        const midSx = (t0.clientX + t1.clientX) * 0.5 - rect.left;
        const midSy = (t0.clientY + t1.clientY) * 0.5 - rect.top;
        [pinchWorldMidX, pinchWorldMidY] = screenToWorld(midSx, midSy);
      }
    },
    { passive: false }
  );

  canvas.addEventListener(
    "touchmove",
    (e) => {
      if (!st.visible || !touchMode) return;
      e.preventDefault();
      if (e.target !== canvas) {
      st.hoveredDnoId = null;
      st.hoveredNode = null;
      st.hoveredEdge = null;
      if (tooltipEl) tooltipEl.hidden = true;
      return;
    }
    const rect = canvas.getBoundingClientRect();
      if (touchMode === "pan" && e.touches.length === 1) {
        const t = e.touches[0];
        const dx = t.clientX - touchStartX;
        const dy = t.clientY - touchStartY;
        if (Math.hypot(dx, dy) > 6) touchMoved = true;
        st.camX = touchCamStartX - dx / st.zoom;
        st.camY = touchCamStartY - dy / st.zoom;
        st.targetCamX = st.camX;
        st.targetCamY = st.camY;
      } else if (e.touches.length >= 2) {
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
        const nextZoom = Math.max(0.14, Math.min(5.0, pinchStartZoom * (dist / pinchStartDist)));
        st.zoom = nextZoom;
        st.targetZoom = nextZoom;
        const midSx = (t0.clientX + t1.clientX) * 0.5 - rect.left;
        const midSy = (t0.clientY + t1.clientY) * 0.5 - rect.top;
        st.camX = pinchWorldMidX - (midSx - st.width * 0.5) / st.zoom;
        st.camY = pinchWorldMidY - (midSy - st.height * 0.5) / st.zoom;
        st.targetCamX = st.camX;
        st.targetCamY = st.camY;
        touchMode = "pinch";
        touchMoved = true;
      }
    },
    { passive: false }
  );

  canvas.addEventListener("touchend", (e) => {
    if (!st.visible) return;
    if (e.touches.length === 0) {
      if (touchMode === "pan" && !touchMoved && e.changedTouches.length) {
        const t = e.changedTouches[0];
        if (e.target !== canvas) {
      st.hoveredDnoId = null;
      st.hoveredNode = null;
      st.hoveredEdge = null;
      if (tooltipEl) tooltipEl.hidden = true;
      return;
    }
    const rect = canvas.getBoundingClientRect();
        const sx = t.clientX - rect.left;
        const sy = t.clientY - rect.top;
        const now = Date.now();
        if (now - lastTapTs < 300 && Math.hypot(sx - lastTapX, sy - lastTapY) < 28) {
          // Double-tap zooms smoothly into the tapped spot
          const [wx, wy] = screenToWorld(sx, sy);
          focusWorldPoint(wx, wy, Math.min(4.0, st.zoom * 1.8));
          lastTapTs = 0;
        } else {
          lastTapTs = now;
          lastTapX = sx;
          lastTapY = sy;
          handleSelectAtPoint(sx, sy, true);
        }
      }
      touchMode = null;
    } else if (e.touches.length === 1 && touchMode === "pinch") {
      // Smoothly transition from 2-finger pinch back to 1-finger pan
      const t = e.touches[0];
      touchMode = "pan";
      touchMoved = true;
      touchStartX = t.clientX;
      touchStartY = t.clientY;
      touchCamStartX = st.camX;
      touchCamStartY = st.camY;
    }
  });

  canvas.addEventListener("touchcancel", () => {
    touchMode = null;
  });

  function renderSearchResults(query) {
    if (!searchResultsEl) return;
    const q = String(query || "").trim().toLowerCase();
    if (q.length < 2) {
      searchResultsEl.hidden = true;
      searchResultsEl.innerHTML = "";
      return;
    }
    const matches = [];
    for (const s of st.siteList) {
      if (s.name.toLowerCase().includes(q) || s.id.toLowerCase().includes(q)) {
        matches.push({
          kind: s.is_gsp && s.gsp_ids?.length ? "gsp" : "etys",
          id: s.is_gsp && s.gsp_ids?.length ? s.gsp_ids[0] : s.id,
          label: s.name,
          meta: s.is_gsp ? `GSP · ${s.max_kv} kV` : `ETYS · ${s.max_kv} kV`,
          node: s,
        });
      }
      if (matches.length >= 6) break;
    }
    for (const sNode of st.stationNodes) {
      if (matches.length >= 10) break;
      if (sNode.name.toLowerCase().includes(q)) {
        matches.push({
          kind: "station",
          id: sNode.id,
          label: sNode.name,
          meta: `${getFuelLabel(sNode.fuel)} → ${sNode.host.name}`,
          node: sNode,
        });
      }
    }
    for (const dn of st.distNodes) {
      if (matches.length >= 14) break;
      if (dn.name.toLowerCase().includes(q)) {
        matches.push({
          kind: "dist",
          id: dn.id,
          label: dn.name,
          meta: dn.tier === "bsp" ? "132 kV BSP" : `${dn.kv} kV Primary`,
          node: dn,
        });
      }
    }
    if (!matches.length) {
      searchResultsEl.hidden = true;
      return;
    }
    searchResultsEl.innerHTML = matches
      .map(
        (m, idx) => `
          <button type="button" class="schematic-search-item" data-sr-idx="${idx}">
            <span class="sr-name">${escapeHtml(m.label)}</span>
            <span class="sr-meta">${escapeHtml(m.meta)}</span>
          </button>
        `
      )
      .join("");
    searchResultsEl.hidden = false;
    searchResultsEl.querySelectorAll("[data-sr-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const m = matches[Number(btn.getAttribute("data-sr-idx"))];
        if (!m) return;
        searchResultsEl.hidden = true;
        if (searchInput) searchInput.value = "";
        st.selectedDnoId = null;
        if (m.kind === "station" && !st.showStations) {
          st.showStations = true;
          toggleStationsBtn?.classList.add("active");
        } else if (m.kind === "dist" && !st.showDist) {
          st.showDist = true;
          toggleDistBtn?.classList.add("active");
          if (st.layoutMode === "hierarchy") buildHierarchyCoordinates();
        }
        const [wx, wy] = getNodeXY(m.node);
        focusWorldPoint(wx, wy, m.kind === "dist" ? 1.85 : 1.45);
        if (m.kind === "gsp") callbacks.onSelectGsp?.(m.id);
        else if (m.kind === "etys") callbacks.onSelectEtysSub?.(m.id);
        else if (m.kind === "station") callbacks.onSelectStation?.(m.id);
        else if (m.kind === "dist") callbacks.onSelectPrimarySub?.(m.id);
      });
    });
  }

  function focusCurrentSelection() {
    if (!st.selection || !st.layoutBuilt) return;
    if (st.selection.kind === "primary") {
      if (!st.showDist) {
        st.showDist = true;
        toggleDistBtn?.classList.add("active");
        if (st.layoutMode === "hierarchy") buildHierarchyCoordinates();
      }
      const dn = st.distById.get(Number(st.selection.id));
      if (dn) {
        const [wx, wy] = getNodeXY(dn);
        focusWorldPoint(wx, wy, st.layoutMode === "hierarchy" ? 1.15 : 1.85);
        return;
      }
    }
    if (st.selection.kind === "station") {
      if (!st.showStations) {
        st.showStations = true;
        toggleStationsBtn?.classList.add("active");
      }
      const sNode = st.stationsById.get(st.selection.id);
      if (sNode) {
        const [wx, wy] = getNodeXY(sNode);
        focusWorldPoint(wx, wy, st.layoutMode === "hierarchy" ? 1.05 : 1.75);
        return;
      }
    }
    const site = st.selection.siteId ? st.sitesById.get(st.selection.siteId) : null;
    if (site) {
      const [wx, wy] = getNodeXY(site);
      focusWorldPoint(wx, wy, st.layoutMode === "hierarchy" ? 0.95 : 1.55);
    }
  }

  function setLayoutMode(nextMode) {
    const mode = nextMode === "hierarchy" ? "hierarchy" : "geo";
    if (st.layoutMode === mode) return;
    st.layoutMode = mode;
    modeGeoBtn?.classList.toggle("active", mode === "geo");
    modeHierBtn?.classList.toggle("active", mode === "hierarchy");
    if (mode === "hierarchy" && st.layoutBuilt) {
      buildHierarchyCoordinates();
    }
    updateBreadcrumb();
    if (st.selection) {
      focusCurrentSelection();
    } else {
      fitWholeNetwork(true);
    }
  }

  searchInput?.addEventListener("input", (e) => renderSearchResults(e.target.value));
  const searchWrapEl = containerEl.querySelector(".schematic-search-wrap");
  document.addEventListener("pointerdown", (e) => {
    if (!searchResultsEl || searchResultsEl.hidden) return;
    if (searchWrapEl && searchWrapEl.contains(e.target)) return;
    searchResultsEl.hidden = true;
  });

  modeGeoBtn?.addEventListener("click", () => setLayoutMode("geo"));
  modeHierBtn?.addEventListener("click", () => setLayoutMode("hierarchy"));
  zoomInBtn?.addEventListener("click", () => {
    st.targetZoom = Math.min(5.0, st.targetZoom * 1.35);
    st.animatingCamera = true;
  });
  zoomOutBtn?.addEventListener("click", () => {
    st.targetZoom = Math.max(0.14, st.targetZoom / 1.35);
    st.animatingCamera = true;
  });
  fitBtn?.addEventListener("click", () => fitWholeNetwork(true));
  toggleDistBtn?.addEventListener("click", () => {
    st.showDist = !st.showDist;
    toggleDistBtn.classList.toggle("active", st.showDist);
    if (st.layoutMode === "hierarchy") {
      buildHierarchyCoordinates();
      fitWholeNetwork(true);
    }
  });
  toggleStationsBtn?.addEventListener("click", () => {
    st.showStations = !st.showStations;
    toggleStationsBtn.classList.toggle("active", st.showStations);
  });
  backToMapBtn?.addEventListener("click", () => callbacks.onExitSchematic?.());

  window.addEventListener("resize", () => {
    if (st.visible) resize();
  });

  return {
    isVisible: () => st.visible,
    getLayoutMode: () => st.layoutMode,
    setLayoutMode,

    setVisible(vis) {
      const next = Boolean(vis);
      st.visible = next;
      containerEl.hidden = !next;
      containerEl.setAttribute("aria-hidden", String(!next));
      if (next) {
        resize();
        if (st.layoutBuilt) {
          if (st.layoutMode === "hierarchy") buildHierarchyCoordinates();
          if (!st.selection) fitWholeNetwork(false);
          else focusCurrentSelection();
        }
        updateBreadcrumb();
        startLoop();
      } else {
        stopLoop();
        if (tooltipEl) tooltipEl.hidden = true;
      }
    },

    setData({ etysSites, flowModel, gspsList, staticStations, spursGeoJson, primarySubsData, liveData }) {
      if (!st.layoutBuilt && etysSites?.length) {
        buildLayout(etysSites, flowModel, gspsList, staticStations, spursGeoJson, primarySubsData);
        if (st.visible) {
          resize();
          if (st.layoutMode === "hierarchy") buildHierarchyCoordinates();
          if (st.selection) focusCurrentSelection();
          else fitWholeNetwork(false);
          updateBreadcrumb();
        }
      } else if (st.layoutBuilt) {
        let needsHier = false;
        if (!st.stationsBuilt && staticStations?.stations) {
          buildStationNodes(staticStations, spursGeoJson, flowModel);
          needsHier = true;
        }
        if (!st.distBuilt && primarySubsData) {
          buildDistributionNodes(primarySubsData);
          needsHier = true;
        }
        if (needsHier) {
          buildHierarchyCoordinates();
        }
      }
      if (liveData) {
        st.corridorFlows = liveData.corridor_flows || {};
        st.etysSiteFlows = liveData.etys_site_flows || {};
        st.gspDemand = liveData.gsp_demand || {};
        st.interconnectors = liveData.fuel_mix?.interconnectors || [];
        st.liveStationsById = new Map((liveData.stations || []).map((x) => [x.id, x]));
      }
    },

    setSelection(sel, autoFocus = false) {
      st.selection = sel || null;
      if (sel) st.selectedDnoId = null;
      updateBreadcrumb();
      if (autoFocus && st.visible && st.layoutBuilt && sel) {
        focusCurrentSelection();
      }
    },

    setSelectedDno(dnoId) {
      st.selectedDnoId = dnoId != null ? Number(dnoId) : null;
      updateBreadcrumb();
    },

    focusSelection: focusCurrentSelection,
    refreshLayout() {
      if (st.visible) {
        resize();
        if (st.layoutBuilt && !st.selection) fitWholeNetwork(true);
      }
    },
  };
}
