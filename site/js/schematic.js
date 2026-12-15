/**
 * Interactive Full-Network GB Electricity Schematic View.
 *
 * Renders the complete 475-site / 1,128-circuit ETYS GB transmission network,
 * 3 domestic HVDC links, 10 cross-border interconnectors, and attached power
 * stations as a clean, de-overlapped octilinear (45°/90°) control-room
 * single-line diagram with live DC power-flow animation, pan/zoom, search,
 * and bidirectional selection sync with the MapLibre view and Inspector Drawer.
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

const THEME_PALETTES = {
  ftl: {
    bg: "#08101a",
    grid: "rgba(74, 216, 255, 0.055)",
    gridMajor: "rgba(74, 216, 255, 0.11)",
    text: "#e8f4ff",
    textMuted: "#7fa4c4",
    kv400: "#4ad8ff",
    kv275: "#a78bfa",
    kv132: "#2dd4bf",
    hvdc: "#e879f9",
    inflow: "#58f258",
    outflow: "#f7b538",
    reticle: "#58f258",
    nodeFill: "#0d1a29",
    fontHead: '"Chakra Petch", sans-serif',
    fontMono: '"Share Tech Mono", ui-monospace, monospace',
  },
  lcars: {
    bg: "#040508",
    grid: "rgba(242, 166, 90, 0.055)",
    gridMajor: "rgba(143, 168, 232, 0.11)",
    text: "#f6efe2",
    textMuted: "#b6abc9",
    kv400: "#7ec8e3",
    kv275: "#b988c9",
    kv132: "#8fa8e8",
    hvdc: "#f2a65a",
    inflow: "#7ec8e3",
    outflow: "#f2a65a",
    reticle: "#f2a65a",
    nodeFill: "#0b0c14",
    fontHead: '"Antonio", sans-serif',
    fontMono: '"Antonio", sans-serif',
  },
  standard: {
    bg: "#0b0f17",
    grid: "rgba(148, 163, 184, 0.05)",
    gridMajor: "rgba(148, 163, 184, 0.1)",
    text: "#f1f5f9",
    textMuted: "#94a3b8",
    kv400: "#38bdf8",
    kv275: "#a78bfa",
    kv132: "#2dd4bf",
    hvdc: "#e879f9",
    inflow: "#34d399",
    outflow: "#fb923c",
    reticle: "#38bdf8",
    nodeFill: "#111827",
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
  // Clean 45-degree metro/schematic dogleg: straight segment then 45° diagonal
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

export function createSchematicController(containerEl, callbacks = {}) {
  const canvas = containerEl?.querySelector("#schematic-canvas");
  const tooltipEl = containerEl?.querySelector("#schematic-tooltip");
  const searchInput = containerEl?.querySelector("#schematic-search-input");
  const searchResultsEl = containerEl?.querySelector("#schematic-search-results");
  const zoomInBtn = containerEl?.querySelector("#schematic-zoom-in");
  const zoomOutBtn = containerEl?.querySelector("#schematic-zoom-out");
  const fitBtn = containerEl?.querySelector("#schematic-fit-btn");
  const toggle132Btn = containerEl?.querySelector("#schematic-132-btn");
  const toggleStationsBtn = containerEl?.querySelector("#schematic-stations-btn");
  const backToMapBtn = containerEl?.querySelector("#schematic-back-map-btn");
  const breadcrumbEl = containerEl?.querySelector("#schematic-breadcrumb");

  if (!canvas) {
    return {
      setVisible() {},
      setData() {},
      setSelection() {},
      focusSelection() {},
      isVisible: () => false,
    };
  }

  const ctx = canvas.getContext("2d");

  const st = {
    visible: false,
    width: 1200,
    height: 800,
    dpr: Math.min(window.devicePixelRatio || 1, 2),
    // World camera transform: screenX = (worldX - camX) * zoom + width/2
    camX: 700,
    camY: 1100,
    zoom: 0.42,
    targetCamX: 700,
    targetCamY: 1100,
    targetZoom: 0.42,
    animatingCamera: false,

    // Toggleable schematic layers
    show132: true,
    showStations: true,

    // Raw & laid-out graph data
    layoutBuilt: false,
    sitesById: new Map(),
    siteList: [],
    edges: [], // deduplicated physical corridors between sites
    stationsById: new Map(),
    stationNodes: [], // laid out satellite stations
    icNodes: [],
    gspToSiteId: new Map(),

    // Live telemetry
    corridorFlows: {},
    etysSiteFlows: {},
    gspDemand: {},
    interconnectors: [],
    liveStationsById: new Map(),

    // Selection & hover
    selection: null, // { kind: 'etys'|'gsp'|'station'|'primary', id, siteId, label, chainText }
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

  function buildLayout(etysSites, flowModel, gspsList, staticStations, spursGeoJson) {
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

    // 1. Project GB lon/lat onto a schematic canvas (~1400 x 2100) with gentle E-W expansion
    const lonMin = -6.6;
    const lonMax = 2.0;
    const latMin = 49.9;
    const latMax = 60.4;
    const W = 1480;
    const H = 2240;

    for (const s of etysSites) {
      const lon = Number(s.lon);
      const lat = Number(s.lat);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      const ax = 120 + ((lon - lonMin) / (lonMax - lonMin)) * (W - 240);
      const ay = 100 + ((latMax - lat) / (latMax - latMin)) * (H - 200);
      const node = {
        id: s.id,
        name: s.name || s.id,
        max_kv: Number(s.max_kv || 132),
        is_gsp: Boolean(s.is_gsp),
        gsp_ids: Array.isArray(s.gsp_ids) ? s.gsp_ids : [],
        circuits: Array.isArray(s.circuits) ? s.circuits : [],
        anchorX: ax,
        anchorY: ay,
        x: ax,
        y: ay,
        stations: [],
      };
      st.sitesById.set(s.id, node);
      st.siteList.push(node);
    }

    // 2. Gentle collision-repulsion + anchor spring so London/Manchester/Central Belt fan out cleanly
    const n = st.siteList.length;
    const minSep = 25;
    const minSepSq = minSep * minSep;
    for (let iter = 0; iter < 30; iter += 1) {
      const fx = new Float64Array(n);
      const fy = new Float64Array(n);
      for (let i = 0; i < n; i += 1) {
        const a = st.siteList[i];
        // Pull back gently toward true geographic anchor
        fx[i] += (a.anchorX - a.x) * 0.085;
        fy[i] += (a.anchorY - a.y) * 0.085;
        for (let j = i + 1; j < n; j += 1) {
          const b = st.siteList[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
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
        st.siteList[i].x += Math.max(-12, Math.min(12, fx[i]));
        st.siteList[i].y += Math.max(-12, Math.min(12, fy[i]));
      }
    }

    // 3. Build unique deduplicated circuit list with precomputed octilinear polylines
    const seenEdges = new Set();
    for (const s of st.siteList) {
      for (const c of s.circuits) {
        const eid = Number(c.edge_id);
        if (seenEdges.has(eid)) continue;
        const peer = st.sitesById.get(c.peer_site_id);
        if (!peer) continue;
        seenEdges.add(eid);
        // Orient edge from sign > 0 side -> sign < 0 side so positive corridor_flows[eid] flows u -> v
        const sign = Number(c.sign || 1);
        const uNode = sign >= 0 ? s : peer;
        const vNode = sign >= 0 ? peer : s;
        const pts = computeOctilinearPoints(uNode.x, uNode.y, vNode.x, vNode.y);
        st.edges.push({
          edge_id: eid,
          u: uNode,
          v: vNode,
          kv: Number(c.kv || 400),
          hvdc: Boolean(c.hvdc),
          circuits: Number(c.circuits || 1),
          cap_mw: Number(c.cap_mw || 1800),
          name: `${uNode.name} – ${vNode.name}`,
          pts,
          len: polylineLength(pts),
        });
      }
    }

    // 4. Attach power stations as satellite nodes around their host ETYS site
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
      // Resolve host ETYS site: prefer spur target if ETYS/GSP, else flow_model station_bus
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
        x: host.x,
        y: host.y,
      };
      host.stations.push(sNode);
      st.stationNodes.push(sNode);
      st.stationsById.set(sid, sNode);
    }

    // Fan satellites neatly around each host ETYS site
    for (const site of st.siteList) {
      const k = site.stations.length;
      if (!k) continue;
      site.stations.sort((a, b) => b.capacity_mw - a.capacity_mw);
      const r = k <= 2 ? 15 : k <= 5 ? 18 : 22;
      for (let i = 0; i < k; i += 1) {
        const ang = -Math.PI * 0.75 + (2 * Math.PI * i) / Math.max(1, k);
        site.stations[i].x = site.x + Math.cos(ang) * r;
        site.stations[i].y = site.y + Math.sin(ang) * r;
      }
    }

    // 5. Place the 10 cross-border HVDC interconnectors around the perimeter
    st.icNodes = [];
    for (const [code, hint] of Object.entries(IC_LAYOUT_HINTS)) {
      const host = st.sitesById.get(hint.site);
      if (!host) continue;
      st.icNodes.push({
        code,
        label: hint.label,
        host,
        x: host.x + hint.dx,
        y: host.y + hint.dy,
        pts: computeOctilinearPoints(host.x + hint.dx, host.y + hint.dy, host.x, host.y),
      });
    }

    st.layoutBuilt = true;
    fitWholeNetwork(false);
  }

  function fitWholeNetwork(animate = true) {
    if (!st.siteList.length) return;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const s of st.siteList) {
      if (s.x < minX) minX = s.x;
      if (s.x > maxX) maxX = s.x;
      if (s.y < minY) minY = s.y;
      if (s.y > maxY) maxY = s.y;
    }
    const padLeft = window.innerWidth > 780 ? 390 : 30;
    const padRight = window.innerWidth > 780 ? 80 : 30;
    const padTop = 76;
    const padBottom = 80;
    const availW = Math.max(240, st.width - padLeft - padRight);
    const availH = Math.max(240, st.height - padTop - padBottom);
    const spanX = Math.max(200, maxX - minX + 120);
    const spanY = Math.max(200, maxY - minY + 120);
    const z = Math.max(0.18, Math.min(1.6, Math.min(availW / spanX, availH / spanY)));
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

  function focusWorldPoint(wx, wy, targetZoom = 1.65) {
    const padOffset = window.innerWidth > 900 ? -20 : 0;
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
      breadcrumbEl.textContent = "GB Transmission Single-Line Schematic · 475 Sites · Click any node to trace";
      return;
    }
    breadcrumbEl.textContent = st.selection.chainText || st.selection.label || "Selected node";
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

    ctx.save();
    ctx.scale(st.dpr, st.dpr);

    // 1. Background & blueprint grid
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);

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

    // Determine active highlighted site & adjacent edges/peers
    const selSiteId = st.selection?.siteId || null;
    const selStationId = st.selection?.kind === "station" ? st.selection.id : null;
    const hasSel = Boolean(selSiteId);
    const connectedSiteIds = new Set();
    if (selSiteId) connectedSiteIds.add(selSiteId);

    // Pre-scan edges connected to selSiteId
    const selEdgeDir = new Map();
    if (selSiteId) {
      for (const e of st.edges) {
        if (e.u.id === selSiteId || e.v.id === selSiteId) {
          const rawMw = Number(st.corridorFlows[String(e.edge_id)] || 0);
          // Positive flow goes u -> v
          const isLeaving = (e.u.id === selSiteId && rawMw > 0.5) || (e.v.id === selSiteId && rawMw < -0.5);
          const isArriving = (e.v.id === selSiteId && rawMw > 0.5) || (e.u.id === selSiteId && rawMw < -0.5);
          selEdgeDir.set(e.edge_id, isArriving ? "in" : isLeaving ? "out" : "idle");
          connectedSiteIds.add(e.u.id);
          connectedSiteIds.add(e.v.id);
        }
      }
    }

    // 2. Draw all transmission circuits (octilinear metro-schematic routing)
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const e of st.edges) {
      if (!st.show132 && !e.hvdc && e.kv <= 132 && !selEdgeDir.has(e.edge_id)) continue;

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

      const baseWidth = e.hvdc ? 2.6 : e.kv >= 380 ? 2.1 : e.kv >= 250 ? 1.5 : 1.05;
      const lineW = (isSelEdge ? baseWidth + 1.5 : isHoverEdge ? baseWidth + 1.1 : baseWidth) * Math.min(1.5, Math.max(0.75, st.zoom * 0.9));
      const alpha = hasSel
        ? isSelEdge
          ? 0.96
          : 0.14
        : e.hvdc
          ? 0.9
          : e.kv >= 380
            ? 0.72
            : e.kv >= 250
              ? 0.56
              : 0.36;

      ctx.beginPath();
      for (let i = 0; i < e.pts.length; i += 1) {
        const [sx, sy] = worldToScreen(e.pts[i][0], e.pts[i][1]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = lineW;
      if (e.hvdc) ctx.setLineDash([7, 4]);
      ctx.stroke();
      if (e.hvdc) ctx.setLineDash([]);

      // Live directional flow ticks along active corridors
      if (absMw >= 15 && (!hasSel || isSelEdge)) {
        const dirPts = rawMw < 0 ? [...e.pts].reverse() : e.pts;
        const stepWorld = Math.max(22, 48 / Math.max(0.5, st.zoom));
        const speed = Math.min(2.6, 0.45 + absMw / 900);
        const offset = (st.pulsePhase * speed) % stepWorld;
        ctx.globalAlpha = isSelEdge ? 0.95 : 0.72;
        ctx.fillStyle = isSelEdge ? "#ffffff" : strokeColor;
        for (let d = offset; d < e.len; d += stepWorld) {
          const pt = samplePolylineAt(dirPts, d);
          const [sx, sy] = worldToScreen(pt.x, pt.y);
          if (sx < -20 || sx > w + 20 || sy < -20 || sy > h + 20) continue;
          const r = isSelEdge ? 3.2 : 2.1;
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

      // On highlighted spotlight edges, draw live MW tag at midpoint
      if (isSelEdge && absMw >= 1) {
        const mid = samplePolylineAt(e.pts, e.len * 0.5);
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

    // 3. Draw 10 cross-border Interconnectors
    const icByCode = new Map((st.interconnectors || []).map((ic) => [ic.fuel_type, ic]));
    for (const ic of st.icNodes) {
      const liveIc = icByCode.get(ic.code);
      const mw = Number(liveIc?.mw || 0);
      const isImp = mw > 5;
      const isExp = mw < -5;
      const col = isImp ? pal.kv400 : isExp ? pal.outflow : pal.textMuted;
      const isSelIc = selSiteId && ic.host.id === selSiteId;
      ctx.globalAlpha = hasSel ? (isSelIc ? 0.95 : 0.2) : 0.85;
      ctx.beginPath();
      for (let i = 0; i < ic.pts.length; i += 1) {
        const [sx, sy] = worldToScreen(ic.pts[i][0], ic.pts[i][1]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.strokeStyle = col;
      ctx.lineWidth = isSelIc ? 2.8 : 1.9;
      ctx.stroke();

      const [ix, iy] = worldToScreen(ic.x, ic.y);
      ctx.fillStyle = pal.nodeFill;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.rect(ix - 5, iy - 5, 10, 10);
      ctx.fill();
      ctx.stroke();

      if (st.zoom >= 0.36 || isSelIc) {
        ctx.font = `600 10px ${pal.fontMono}`;
        ctx.fillStyle = col;
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        const mwLabel = Math.abs(mw) >= 5 ? `${mw > 0 ? "+" : "−"}${Math.round(Math.abs(mw))} MW` : "0 MW";
        ctx.fillText(`${ic.label} · ${mwLabel}`, ix, iy - 7);
      }
    }

    // 4. Draw Power Station satellites (when toggled on and zoomed in, OR connected to selected site)
    if (st.showStations) {
      for (const sNode of st.stationNodes) {
        const isHostSel = selSiteId && sNode.hostSiteId === selSiteId;
        const isMeSel = selStationId && sNode.id === selStationId;
        if (st.zoom < 0.62 && !isHostSel && !isMeSel) continue;

        const liveSt = st.liveStationsById.get(sNode.id);
        const mw = Number(liveSt?.mw || 0);
        const active = Math.abs(mw) > 0.5;
        const col = getFuelColor(sNode.fuel);
        const [sx, sy] = worldToScreen(sNode.x, sNode.y);
        const [hx, hy] = worldToScreen(sNode.host.x, sNode.host.y);
        if (sx < -30 || sx > w + 30 || sy < -30 || sy > h + 30) continue;

        ctx.globalAlpha = hasSel ? (isHostSel || isMeSel ? 0.96 : 0.12) : active ? 0.85 : 0.32;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(hx, hy);
        ctx.strokeStyle = mw < -0.5 ? pal.outflow : col;
        ctx.lineWidth = isMeSel ? 2.4 : isHostSel ? 1.7 : 1.0;
        ctx.stroke();

        const r = Math.max(
          2.6,
          Math.min(7.5, 2.5 + Math.sqrt(Math.max(10, sNode.capacity_mw || 20)) * 0.12)
        ) * (isMeSel ? 1.35 : 1.0);
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fillStyle = active ? col : pal.nodeFill;
        ctx.fill();
        ctx.strokeStyle = isMeSel ? "#ffffff" : col;
        ctx.lineWidth = isMeSel ? 2.0 : 1.1;
        ctx.stroke();

        if (isMeSel || (isHostSel && st.zoom >= 0.75) || st.zoom >= 1.55) {
          ctx.font = `600 9.5px ${pal.fontMono}`;
          ctx.fillStyle = pal.text;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          const tag = active ? `${sNode.name} (${mw > 0 ? "+" : "−"}${Math.round(Math.abs(mw))} MW)` : sNode.name;
          ctx.fillText(tag, sx + r + 4, sy);
        }
      }
    }

    // 5. Draw all 475 ETYS / GSP busbar nodes
    for (const s of st.siteList) {
      if (!st.show132 && s.max_kv <= 132 && !s.is_gsp && !connectedSiteIds.has(s.id)) continue;
      const [sx, sy] = worldToScreen(s.x, s.y);
      if (sx < -30 || sx > w + 30 || sy < -30 || sy > h + 30) continue;

      const isSel = selSiteId === s.id;
      const isConn = connectedSiteIds.has(s.id);
      const isHover = st.hoveredNode?.kind === "site" && st.hoveredNode.node.id === s.id;
      const col = s.is_gsp ? "#e879f9" : s.max_kv >= 380 ? pal.kv400 : s.max_kv >= 250 ? pal.kv275 : pal.kv132;
      const r = (s.max_kv >= 380 ? 4.4 : s.max_kv >= 250 ? 3.5 : 2.7) * Math.min(1.45, Math.max(0.8, st.zoom * 0.95));

      ctx.globalAlpha = hasSel ? (isSel || isConn ? 1.0 : 0.18) : 0.92;
      ctx.fillStyle = isSel ? col : pal.nodeFill;
      ctx.strokeStyle = isSel || isHover ? "#ffffff" : col;
      ctx.lineWidth = isSel ? 2.2 : isHover ? 1.8 : 1.4;

      if (s.is_gsp) {
        // Diamond busbar symbol for GSPs
        ctx.beginPath();
        ctx.moveTo(sx, sy - r * 1.25);
        ctx.lineTo(sx + r * 1.25, sy);
        ctx.lineTo(sx, sy + r * 1.25);
        ctx.lineTo(sx - r * 1.25, sy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        // Busbar rectangle/circle for ETYS substations
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Pulsing target reticle on selected node
      if (isSel) {
        const pulseR = r + 7 + Math.sin(st.pulsePhase * 0.14) * 3;
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = pal.reticle;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(sx, sy, pulseR, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Labels for major 400 kV hubs, zoomed-in nodes, or connected spotlight nodes
      const showLabel =
        isSel ||
        isHover ||
        (hasSel && isConn) ||
        (st.zoom >= 1.15) ||
        (st.zoom >= 0.72 && s.max_kv >= 380) ||
        (st.zoom >= 0.48 && s.max_kv >= 380 && s.circuits.length >= 4);
      if (showLabel) {
        ctx.globalAlpha = isSel || isHover ? 1.0 : hasSel ? 0.92 : 0.82;
        ctx.font = `${isSel ? "700 11px" : "600 9.5px"} ${pal.fontHead}`;
        ctx.fillStyle = isSel ? "#ffffff" : pal.text;
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.fillText(s.name, sx, sy - r - 4);
      }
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

    // 1. Check ETYS/GSP nodes first
    let bestSite = null;
    let bestSiteD = nodeTol;
    for (const s of st.siteList) {
      if (!st.show132 && s.max_kv <= 132 && !s.is_gsp) continue;
      const d = Math.hypot(wx - s.x, wy - s.y);
      if (d < bestSiteD) {
        bestSiteD = d;
        bestSite = s;
      }
    }
    if (bestSite) return { kind: "site", node: bestSite };

    // 2. Check satellite power stations
    if (st.showStations && (st.zoom >= 0.62 || st.selection?.siteId)) {
      let bestSt = null;
      let bestStD = 10 / st.zoom;
      for (const sNode of st.stationNodes) {
        const d = Math.hypot(wx - sNode.x, wy - sNode.y);
        if (d < bestStD) {
          bestStD = d;
          bestSt = sNode;
        }
      }
      if (bestSt) return { kind: "station", node: bestSt };
    }

    // 3. Check edges for hover tooltips
    let bestEdge = null;
    let bestEdgeD = 7 / st.zoom;
    for (const e of st.edges) {
      if (!st.show132 && !e.hvdc && e.kv <= 132) continue;
      const d = pointToPolylineDist(wx, wy, e.pts);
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
      const meta = s.is_gsp ? `GSP · ${s.max_kv} kV` : `ETYS ${s.max_kv} kV`;
      html = `
        <div class="popup-name">${escapeHtml(s.name)}</div>
        <div class="popup-meta">${escapeHtml(meta)} · ${s.circuits.length} circuits</div>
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
    tooltipEl.style.left = `${Math.min(st.width - 240, sx + 14)}px`;
    tooltipEl.style.top = `${Math.min(st.height - 90, sy + 14)}px`;
  }

  // Mouse & wheel interactions
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const [wxBefore, wyBefore] = screenToWorld(sx, sy);
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    st.zoom = Math.max(0.18, Math.min(4.5, st.zoom * factor));
    st.targetZoom = st.zoom;
    st.camX = wxBefore - (sx - st.width * 0.5) / st.zoom;
    st.camY = wyBefore - (sy - st.height * 0.5) / st.zoom;
    st.targetCamX = st.camX;
    st.targetCamY = st.camY;
    st.animatingCamera = false;
  }, { passive: false });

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
    st.hoveredNode = hit && (hit.kind === "site" || hit.kind === "station") ? hit : null;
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
        if (s.is_gsp && s.gsp_ids?.length) {
          callbacks.onSelectGsp?.(s.gsp_ids[0]);
        } else {
          callbacks.onSelectEtysSub?.(s.id);
        }
      } else if (hit?.kind === "station") {
        callbacks.onSelectStation?.(hit.node.id);
      } else if (!hit) {
        callbacks.onClearSelection?.();
      }
    }
  });

  // Search box inside schematic toolbar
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
          x: s.x,
          y: s.y,
        });
      }
      if (matches.length >= 10) break;
    }
    if (matches.length < 10) {
      for (const sNode of st.stationNodes) {
        if (sNode.name.toLowerCase().includes(q)) {
          matches.push({
            kind: "station",
            id: sNode.id,
            label: sNode.name,
            meta: `${getFuelLabel(sNode.fuel)} → ${sNode.host.name}`,
            x: sNode.x,
            y: sNode.y,
          });
        }
        if (matches.length >= 12) break;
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
        focusWorldPoint(m.x, m.y, 1.75);
        if (m.kind === "gsp") callbacks.onSelectGsp?.(m.id);
        else if (m.kind === "etys") callbacks.onSelectEtysSub?.(m.id);
        else if (m.kind === "station") callbacks.onSelectStation?.(m.id);
      });
    });
  }

  searchInput?.addEventListener("input", (e) => renderSearchResults(e.target.value));
  searchInput?.addEventListener("blur", () => {
    setTimeout(() => {
      if (searchResultsEl) searchResultsEl.hidden = true;
    }, 180);
  });

  zoomInBtn?.addEventListener("click", () => {
    st.targetZoom = Math.min(4.5, st.targetZoom * 1.35);
    st.animatingCamera = true;
  });
  zoomOutBtn?.addEventListener("click", () => {
    st.targetZoom = Math.max(0.18, st.targetZoom / 1.35);
    st.animatingCamera = true;
  });
  fitBtn?.addEventListener("click", () => fitWholeNetwork(true));
  toggle132Btn?.addEventListener("click", () => {
    st.show132 = !st.show132;
    toggle132Btn.classList.toggle("active", st.show132);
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
          this.focusSelection();
        }
        updateBreadcrumb();
        startLoop();
      } else {
        stopLoop();
        if (tooltipEl) tooltipEl.hidden = true;
      }
    },

    setData({ etysSites, flowModel, gspsList, staticStations, spursGeoJson, liveData }) {
      if (!st.layoutBuilt && etysSites?.length) {
        buildLayout(etysSites, flowModel, gspsList, staticStations, spursGeoJson);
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
        this.focusSelection();
      }
    },

    focusSelection() {
      if (!st.selection || !st.layoutBuilt) return;
      if (st.selection.kind === "station") {
        const sNode = st.stationsById.get(st.selection.id);
        if (sNode) {
          focusWorldPoint(sNode.x, sNode.y, 1.85);
          return;
        }
      }
      const site = st.selection.siteId ? st.sitesById.get(st.selection.siteId) : null;
      if (site) {
        focusWorldPoint(site.x, site.y, 1.65);
      }
    },
  };
}
