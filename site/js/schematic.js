/**
 * Interactive Full-Network GB Electricity Schematic View.
 *
 * Supports two live-animated modes over the COMPLETE 4,560-node GB hierarchy:
 *   1. `geo`       — Geographic-preserving 45°/90° octilinear single-line schematic
 *   2. `hierarchy` — Pure Voltage Hierarchy (vertical axis = voltage tier from
 *                    33 kV Primaries at bottom up through 66 kV, 132 kV BSPs,
 *                    132 kV TX/GSPs, 275 kV, 400 kV Supergrid, to Generation &
 *                    HVDC Interconnectors at top; horizontal axis = 14 GB DNOs
 *                    North → South with parent-aligned distribution trees).
 */

import { getFuelColor, getFuelLabel } from "./layers.js";

const IC_LAYOUT_HINTS = {
  INTFR: { site: "SELL_1", dx: 54, dy: 28, label: "IFA (FR)" },
  INTELEC: { site: "SELL_1", dx: 58, dy: 8, label: "ElecLink (FR)" },
  INTNEM: { site: "RICH_J", dx: 56, dy: -6, label: "Nemo (BE)" },
  INTNED: { site: "GRAI4", dx: 62, dy: -22, label: "BritNed (NL)" },
  INTIFA2: { site: "CHIL", dx: 8, dy: 50, label: "IFA2 (FR)" },
  INTVKL: { site: "BICK4", dx: 68, dy: -16, label: "Viking (DK)" },
  INTNSL: { site: "BLYT2", dx: 68, dy: -12, label: "NSL (NO)" },
  INTIRL: { site: "AUCH2", dx: -64, dy: -6, label: "Moyle (NI)" },
  INTEW: { site: "CONQA1", dx: -66, dy: -8, label: "EWIC (IE)" },
  INTGRNL: { site: "PEMB_1", dx: -64, dy: 12, label: "Greenlink (IE)" },
};

const DNO_ORDER = [
  { id: 1, short: "N. Scotland" },
  { id: 2, short: "S. Scotland" },
  { id: 4, short: "NE England" },
  { id: 3, short: "NW England" },
  { id: 5, short: "Yorkshire" },
  { id: 6, short: "N. Wales/Mersey" },
  { id: 9, short: "E. Midlands" },
  { id: 8, short: "W. Midlands" },
  { id: 10, short: "E. England" },
  { id: 7, short: "S. Wales" },
  { id: 11, short: "SW England" },
  { id: 12, short: "S. England" },
  { id: 13, short: "London" },
  { id: 14, short: "SE England" },
];

// Vertical voltage-axis bands in Hierarchy mode (high voltage at top -> distribution at bottom)
const HIERARCHY_BANDS = [
  { id: "gen", label: "GEN & HVDC IC", sub: "264 Plants · 10 ICs", y: 120, colorKey: "inflow" },
  { id: "kv400", label: "400 kV SUPERGRID", sub: "National Transmission", y: 360, colorKey: "kv400" },
  { id: "kv275", label: "275 kV SUPERGRID", sub: "Regional Rings", y: 600, colorKey: "kv275" },
  { id: "kv132tx", label: "132 kV TX / GSP", sub: "Grid Supply Points", y: 850, colorKey: "gsp" },
  { id: "bsp", label: "132 kV BSP", sub: "855 Bulk Supply Points", y: 1110, colorKey: "kv132" },
  { id: "kv66", label: "66 kV PRIMARY", sub: "233 EHV Primaries", y: 1360, colorKey: "kv66" },
  { id: "kv33", label: "33 kV PRIMARY", sub: "2,723 Dist. Primaries", y: 1610, colorKey: "kv33" },
];

const THEME_PALETTES = {
  ftl: {
    bg: "#08101a",
    bandTint: "rgba(74, 216, 255, 0.032)",
    grid: "rgba(74, 216, 255, 0.055)",
    gridMajor: "rgba(74, 216, 255, 0.14)",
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
    axisBg: "rgba(10, 18, 29, 0.92)",
    axisBorder: "#4e6c88",
    fontHead: '"Chakra Petch", sans-serif',
    fontMono: '"Share Tech Mono", ui-monospace, monospace',
  },
  lcars: {
    bg: "#040508",
    bandTint: "rgba(242, 166, 90, 0.03)",
    grid: "rgba(242, 166, 90, 0.055)",
    gridMajor: "rgba(143, 168, 232, 0.14)",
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
    axisBg: "rgba(5, 6, 10, 0.94)",
    axisBorder: "#f2a65a",
    fontHead: '"Antonio", sans-serif',
    fontMono: '"Antonio", sans-serif',
  },
  standard: {
    bg: "#0b0f17",
    bandTint: "rgba(148, 163, 184, 0.025)",
    grid: "rgba(148, 163, 184, 0.05)",
    gridMajor: "rgba(148, 163, 184, 0.11)",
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
    axisBg: "rgba(13, 18, 28, 0.92)",
    axisBorder: "rgba(148, 163, 184, 0.24)",
    fontHead: "Inter, -apple-system, BlinkMacSystemFont, sans-serif",
    fontMono: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  },
};

function getThemePalette() {
  const t = document.documentElement.dataset.theme || "ftl";
  return THEME_PALETTES[t] || THEME_PALETTES.standard;
}

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function computeOctilinearPoints(x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  if (adx < 1.5 || ady < 1.5 || Math.abs(adx - ady) < 2) {
    return [
      [x1, y1],
      [x2, y2],
    ];
  }
  if (adx > ady) {
    const straight = adx - ady;
    const mx = x1 + Math.sign(dx) * (straight * 0.5);
    const nx = x2 - Math.sign(dx) * (straight * 0.5);
    return [
      [x1, y1],
      [mx, y1],
      [nx, y2],
      [x2, y2],
    ];
  }
  const straight = ady - adx;
  const my = y1 + Math.sign(dy) * (straight * 0.5);
  const ny = y2 - Math.sign(dy) * (straight * 0.5);
  return [
    [x1, y1],
    [x1, my],
    [x2, ny],
    [x2, y2],
  ];
}

function computeHierarchyArcPoints(x1, y1, x2, y2) {
  // Same-tier horizontal connections arch cleanly upward so ties never overlap each other
  if (Math.abs(y1 - y2) < 12) {
    const span = Math.abs(x2 - x1);
    const lift = Math.min(125, Math.max(18, span * 0.16));
    const mx = (x1 + x2) * 0.5;
    const cy = y1 - lift;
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

function distributeRowX(items, xStart, xEnd, desiredFn) {
  if (!items.length) return;
  const sorted = [...items].sort((a, b) => desiredFn(a) - desiredFn(b));
  const span = Math.max(10, xEnd - xStart);
  const n = sorted.length;
  for (let i = 0; i < n; i += 1) {
    const frac = n === 1 ? 0.5 : i / (n - 1);
    const evenX = xStart + frac * span;
    const want = Math.max(xStart, Math.min(xEnd, desiredFn(sorted[i])));
    // Blend desired parent alignment with even spacing so items never stack on the same pixel
    sorted[i].hx = want * 0.35 + evenX * 0.65;
  }
  // Enforce strictly monotonic minimum spacing so labels & pips stay clean
  const minGap = Math.min(18, span / Math.max(1, n));
  for (let i = 1; i < n; i += 1) {
    if (sorted[i].hx < sorted[i - 1].hx + minGap) {
      sorted[i].hx = sorted[i - 1].hx + minGap;
    }
  }
  if (sorted[n - 1].hx > xEnd) {
    const overflow = sorted[n - 1].hx - xEnd;
    for (let i = 0; i < n; i += 1) {
      sorted[i].hx = Math.max(xStart, sorted[i].hx - overflow);
    }
  }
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

    showDist: true, // Show 132 kV BSPs + 66/33 kV Primaries
    showStations: true,

    layoutBuilt: false,
    distBuilt: false,
    sitesById: new Map(),
    siteList: [],
    edges: [],
    stationsById: new Map(),
    stationNodes: [],
    icNodes: [],
    gspToSiteId: new Map(),
    dnoLanes: [], // [{ id, short, x0, x1 }]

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
    hoveredNode: null,
    hoveredEdge: null,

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
    const W = 1480;
    const H = 2240;
    return [
      120 + ((lon - lonMin) / (lonMax - lonMin)) * (W - 240),
      100 + ((latMax - lat) / (latMax - latMin)) * (H - 200),
    ];
  }

  function buildHierarchyCoordinates() {
    // Allocate horizontal lanes proportionally across the 14 GB DNOs (North -> South)
    const WORLD_X0 = 180;
    const WORLD_X1 = 6180;
    const TOTAL_W = WORLD_X1 - WORLD_X0;

    const dnoWeight = new Map();
    for (const d of DNO_ORDER) dnoWeight.set(d.id, 12);
    for (const s of st.siteList) {
      const did = dnoWeight.has(s.dno_id) ? s.dno_id : 12;
      dnoWeight.set(did, dnoWeight.get(did) + 3);
    }
    for (const dn of st.distNodes) {
      const did = dnoWeight.has(dn.dno_id) ? dn.dno_id : 12;
      dnoWeight.set(did, dnoWeight.get(did) + (dn.tier === "bsp" ? 1.5 : 0.45));
    }

    let sumW = 0;
    for (const v of dnoWeight.values()) sumW += v;

    st.dnoLanes = [];
    const laneByDno = new Map();
    let curX = WORLD_X0;
    for (const d of DNO_ORDER) {
      const w = (dnoWeight.get(d.id) / sumW) * TOTAL_W;
      const lane = { id: d.id, short: d.short, x0: curX, x1: curX + w };
      st.dnoLanes.push(lane);
      laneByDno.set(d.id, lane);
      curX += w;
    }

    // Group ETYS sites by DNO & voltage band
    const sitesByDnoBand = new Map();
    for (const s of st.siteList) {
      const did = laneByDno.has(s.dno_id) ? s.dno_id : 12;
      const bandY =
        s.max_kv >= 380 ? 360 : s.max_kv >= 250 ? 600 : 850;
      s.hy = bandY;
      const key = `${did}|${bandY}`;
      if (!sitesByDnoBand.has(key)) sitesByDnoBand.set(key, []);
      sitesByDnoBand.get(key).push(s);
    }

    for (const [key, list] of sitesByDnoBand.entries()) {
      const [didStr] = key.split("|");
      const lane = laneByDno.get(Number(didStr));
      const pad = Math.min(18, (lane.x1 - lane.x0) * 0.06);
      distributeRowX(list, lane.x0 + pad, lane.x1 - pad, (s) => {
        // North-to-South & West-to-East micro-ordering inside each DNO lane
        const frac = Math.max(0, Math.min(1, (s.gx - 120) / 1240));
        return lane.x0 + pad + frac * (lane.x1 - lane.x0 - 2 * pad);
      });
    }

    // Power stations sit cleanly on the top Generation rail (y = 120) directly above their host ETYS site
    const stationsByDno = new Map();
    for (const sNode of st.stationNodes) {
      sNode.hy = 120;
      const did = laneByDno.has(sNode.host.dno_id) ? sNode.host.dno_id : 12;
      if (!stationsByDno.has(did)) stationsByDno.set(did, []);
      stationsByDno.get(did).push(sNode);
    }
    for (const [did, list] of stationsByDno.entries()) {
      const lane = laneByDno.get(did);
      const pad = 12;
      distributeRowX(list, lane.x0 + pad, lane.x1 - pad, (sNode) => sNode.host.hx);
    }

    // Cross-border Interconnectors sit along the top rail (y = 74) directly above their coastal host
    for (const ic of st.icNodes) {
      ic.hx = ic.host.hx + (ic.dx > 0 ? 14 : -14);
      ic.hy = 68;
      ic.hPts = computeHierarchyArcPoints(ic.hx, ic.hy, ic.host.hx, ic.host.hy);
    }

    // Distribution Tier 4 (132 kV BSPs, y = 1110), Tier 5 (66 kV, y = 1360), Tier 6 (33 kV, y = 1610)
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
        dn.hy = 1110;
        if (!bspsByDno.has(did)) bspsByDno.set(did, []);
        bspsByDno.get(did).push(dn);
      } else if (dn.kv >= 60) {
        dn.hy = 1360;
        if (!p66ByDno.has(did)) p66ByDno.set(did, []);
        p66ByDno.get(did).push(dn);
      } else {
        dn.hy = 1610;
        if (!p33ByDno.has(did)) p33ByDno.set(did, []);
        p33ByDno.get(did).push(dn);
      }
    }

    for (const [did, list] of bspsByDno.entries()) {
      const lane = laneByDno.get(did);
      const pad = 10;
      distributeRowX(list, lane.x0 + pad, lane.x1 - pad, (dn) => {
        const ps = dn.parentSiteId ? st.sitesById.get(dn.parentSiteId) : null;
        return ps ? ps.hx : (lane.x0 + lane.x1) * 0.5;
      });
    }
    for (const [did, list] of p66ByDno.entries()) {
      const lane = laneByDno.get(did);
      const pad = 8;
      distributeRowX(list, lane.x0 + pad, lane.x1 - pad, (dn) => {
        const pb = dn.parentBspId != null ? st.distById.get(dn.parentBspId) : null;
        if (pb) return pb.hx;
        const ps = dn.parentSiteId ? st.sitesById.get(dn.parentSiteId) : null;
        return ps ? ps.hx : (lane.x0 + lane.x1) * 0.5;
      });
    }
    for (const [did, list] of p33ByDno.entries()) {
      const lane = laneByDno.get(did);
      const pad = 6;
      distributeRowX(list, lane.x0 + pad, lane.x1 - pad, (dn) => {
        const pb = dn.parentBspId != null ? st.distById.get(dn.parentBspId) : null;
        if (pb) return pb.hx;
        const ps = dn.parentSiteId ? st.sitesById.get(dn.parentSiteId) : null;
        return ps ? ps.hx : (lane.x0 + lane.x1) * 0.5;
      });
    }

    // Precompute hierarchy edge polylines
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
      const [gx, gy] = projectGeoLonLat(lon, lat);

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
        gx,
        gy,
        hx: gx,
        hy: tier === "bsp" ? 1110 : kv >= 60 ? 1360 : 1610,
      };
      st.distNodes.push(dn);
      st.distById.set(id, dn);
    }

    // Index parent -> children relationships (and inherit parent BSP's site if cross-border)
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
        hy: 360,
        stations: [],
      };
      st.sitesById.set(s.id, node);
      st.siteList.push(node);
    }

    // Gentle collision-repulsion for Geo Schematic layout
    const n = st.siteList.length;
    const minSep = 25;
    const minSepSq = minSep * minSep;
    for (let iter = 0; iter < 30; iter += 1) {
      const fx = new Float64Array(n);
      const fy = new Float64Array(n);
      for (let i = 0; i < n; i += 1) {
        const a = st.siteList[i];
        fx[i] += (a.anchorX - a.gx) * 0.085;
        fy[i] += (a.anchorY - a.gy) * 0.085;
        for (let j = i + 1; j < n; j += 1) {
          const b = st.siteList[j];
          const dx = b.gx - a.gx;
          const dy = b.gy - a.gy;
          const d2 = dx * dx + dy * dy;
          if (d2 < minSepSq && d2 > 0.001) {
            const d = Math.sqrt(d2);
            const push = ((minSep - d) / d) * 0.44;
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

    // Deduplicated transmission circuits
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

    // Attach power stations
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
    const stationsMap = staticStations?.stations || {};

    for (const [sid, sRec] of Object.entries(stationsMap)) {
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

      const sNode = {
        id: sid,
        name: sRec.name || sid,
        fuel: String(sRec.fuel || "OTHER").toUpperCase(),
        capacity_mw: Number(sRec.capacity_mw || 0),
        hostSiteId,
        host,
        gx: host.gx,
        gy: host.gy,
        hx: host.hx,
        hy: 120,
      };
      host.stations.push(sNode);
      st.stationNodes.push(sNode);
      st.stationsById.set(sid, sNode);
    }

    for (const site of st.siteList) {
      const k = site.stations.length;
      if (!k) continue;
      site.stations.sort((a, b) => b.capacity_mw - a.capacity_mw);
      const r = k <= 2 ? 15 : k <= 5 ? 18 : 22;
      for (let i = 0; i < k; i += 1) {
        const ang = -Math.PI * 0.75 + (2 * Math.PI * i) / Math.max(1, k);
        site.stations[i].gx = site.gx + Math.cos(ang) * r;
        site.stations[i].gy = site.gy + Math.sin(ang) * r;
      }
    }

    // 10 cross-border Interconnectors
    st.icNodes = [];
    for (const [code, hint] of Object.entries(IC_LAYOUT_HINTS)) {
      const host = st.sitesById.get(hint.site);
      if (!host) continue;
      const gx = host.gx + hint.dx;
      const gy = host.gy + hint.dy;
      st.icNodes.push({
        code,
        label: hint.label,
        host,
        dx: hint.dx,
        gx,
        gy,
        hx: host.hx,
        hy: 68,
        gPts: computeOctilinearPoints(gx, gy, host.gx, host.gy),
        hPts: computeHierarchyArcPoints(host.hx, 68, host.hx, host.hy),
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

  function fitWholeNetwork(animate = true) {
    if (!st.siteList.length) return;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    if (st.layoutMode === "hierarchy") {
      minX = 100;
      maxX = 6240;
      minY = 40;
      maxY = st.showDist ? 1680 : 940;
    } else {
      for (const s of st.siteList) {
        if (s.gx < minX) minX = s.gx;
        if (s.gx > maxX) maxX = s.gx;
        if (s.gy < minY) minY = s.gy;
        if (s.gy > maxY) maxY = s.gy;
      }
    }

    const padLeft = window.innerWidth > 780 ? (st.layoutMode === "hierarchy" ? 520 : 390) : 30;
    const padRight = window.innerWidth > 780 ? 80 : 30;
    const padTop = 76;
    const padBottom = 105;
    const availW = Math.max(240, st.width - padLeft - padRight);
    const availH = Math.max(240, st.height - padTop - padBottom);
    const spanX = Math.max(200, maxX - minX + 120);
    const spanY = Math.max(200, maxY - minY + 120);
    const z = Math.max(0.14, Math.min(1.6, Math.min(availW / spanX, availH / spanY)));
    const cx = (minX + maxX) * 0.5 - ((padLeft - padRight) * 0.5) / z;
    const cy = (minY + maxY) * 0.5;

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
    const padOffset = window.innerWidth > 900 ? -40 : 0;
    st.targetZoom = Math.max(st.zoom, targetZoom);
    st.targetCamX = wx + padOffset / st.targetZoom;
    st.targetCamY = wy;
    st.animatingCamera = true;
  }

  function resize() {
    const rect = containerEl.getBoundingClientRect();
    st.width = Math.max(300, rect.width || window.innerWidth);
    st.height = Math.max(300, rect.height || window.innerHeight);
    st.dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(st.width * st.dpr);
    canvas.height = Math.round(st.height * st.dpr);
    canvas.style.width = `${st.width}px`;
    canvas.style.height = `${st.height}px`;
  }

  function updateBreadcrumb() {
    if (!breadcrumbEl) return;
    if (!st.selection) {
      breadcrumbEl.textContent =
        st.layoutMode === "hierarchy"
          ? "Voltage Hierarchy (33 kV → 400 kV → Gen) · 4,560 Nodes · Click any node to trace full vertical chain"
          : "GB Geo Single-Line Schematic · 475 ETYS + 855 BSP + 2,956 Primaries · Click any node to trace";
      return;
    }
    breadcrumbEl.textContent = st.selection.chainText || st.selection.label || "Selected node";
  }

  function drawHierarchyBackdrop(pal, w, h) {
    // 1. Horizontal Voltage Tier Bands
    for (let i = 0; i < HIERARCHY_BANDS.length; i += 1) {
      const band = HIERARCHY_BANDS[i];
      if (!st.showDist && (band.id === "bsp" || band.id === "kv66" || band.id === "kv33")) continue;
      const [, sy] = worldToScreen(0, band.y);
      const bandH = 190 * st.zoom;
      if (i % 2 === 0) {
        ctx.fillStyle = pal.bandTint;
        ctx.fillRect(0, sy - bandH * 0.5, w, bandH);
      }
      ctx.beginPath();
      ctx.strokeStyle = pal[band.colorKey] || pal.gridMajor;
      ctx.globalAlpha = 0.24;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 6]);
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;

    // 2. Vertical DNO Region Lane Dividers & Top Labels
    for (let i = 0; i < st.dnoLanes.length; i += 1) {
      const lane = st.dnoLanes[i];
      const [sx0] = worldToScreen(lane.x0, 0);
      const [sx1] = worldToScreen(lane.x1, 0);
      if (sx1 < -20 || sx0 > w + 20) continue;

      ctx.beginPath();
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;
      ctx.moveTo(sx0, 0);
      ctx.lineTo(sx0, h);
      ctx.stroke();

      const midX = (sx0 + sx1) * 0.5;
      const laneW = sx1 - sx0;
      if (laneW >= 42) {
        const [, topY] = worldToScreen(0, 32);
        const labelY = Math.max(66, Math.min(h - 140, topY));
        ctx.font = `700 10px ${pal.fontHead}`;
        ctx.fillStyle = pal.textMuted;
        ctx.globalAlpha = 0.85;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(lane.short.toUpperCase(), midX, labelY);
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawStickyVoltageAxis(pal, h) {
    // Sticky Y-axis pills pinned just right of the left sidebar (desktop) or left edge (mobile/collapsed)
    const panelEl = document.getElementById("panel");
    const panelCollapsed = panelEl?.classList.contains("collapsed");
    const axisX = window.innerWidth > 780 && !panelCollapsed ? 392 : 12;

    for (const band of HIERARCHY_BANDS) {
      if (!st.showDist && (band.id === "bsp" || band.id === "kv66" || band.id === "kv33")) continue;
      const [, sy] = worldToScreen(0, band.y);
      if (sy < 54 || sy > h - 96) continue;
      const col = pal[band.colorKey] || pal.kv400;
      const pillW = 132;
      const pillH = 30;

      ctx.save();
      ctx.fillStyle = pal.axisBg;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.4;
      ctx.fillRect(axisX, sy - pillH * 0.5, pillW, pillH);
      ctx.strokeRect(axisX, sy - pillH * 0.5, pillW, pillH);

      // Left voltage colour bar
      ctx.fillStyle = col;
      ctx.fillRect(axisX, sy - pillH * 0.5, 4, pillH);

      ctx.fillStyle = col;
      ctx.font = `700 10px ${pal.fontHead}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(band.label, axisX + 9, sy - 5);

      ctx.fillStyle = pal.textMuted;
      ctx.font = `500 8.5px ${pal.fontMono}`;
      ctx.fillText(band.sub, axisX + 9, sy + 7);
      ctx.restore();
    }
  }

  function drawFrame() {
    if (!st.visible) return;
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

    st.pulsePhase = (st.pulsePhase + 0.45) % 10000;
    const pal = getThemePalette();
    const w = st.width;
    const h = st.height;
    const isHier = st.layoutMode === "hierarchy";

    ctx.save();
    ctx.scale(st.dpr, st.dpr);

    // 1. Background & Grid / Hierarchy Bands
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);

    if (isHier) {
      drawHierarchyBackdrop(pal, w, h);
    } else {
      const gridStepWorld = st.zoom < 0.5 ? 120 : st.zoom < 1.2 ? 60 : 30;
      const gridPx = gridStepWorld * st.zoom;
      const offX = ((-st.camX * st.zoom + w * 0.5) % gridPx + gridPx) % gridPx;
      const offY = ((-st.camY * st.zoom + h * 0.5) % gridPx + gridPx) % gridPx;
      ctx.beginPath();
      ctx.strokeStyle = pal.grid;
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
    }

    // Build full vertical + horizontal highlighted chain for active selection!
    const selSiteId = st.selection?.siteId || null;
    const selStationId = st.selection?.kind === "station" ? st.selection.id : null;
    const selDistId = st.selection?.kind === "primary" ? Number(st.selection.id) : null;
    const selDistNode = selDistId != null ? st.distById.get(selDistId) || null : null;
    const hasSel = Boolean(selSiteId || selDistNode);

    const connectedSiteIds = new Set();
    const highlightedDistIds = new Set();
    if (selSiteId) connectedSiteIds.add(selSiteId);

    if (selDistNode) {
      highlightedDistIds.add(selDistNode.id);
      // Climb UP: primary -> parent BSP -> parent ETYS/GSP
      if (selDistNode.parentBspId != null) {
        highlightedDistIds.add(selDistNode.parentBspId);
      }
      // Fan DOWN: if BSP selected, illuminate all its child 66/33 kV primaries
      if (selDistNode.tier === "bsp") {
        for (const ch of st.primariesByBspId.get(selDistNode.id) || []) {
          highlightedDistIds.add(ch.id);
        }
      }
    } else if (selSiteId) {
      // Fan DOWN from selected ETYS/GSP to its child BSPs & directly-fed primaries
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
    }

    // 2. Draw Distribution Step-Down Links (GSP -> 132 kV BSP -> 66/33 kV Primary)
    if (st.showDist && st.distNodes.length) {
      ctx.lineWidth = 1;
      for (const dn of st.distNodes) {
        const isHi = highlightedDistIds.has(dn.id);
        if (!isHi && !isHier && st.zoom < 1.15) continue;
        if (!isHi && isHier && st.zoom < 0.32 && dn.tier !== "bsp") continue;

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
          selDistNode &&
          ((dn.id === selDistNode.id) || (selDistNode.parentBspId === dn.id));
        const col = isHi
          ? isUpToSel
            ? pal.inflow
            : pal.outflow
          : dn.tier === "bsp"
            ? pal.kv132
            : dn.kv >= 60
              ? pal.kv66
              : pal.kv33;
        ctx.globalAlpha = hasSel ? (isHi ? 0.92 : 0.05) : dn.tier === "bsp" ? 0.22 : 0.13;
        ctx.strokeStyle = col;
        ctx.lineWidth = isHi ? 2.0 : 0.85;
        ctx.beginPath();
        ctx.moveTo(sx1, sy1);
        if (isHier) {
          const midY = (sy1 + sy2) * 0.5;
          ctx.lineTo(sx1, midY);
          ctx.lineTo(sx2, midY);
        }
        ctx.lineTo(sx2, sy2);
        ctx.stroke();
      }
    }

    // 3. Draw all ETYS Transmission Circuits (400 / 275 / 132 kV / HVDC)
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
      if (isSelEdge) {
        const dir = selEdgeDir.get(e.edge_id);
        strokeColor = dir === "in" ? pal.inflow : dir === "out" ? pal.outflow : pal.textMuted;
      }

      const pts = getEdgePts(e);
      const eLen = getEdgeLen(e);
      const baseWidth = e.hvdc ? 2.5 : e.kv >= 380 ? 2.0 : e.kv >= 250 ? 1.45 : 1.0;
      const lineW =
        (isSelEdge ? baseWidth + 1.5 : isHoverEdge ? baseWidth + 1.1 : baseWidth) *
        Math.min(1.45, Math.max(0.75, st.zoom * 0.95));
      const alpha = hasSel
        ? isSelEdge
          ? 0.96
          : 0.1
        : e.hvdc
          ? 0.88
          : e.kv >= 380
            ? isHier
              ? 0.5
              : 0.72
            : e.kv >= 250
              ? isHier
                ? 0.42
                : 0.56
              : 0.34;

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

      // Live directional flow ticks
      if (absMw >= 20 && (!hasSel || isSelEdge)) {
        const dirPts = rawMw < 0 ? [...pts].reverse() : pts;
        const stepWorld = Math.max(24, 56 / Math.max(0.45, st.zoom));
        const speed = Math.min(2.6, 0.45 + absMw / 900);
        const offset = (st.pulsePhase * speed) % stepWorld;
        ctx.globalAlpha = isSelEdge ? 0.96 : 0.65;
        ctx.fillStyle = isSelEdge ? "#ffffff" : strokeColor;
        for (let d = offset; d < eLen; d += stepWorld) {
          const pt = samplePolylineAt(dirPts, d);
          const [sx, sy] = worldToScreen(pt.x, pt.y);
          if (sx < -20 || sx > w + 20 || sy < -20 || sy > h + 20) continue;
          const r = isSelEdge ? 3.2 : 2.0;
          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(pt.ang);
          ctx.beginPath();
          ctx.moveTo(r * 1.4, 0);
          ctx.lineTo(-r, -r * 0.85);
          ctx.lineTo(-r * 0.4, 0);
          ctx.lineTo(-r, r * 0.85);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }

      if (isSelEdge && absMw >= 1) {
        const mid = samplePolylineAt(pts, eLen * 0.5);
        const [mx, my] = worldToScreen(mid.x, mid.y);
        const dir = selEdgeDir.get(e.edge_id);
        const txt = `${dir === "in" ? "+" : "−"}${Math.round(absMw)} MW`;
        ctx.globalAlpha = 0.96;
        ctx.font = `700 10px ${pal.fontMono}`;
        const tw = ctx.measureText(txt).width + 10;
        ctx.fillStyle = "rgba(7, 13, 22, 0.92)";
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

    // 4. Draw 10 Cross-Border HVDC Interconnectors
    const icByCode = new Map((st.interconnectors || []).map((ic) => [ic.fuel_type, ic]));
    for (const ic of st.icNodes) {
      const liveIc = icByCode.get(ic.code);
      const mw = Number(liveIc?.mw || 0);
      const col = mw > 5 ? pal.kv400 : mw < -5 ? pal.outflow : pal.textMuted;
      const isSelIc = selSiteId && ic.host.id === selSiteId;
      const icPts = isHier ? ic.hPts : ic.gPts;
      ctx.globalAlpha = hasSel ? (isSelIc ? 0.95 : 0.16) : 0.85;
      ctx.beginPath();
      for (let i = 0; i < icPts.length; i += 1) {
        const [sx, sy] = worldToScreen(icPts[i][0], icPts[i][1]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.strokeStyle = col;
      ctx.lineWidth = isSelIc ? 2.6 : 1.7;
      ctx.stroke();

      const [ix, iy] = worldToScreen(...getNodeXY(ic));
      ctx.fillStyle = pal.nodeFill;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.5;
      ctx.fillRect(ix - 5, iy - 5, 10, 10);
      ctx.strokeRect(ix - 5, iy - 5, 10, 10);

      if (st.zoom >= 0.34 || isSelIc) {
        ctx.font = `600 9.5px ${pal.fontMono}`;
        ctx.fillStyle = col;
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        const mwLabel = Math.abs(mw) >= 5 ? `${mw > 0 ? "+" : "−"}${Math.round(Math.abs(mw))} MW` : "0 MW";
        ctx.fillText(`${ic.label} · ${mwLabel}`, ix, iy - 7);
      }
    }

    // 5. Draw Power Stations (Top rail in Hierarchy, satellites in Geo)
    if (st.showStations) {
      for (const sNode of st.stationNodes) {
        const isHostSel = selSiteId && sNode.hostSiteId === selSiteId;
        const isMeSel = selStationId && sNode.id === selStationId;
        if (!isHier && st.zoom < 0.62 && !isHostSel && !isMeSel) continue;

        const liveSt = st.liveStationsById.get(sNode.id);
        const mw = Number(liveSt?.mw || 0);
        const active = Math.abs(mw) > 0.5;
        const col = getFuelColor(sNode.fuel);
        const [sx, sy] = worldToScreen(...getNodeXY(sNode));
        const [hx, hy] = worldToScreen(...getNodeXY(sNode.host));
        if (sx < -30 || sx > w + 30 || sy < -30 || sy > h + 30) continue;

        ctx.globalAlpha = hasSel ? (isHostSel || isMeSel ? 0.96 : 0.08) : active ? (isHier ? 0.72 : 0.85) : 0.25;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        if (isHier) {
          const midY = (sy + hy) * 0.5;
          ctx.lineTo(sx, midY);
          ctx.lineTo(hx, midY);
        }
        ctx.lineTo(hx, hy);
        ctx.strokeStyle = mw < -0.5 ? pal.outflow : col;
        ctx.lineWidth = isMeSel ? 2.4 : isHostSel ? 1.8 : 0.9;
        ctx.stroke();

        const r =
          Math.max(2.4, Math.min(7.0, 2.3 + Math.sqrt(Math.max(10, sNode.capacity_mw || 20)) * 0.11)) *
          (isMeSel ? 1.35 : 1.0);
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fillStyle = active ? col : pal.nodeFill;
        ctx.fill();
        ctx.strokeStyle = isMeSel ? "#ffffff" : col;
        ctx.lineWidth = isMeSel ? 2.0 : 1.1;
        ctx.stroke();

        if (isMeSel || (isHostSel && st.zoom >= 0.55) || st.zoom >= 1.35) {
          ctx.font = `600 9px ${pal.fontMono}`;
          ctx.fillStyle = pal.text;
          ctx.textAlign = isHier ? "center" : "left";
          ctx.textBaseline = isHier ? "bottom" : "middle";
          const tag = active ? `${sNode.name} (${mw > 0 ? "+" : "−"}${Math.round(Math.abs(mw))} MW)` : sNode.name;
          ctx.fillText(tag, isHier ? sx : sx + r + 4, isHier ? sy - r - 3 : sy);
        }
      }
    }

    // 6. Draw Distribution Nodes (855 132 kV BSPs + 233 66 kV + 2,723 33 kV Primaries!)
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
          (dn.tier === "bsp" ? 2.8 : dn.kv >= 60 ? 2.2 : 1.8) *
          (isMeSel ? 1.8 : isHi ? 1.3 : Math.min(1.4, Math.max(0.7, st.zoom * 0.9)));

        ctx.globalAlpha = hasSel ? (isHi || isHover ? 0.98 : 0.14) : dn.tier === "bsp" ? 0.82 : 0.65;
        ctx.fillStyle = isMeSel ? "#ffffff" : col;
        ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
        if (isMeSel || isHover) {
          ctx.strokeStyle = pal.reticle;
          ctx.lineWidth = 1.6;
          ctx.strokeRect(sx - r - 2, sy - r - 2, (r + 2) * 2, (r + 2) * 2);
        }

        if (isMeSel || isHover || (isHi && st.zoom >= 0.65) || (dn.tier === "bsp" && st.zoom >= 1.5) || st.zoom >= 2.4) {
          ctx.globalAlpha = 0.95;
          ctx.font = `${isMeSel ? "700 10px" : "500 8.5px"} ${pal.fontHead}`;
          ctx.fillStyle = isMeSel ? "#ffffff" : pal.text;
          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          ctx.fillText(dn.name, sx, sy + r + 3);
        }
      }
    }

    // 7. Draw all 475 ETYS / GSP Supergrid Nodes
    for (const s of st.siteList) {
      const [sx, sy] = worldToScreen(...getNodeXY(s));
      if (sx < -30 || sx > w + 30 || sy < -30 || sy > h + 30) continue;

      const isSel = selSiteId === s.id;
      const isConn = connectedSiteIds.has(s.id);
      const isHover = st.hoveredNode?.kind === "site" && st.hoveredNode.node.id === s.id;
      const col = s.is_gsp ? pal.gsp : s.max_kv >= 380 ? pal.kv400 : s.max_kv >= 250 ? pal.kv275 : pal.kv132;
      const r = (s.max_kv >= 380 ? 4.4 : s.max_kv >= 250 ? 3.5 : 2.9) * Math.min(1.45, Math.max(0.75, st.zoom * 0.95));

      ctx.globalAlpha = hasSel ? (isSel || isConn ? 1.0 : 0.16) : 0.94;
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

      const showLabel =
        isSel ||
        isHover ||
        (hasSel && isConn) ||
        st.zoom >= 1.1 ||
        (!isHier && st.zoom >= 0.72 && s.max_kv >= 380) ||
        (isHier && st.zoom >= 0.55 && s.max_kv >= 380);
      if (showLabel) {
        ctx.globalAlpha = isSel || isHover ? 1.0 : hasSel ? 0.92 : 0.82;
        ctx.font = `${isSel ? "700 11px" : "600 9.5px"} ${pal.fontHead}`;
        ctx.fillStyle = isSel ? "#ffffff" : pal.text;
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.fillText(s.name, sx, sy - r - 4);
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
    if (st.rafId != null) return;
    st.rafId = requestAnimationFrame(drawFrame);
  }

  function stopLoop() {
    if (st.rafId != null) {
      cancelAnimationFrame(st.rafId);
      st.rafId = null;
    }
  }

  function hitTest(sx, sy) {
    const [wx, wy] = screenToWorld(sx, sy);
    const nodeTol = 12 / st.zoom;

    // 1. ETYS/GSP nodes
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

    // 2. Power stations
    if (st.showStations && (st.layoutMode === "hierarchy" || st.zoom >= 0.62 || st.selection?.siteId)) {
      let bestSt = null;
      let bestStD = 10 / st.zoom;
      for (const sNode of st.stationNodes) {
        const [nx, ny] = getNodeXY(sNode);
        const d = Math.hypot(wx - nx, wy - ny);
        if (d < bestStD) {
          bestStD = d;
          bestSt = sNode;
        }
      }
      if (bestSt) return { kind: "station", node: bestSt };
    }

    // 3. Distribution BSPs & 66/33 kV Primaries
    if (st.showDist && st.distNodes.length) {
      let bestDist = null;
      let bestDistD = 9 / st.zoom;
      for (const dn of st.distNodes) {
        if (st.layoutMode !== "hierarchy" && st.zoom < (dn.tier === "bsp" ? 0.9 : 1.65)) continue;
        const [nx, ny] = getNodeXY(dn);
        const d = Math.hypot(wx - nx, wy - ny);
        if (d < bestDistD) {
          bestDistD = d;
          bestDist = dn;
        }
      }
      if (bestDist) return { kind: "dist", node: bestDist };
    }

    // 4. Transmission edges
    let bestEdge = null;
    let bestEdgeD = 7 / st.zoom;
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

  function showTooltip(sx, sy, hit) {
    if (!tooltipEl) return;
    if (!hit) {
      tooltipEl.hidden = true;
      return;
    }
    let html = "";
    if (hit.kind === "site") {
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

  // Pan, zoom, and click handlers
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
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
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    if (sx < 0 || sy < 0 || sx > rect.width || sy > rect.height) {
      if (tooltipEl) tooltipEl.hidden = true;
      return;
    }
    const hit = hitTest(sx, sy);
    st.hoveredNode = hit && hit.kind !== "edge" ? hit : null;
    st.hoveredEdge = hit?.kind === "edge" ? hit.edge : null;
    canvas.style.cursor = hit ? "pointer" : "grab";
    showTooltip(sx, sy, hit);
  });

  window.addEventListener("mouseup", (e) => {
    if (!st.dragging) return;
    st.dragging = false;
    canvas.style.cursor = "grab";
    if (!st.dragMoved && st.visible) {
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const hit = hitTest(sx, sy);
      if (hit?.kind === "site") {
        const s = hit.node;
        if (s.is_gsp && s.gsp_ids?.length) callbacks.onSelectGsp?.(s.gsp_ids[0]);
        else callbacks.onSelectEtysSub?.(s.id);
      } else if (hit?.kind === "station") {
        callbacks.onSelectStation?.(hit.node.id);
      } else if (hit?.kind === "dist") {
        callbacks.onSelectPrimarySub?.(hit.node.id);
      } else if (!hit) {
        callbacks.onClearSelection?.();
      }
    }
  });

  // Search across ALL 4,560 nodes (ETYS, GSPs, Power Stations, BSPs, and 66/33 kV Primaries!)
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
        const [wx, wy] = getNodeXY(m.node);
        focusWorldPoint(wx, wy, m.kind === "dist" ? 1.9 : 1.45);
        if (m.kind === "gsp") callbacks.onSelectGsp?.(m.id);
        else if (m.kind === "etys") callbacks.onSelectEtysSub?.(m.id);
        else if (m.kind === "station") callbacks.onSelectStation?.(m.id);
        else if (m.kind === "dist") callbacks.onSelectPrimarySub?.(m.id);
      });
    });
  }

  function setLayoutMode(nextMode) {
    const mode = nextMode === "hierarchy" ? "hierarchy" : "geo";
    if (st.layoutMode === mode) return;
    st.layoutMode = mode;
    modeGeoBtn?.classList.toggle("active", mode === "geo");
    modeHierBtn?.classList.toggle("active", mode === "hierarchy");
    updateBreadcrumb();
    if (st.selection) {
      focusCurrentSelection();
    } else {
      fitWholeNetwork(true);
    }
  }

  function focusCurrentSelection() {
    if (!st.selection || !st.layoutBuilt) return;
    if (st.selection.kind === "primary") {
      const dn = st.distById.get(Number(st.selection.id));
      if (dn) {
        const [wx, wy] = getNodeXY(dn);
        focusWorldPoint(wx, wy, st.layoutMode === "hierarchy" ? 1.15 : 1.9);
        return;
      }
    }
    if (st.selection.kind === "station") {
      const sNode = st.stationsById.get(st.selection.id);
      if (sNode) {
        const [wx, wy] = getNodeXY(sNode);
        focusWorldPoint(wx, wy, st.layoutMode === "hierarchy" ? 1.05 : 1.8);
        return;
      }
    }
    const site = st.selection.siteId ? st.sitesById.get(st.selection.siteId) : null;
    if (site) {
      const [wx, wy] = getNodeXY(site);
      focusWorldPoint(wx, wy, st.layoutMode === "hierarchy" ? 0.95 : 1.6);
    }
  }

  searchInput?.addEventListener("input", (e) => renderSearchResults(e.target.value));
  searchInput?.addEventListener("blur", () => {
    setTimeout(() => {
      if (searchResultsEl) searchResultsEl.hidden = true;
    }, 180);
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
        if (st.layoutBuilt && !st.selection) {
          fitWholeNetwork(false);
        } else if (st.layoutBuilt && st.selection) {
          focusCurrentSelection();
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
      } else if (st.layoutBuilt && !st.distBuilt && primarySubsData) {
        buildDistributionNodes(primarySubsData);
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
      updateBreadcrumb();
      if (autoFocus && st.visible && st.layoutBuilt && sel) {
        focusCurrentSelection();
      }
    },

    focusSelection: focusCurrentSelection,
  };
}
