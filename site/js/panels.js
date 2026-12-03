/**
 * UI rendering for the top system status strip (frequency sparkline, margin,
 * imbalance price, NESO warnings), left generation/layer panel, and right
 * station inspector drawer.
 */

import { getFuelColor, getFuelLabel } from "./layers.js";

export function formatGW(mw) {
  return `${(Number(mw || 0) / 1000).toFixed(2)} GW`;
}

export function formatMW(mw, signed = false) {
  const rounded = Math.round(Number(mw || 0));
  const formatted = Math.abs(rounded).toLocaleString("en-GB");
  if (signed) {
    if (rounded > 0) return `+${formatted} MW`;
    if (rounded < 0) return `−${formatted} MW`;
  }
  return `${rounded < 0 ? "−" : ""}${formatted} MW`;
}

export function formatRelativeTime(isoString) {
  const updated = new Date(isoString);
  if (Number.isNaN(updated.getTime())) {
    return "Live snapshot";
  }
  const diffSec = Math.max(
    0,
    Math.round((Date.now() - updated.getTime()) / 1000)
  );
  if (diffSec < 60) return "Updated just now";
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `Updated ${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `Updated ${diffHr}h ago`;
  return `Updated ${Math.round(diffHr / 24)}d ago`;
}

export function formatUtcStamp(isoString) {
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return isoString || "—";
  return dt.toISOString().slice(0, 16).replace("T", " ") + " UTC";
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = String(text ?? "");
  return div.innerHTML;
}

function buildFrequencySparklineSvg(trace, strokeColor) {
  if (!Array.isArray(trace) || trace.length < 2) {
    return "";
  }
  const w = 96;
  const h = 24;
  const padY = 2;
  const values = trace.map((p) => Number(p.hz)).filter((v) => !Number.isNaN(v));
  if (values.length < 2) return "";

  const minHz = Math.min(49.88, ...values);
  const maxHz = Math.max(50.12, ...values);
  const span = maxHz - minHz || 0.2;

  const yFor = (hz) => padY + ((maxHz - hz) / span) * (h - padY * 2);
  const xStep = w / (values.length - 1);

  const pts = values
    .map((hz, i) => `${(i * xStep).toFixed(1)},${yFor(hz).toFixed(1)}`)
    .join(" ");
  const y50 = yFor(50.0).toFixed(1);
  const lastX = ((values.length - 1) * xStep).toFixed(1);
  const lastY = yFor(values[values.length - 1]).toFixed(1);

  return `
    <svg class="freq-sparkline" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-label="60-minute GB frequency trace">
      <line x1="0" y1="${y50}" x2="${w}" y2="${y50}" stroke="rgba(148,163,184,0.35)" stroke-dasharray="2 2" stroke-width="1" />
      <polyline fill="none" stroke="${strokeColor}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" points="${pts}" />
      <circle cx="${lastX}" cy="${lastY}" r="2.2" fill="${strokeColor}" />
    </svg>
  `;
}

export function renderStatusStrip(containerEl, data) {
  if (!containerEl || !data) return;
  const sys = data.system || {};

  // 1. Grid Frequency + 60m Sparkline
  const hz = sys.frequency_hz != null ? Number(sys.frequency_hz) : null;
  let freqClass = "ok";
  let freqColor = "#4ade80";
  if (hz != null) {
    const dev = Math.abs(hz - 50.0);
    if (dev >= 0.2) {
      freqClass = "crit";
      freqColor = "#f43f5e";
    } else if (dev >= 0.12) {
      freqClass = "warn";
      freqColor = "#f59e0b";
    }
  }
  const sparkSvg = buildFrequencySparklineSvg(sys.frequency_trace, freqColor);

  // 2. De-rated Margin
  const drmMw = sys.derated_margin_mw != null ? Number(sys.derated_margin_mw) : null;
  let drmClass = "ok";
  if (drmMw != null) {
    if (drmMw < 1500) drmClass = "crit";
    else if (drmMw < 3000) drmClass = "warn";
  }
  const drmVal = drmMw != null ? `${(drmMw / 1000).toFixed(1)} GW` : "—";
  const drmSub = drmMw != null ? `${Math.round(drmMw).toLocaleString("en-GB")} MW` : "LOLPDRM";

  // 3. Imbalance Price
  const price = sys.imbalance_price_gbp_mwh != null ? Number(sys.imbalance_price_gbp_mwh) : null;
  let priceClass = "neutral";
  if (price != null) {
    if (price < 0) priceClass = "ok";
    else if (price >= 250) priceClass = "crit";
    else if (price >= 150) priceClass = "warn";
  }
  const priceVal =
    price != null
      ? `${price < 0 ? "−" : ""}£${Math.abs(price).toFixed(2)}`
      : "—";
  const priceSub = sys.imbalance_settlement_period
    ? `/MWh · SP ${sys.imbalance_settlement_period}`
    : "/MWh";

  // 4. GB National Carbon Intensity
  const natCarbon = sys.national_carbon_gco2_kwh;
  const natIdx = sys.national_carbon_index || "";
  let carbonClass = "neutral";
  if (natCarbon != null) {
    carbonClass = natCarbon <= 100 ? "ok" : natCarbon <= 200 ? "warn" : "crit";
  }

  // 5. NESO 3-Step Warnings
  const warn = sys.warnings || { level: 0, label: "Normal", active_warnings: [], info_notice_count: 0 };
  const warnLevel = Number(warn.level || 0);
  const warnClass =
    warnLevel >= 3 ? "crit" : warnLevel === 2 ? "high" : warnLevel === 1 ? "warn" : "ok";
  const warnTitle =
    warnLevel > 0 && warn.active_warnings?.length
      ? warn.active_warnings.map((w) => `${w.type}: ${w.summary}`).join("\n")
      : warn.info_notice_count
        ? `No active margin warnings (${warn.info_notice_count} routine operational notice${warn.info_notice_count === 1 ? "" : "s"})`
        : "No active NESO margin or capacity warnings";

  const spLabel =
    data.settlement_date && data.settlement_period
      ? `SP ${data.settlement_period}`
      : "";

  containerEl.innerHTML = `
    <div class="strip-item strip-freq" title="GB transmission frequency (last 60 min)">
      <div class="strip-text">
        <span class="strip-label">Frequency</span>
        <span class="strip-value ${freqClass}">${hz != null ? `${hz.toFixed(3)} Hz` : "—"}</span>
      </div>
      ${sparkSvg}
    </div>

    <div class="strip-divider" aria-hidden="true"></div>

    <div class="strip-item" title="NESO near-term De-rated Margin (LOLPDRM)">
      <div class="strip-text">
        <span class="strip-label">Margin</span>
        <span class="strip-value ${drmClass}">${drmVal}</span>
      </div>
      <span class="strip-sub">${drmSub}</span>
    </div>

    <div class="strip-divider" aria-hidden="true"></div>

    <div class="strip-item" title="Latest GB System Imbalance Price (Elexon BMRS)">
      <div class="strip-text">
        <span class="strip-label">System Price</span>
        <span class="strip-value ${priceClass}">${priceVal}</span>
      </div>
      <span class="strip-sub">${priceSub}</span>
    </div>

    <div class="strip-divider" aria-hidden="true"></div>

    <div class="strip-item" title="Great Britain average carbon intensity">
      <div class="strip-text">
        <span class="strip-label">GB Carbon</span>
        <span class="strip-value ${carbonClass}">${natCarbon != null ? `${natCarbon} g` : "—"}</span>
      </div>
      <span class="strip-sub">${natIdx ? escapeHtml(natIdx) : "gCO₂/kWh"}</span>
    </div>

    <div class="strip-divider" aria-hidden="true"></div>

    <div class="strip-item" title="${escapeHtml(warnTitle)}">
      <span class="warn-pill ${warnClass}">
        <span class="warn-dot"></span>
        <span>${escapeHtml(warn.label || "Normal")}</span>
      </span>
      <span class="strip-sub">${escapeHtml(spLabel)}</span>
    </div>
  `;
}

function buildHistorySparklineHtml(historyData) {
  const pts = Array.isArray(historyData?.points) ? historyData.points : [];
  if (pts.length < 2) return "";

  const valid = pts.filter((p) => p.demand_mw != null || p.supply_mw != null);
  if (valid.length < 2) return "";

  const w = 310;
  const h = 62;
  const padY = 5;
  const demandVals = valid.map((p) => Number(p.demand_mw ?? p.supply_mw) || 0);
  const windVals = valid.map((p) => Number(p.wind_mw) || 0);
  const solarVals = valid.map((p) => Number(p.solar_mw) || 0);
  const maxMw = Math.max(1000, ...demandVals, ...windVals, ...solarVals);
  const minMw = 0;
  const span = maxMw - minMw || 1;

  const xStep = w / (valid.length - 1);
  const yFor = (mw) => padY + ((maxMw - mw) / span) * (h - padY * 2);

  const demandLine = demandVals
    .map((v, i) => `${(i * xStep).toFixed(1)},${yFor(v).toFixed(1)}`)
    .join(" ");
  const demandArea = `0,${h} ${demandLine} ${w},${h}`;
  const windLine = windVals
    .map((v, i) => `${(i * xStep).toFixed(1)},${yFor(v).toFixed(1)}`)
    .join(" ");
  const windArea = `0,${h} ${windLine} ${w},${h}`;
  const solarLine = solarVals
    .map((v, i) => `${(i * xStep).toFixed(1)},${yFor(v).toFixed(1)}`)
    .join(" ");
  const solarArea = `0,${h} ${solarLine} ${w},${h}`;

  const peakDemGw = (Math.max(...demandVals) / 1000).toFixed(1);
  const minDemGw = (Math.min(...demandVals) / 1000).toFixed(1);
  const peakSolarGw = Math.max(...solarVals) / 1000;
  const solarNote = peakSolarGw >= 0.05 ? ` · Solar peak ${peakSolarGw.toFixed(1)} GW` : "";

  const startLabel = valid[0]?.t ? valid[0].t.slice(11, 16) + "Z" : "−24h";
  const endLabel = valid[valid.length - 1]?.t
    ? valid[valid.length - 1].t.slice(11, 16) + "Z"
    : "Now";

  return `
    <section class="history-card" aria-label="24-hour GB daily demand, wind, and solar graph">
      <div class="section-header" style="margin-bottom:5px;">
        <span>24h Daily Demand</span>
        <span class="history-legend">
          <span class="hl-supply">Demand</span> · <span class="hl-wind">Wind</span> · <span class="hl-solar">Solar</span>
        </span>
      </div>
      <svg class="history-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" width="100%" height="${h}">
        <line x1="0" y1="${yFor(maxMw * 0.5).toFixed(1)}" x2="${w}" y2="${yFor(maxMw * 0.5).toFixed(1)}" stroke="rgba(148,163,184,0.14)" stroke-dasharray="2 3" stroke-width="1" />
        <polygon points="${demandArea}" fill="rgba(56, 189, 248, 0.1)" />
        <polygon points="${windArea}" fill="rgba(34, 197, 94, 0.14)" />
        <polygon points="${solarArea}" fill="rgba(250, 204, 21, 0.22)" />
        <polyline fill="none" stroke="#facc15" stroke-width="1.4" points="${solarLine}" />
        <polyline fill="none" stroke="#22c55e" stroke-width="1.5" points="${windLine}" />
        <polyline fill="none" stroke="#38bdf8" stroke-width="1.9" points="${demandLine}" />
      </svg>
      <div class="history-range">
        <span>${minDemGw}–${peakDemGw} GW${solarNote}</span>
        <span>${startLabel} → ${endLabel}</span>
      </div>
    </section>
  `;
}

export function renderLeftPanel(
  panelBodyEl,
  data,
  {
    historyData,
    activeFuel,
    specialFilter,
    showOffline,
    gridLayers,
    onToggleFuel,
    onToggleSpecialFilter,
    onToggleOffline,
    onToggleGridLayer,
    onChangeDsoMode,
    onFocusInterconnector,
    onFocusBoundary,
  }
) {
  const fuelMix = data.fuel_mix || {};
  const summary = fuelMix.summary || {};
  const generation = Array.isArray(fuelMix.generation)
    ? fuelMix.generation
    : [];
  const interconnectors = Array.isArray(fuelMix.interconnectors)
    ? fuelMix.interconnectors
    : [];
  const stationSummary = data.meta?.station_summary || null;
  const system = data.system || {};
  const boundaries = data.boundaries || {};
  const b6 = boundaries.B6 || null;

  const sortedGen = [...generation].sort((a, b) => b.mw - a.mw);
  const sortedIc = [...interconnectors].sort(
    (a, b) => Math.abs(b.mw) - Math.abs(a.mw)
  );

  const positiveGen = sortedGen.filter((row) => row.mw > 0);
  const grossGenMw = positiveGen.reduce((sum, row) => sum + row.mw, 0) || 1;
  const maxGenMw = Math.max(
    1,
    ...sortedGen.map((row) => Math.abs(Number(row.mw) || 0))
  );
  const maxIcMw = Math.max(
    1,
    ...sortedIc.map((row) => Math.abs(Number(row.mw) || 0))
  );

  const mixSegmentsHtml = positiveGen
    .map((row) => {
      const share = (row.mw / grossGenMw) * 100;
      const color = getFuelColor(row.fuel_type);
      const title = `${row.label}: ${formatMW(row.mw)} (${share.toFixed(1)}% of GB generation)`;
      return `<div class="mix-segment" style="width:${share.toFixed(2)}%;background:${color}" title="${escapeHtml(title)}"></div>`;
    })
    .join("");

  const generationRowsHtml = sortedGen
    .map((row) => {
      const mw = Number(row.mw) || 0;
      const isLoad = mw < 0;
      const pctLabel = isLoad ? "Load" : `${Number(row.pct || 0).toFixed(1)}%`;
      const barWidth = Math.min(100, (Math.abs(mw) / maxGenMw) * 100);
      const color = isLoad ? "#fb923c" : getFuelColor(row.fuel_type);
      const isSelected = activeFuel === row.fuel_type;
      const isDimmed = Boolean(activeFuel && !isSelected);

      return `
        <div
          class="fuel-row clickable ${isSelected ? "active-filter" : ""} ${isDimmed ? "dimmed" : ""}"
          data-fuel-filter="${escapeHtml(row.fuel_type)}"
          role="button"
          tabindex="0"
          aria-pressed="${isSelected}"
          title="Click to filter ${escapeHtml(row.label || row.fuel_type)} stations on the map"
        >
          <div class="fuel-row-top">
            <div class="fuel-name">
              <span class="fuel-swatch" style="background:${color}"></span>
              <span>${escapeHtml(row.label || row.fuel_type)}</span>
            </div>
            <div class="fuel-metrics">
              <span class="fuel-mw ${isLoad ? "export" : ""}">${formatMW(mw, isLoad)}</span>
              <span class="fuel-pct">${pctLabel}</span>
            </div>
          </div>
          <div class="fuel-track">
            <div class="fuel-fill" style="width:${barWidth.toFixed(1)}%;background:${color}"></div>
          </div>
        </div>
      `;
    })
    .join("");

  const netIcMw = Number(summary.net_interconnector_mw) || 0;
  const netIcClass =
    netIcMw > 0 ? "import" : netIcMw < 0 ? "export" : "neutral";
  const netIcLabel =
    netIcMw > 0
      ? `${formatMW(netIcMw, true)} import`
      : netIcMw < 0
        ? `${formatMW(netIcMw, true)} export`
        : "0 MW balanced";

  const interconnectorRowsHtml = sortedIc
    .map((ic) => {
      const mw = Number(ic.mw) || 0;
      const dirClass = mw > 0 ? "import" : mw < 0 ? "export" : "";
      const dirTag = mw > 0 ? "Import" : mw < 0 ? "Export" : "Idle";
      const barWidth = Math.min(100, (Math.abs(mw) / maxIcMw) * 100);
      const color = mw > 0 ? "#38bdf8" : mw < 0 ? "#fb923c" : "#64748b";

      return `
        <div
          class="fuel-row clickable"
          data-ic-focus="${escapeHtml(ic.fuel_type)}"
          role="button"
          tabindex="0"
          title="Click to pan map to ${escapeHtml(ic.label || ic.fuel_type)}"
        >
          <div class="fuel-row-top">
            <div class="fuel-name">
              <span class="fuel-swatch" style="background:${color}"></span>
              <span>${escapeHtml(ic.label || ic.fuel_type)}</span>
            </div>
            <div class="fuel-metrics">
              <span class="fuel-mw ${dirClass}">${formatMW(mw, mw !== 0)}</span>
              <span class="fuel-pct">${dirTag}</span>
            </div>
          </div>
          <div class="fuel-track">
            <div class="fuel-fill" style="width:${barWidth.toFixed(1)}%;background:${color}"></div>
          </div>
        </div>
      `;
    })
    .join("");

  const curtailedMw = Number(stationSummary?.curtailed_wind_mw || 0);
  const curtailedCount = Number(stationSummary?.curtailed_stations || 0);
  const outageMw = Number(stationSummary?.total_outage_mw || 0);
  const outageCount = Number(stationSummary?.outage_stations || 0);

  let b6Html = "";
  if (b6 && b6.flow_mw != null && b6.limit_mw != null) {
    const pct = Number(b6.utilization_pct || 0);
    const sevClass = pct >= 90 ? "high" : pct >= 75 ? "medium" : "normal";
    const fillPct = Math.min(100, pct);
    b6Html = `
      <div class="b6-strip clickable" id="focus-b6-btn" role="button" tabindex="0" title="Click to pan to B6 Scotland–England boundary">
        <div class="b6-top">
          <span class="b6-title">B6 Scotland → England</span>
          <span class="b6-val ${sevClass}">${Math.round(b6.flow_mw).toLocaleString("en-GB")} / ${Math.round(b6.limit_mw).toLocaleString("en-GB")} MW (${pct.toFixed(0)}%)</span>
        </div>
        <div class="fuel-track">
          <div class="fuel-fill b6-fill-${sevClass}" style="width:${fillPct.toFixed(1)}%"></div>
        </div>
      </div>
    `;
  }

  const hasEmbedded =
    system.embedded_wind_mw != null || system.embedded_solar_mw != null;
  const embeddedHtml = hasEmbedded
    ? `
      <div class="embedded-row">
        <span>Embedded (NESO)</span>
        <span class="embedded-vals">
          Wind ${formatMW(system.embedded_wind_mw || 0)} · Solar ${formatMW(system.embedded_solar_mw || 0)}
        </span>
      </div>
    `
    : "";

  const layers = gridLayers || {
    kv400: true,
    kv275: true,
    kv132: true,
    gsps: true,
    primarySubs: true,
    hvdc: true,
    construction: true,
    boundaries: true,
    dsoMode: "off",
    animateFlows: true,
  };

  let dsoLegendHtml = "";
  if (layers.dsoMode === "carbon") {
    dsoLegendHtml = `
      <div class="carbon-legend" aria-label="DNO Carbon Intensity scale">
        <div class="carbon-gradient"></div>
        <div class="carbon-legend-labels">
          <span>0</span>
          <span>100</span>
          <span>200</span>
          <span>340+ gCO₂/kWh</span>
        </div>
        <div class="dso-hint">Click any DSO region on the map to inspect</div>
      </div>
    `;
  } else if (layers.dsoMode === "demand") {
    dsoLegendHtml = `
      <div class="carbon-legend" aria-label="DSO Estimated Demand scale">
        <div class="demand-gradient"></div>
        <div class="carbon-legend-labels">
          <span>0.6 GW</span>
          <span>2.0 GW</span>
          <span>3.5 GW</span>
          <span>4.8+ GW</span>
        </div>
        <div class="dso-hint">Est. DSO demand (Elexon BM share) · Click region to inspect</div>
      </div>
    `;
  } else if (layers.dsoMode === "balance") {
    dsoLegendHtml = `
      <div class="carbon-legend" aria-label="DSO Net Balance scale">
        <div class="balance-gradient"></div>
        <div class="carbon-legend-labels">
          <span>Importer (−3.5 GW)</span>
          <span>0</span>
          <span>Exporter (+3.5 GW)</span>
        </div>
        <div class="dso-hint">In-area generation − est. demand · Click region to inspect</div>
      </div>
    `;
  }

  panelBodyEl.innerHTML = `
    <section class="kpi-grid" aria-label="Grid summary">
      <div class="kpi-card">
        <span class="kpi-label">Total Supply</span>
        <span class="kpi-value">${formatGW(summary.total_supply_mw)}</span>
        <span class="kpi-sub">${formatMW(summary.total_supply_mw)}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Low Carbon</span>
        <span class="kpi-value">${Number(summary.low_carbon_pct || 0).toFixed(1)}%</span>
        <span class="kpi-sub">${formatGW(summary.low_carbon_mw)}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Renewables</span>
        <span class="kpi-value">${Number(summary.renewable_pct || 0).toFixed(1)}%</span>
        <span class="kpi-sub">${formatGW(summary.renewable_mw)}</span>
      </div>
    </section>

    <section class="mix-bar-wrapper" aria-label="Domestic generation share bar">
      <div class="mix-bar">${mixSegmentsHtml}</div>
    </section>

    ${buildHistorySparklineHtml(historyData)}

    <section class="constraints-card" aria-label="Curtailment, outages, and boundaries">
      <div class="alert-chip-grid">
        <button
          type="button"
          class="alert-chip curtail ${specialFilter === "curtailed" ? "active" : ""}"
          data-special-filter="curtailed"
          title="Filter map to curtailed wind farms (BOALF soFlag=true)"
        >
          <span class="alert-chip-label">Wind Curtailed</span>
          <span class="alert-chip-value">${formatMW(curtailedMw)}</span>
          <span class="alert-chip-sub">${curtailedCount} farm${curtailedCount === 1 ? "" : "s"}</span>
        </button>
        <button
          type="button"
          class="alert-chip outage ${specialFilter === "outages" ? "active" : ""}"
          data-special-filter="outages"
          title="Filter map to plants with active REMIT outages"
        >
          <span class="alert-chip-label">REMIT Outages</span>
          <span class="alert-chip-value">${formatGW(outageMw)}</span>
          <span class="alert-chip-sub">${outageCount} plant${outageCount === 1 ? "" : "s"}</span>
        </button>
      </div>
      ${b6Html}
      ${embeddedHtml}
    </section>

    <section class="layer-toggles-card" aria-label="Grid map layers">
      <div class="section-header" style="margin-bottom:8px;">
        <span>Map Layers</span>
        ${
          stationSummary
            ? `<span class="badge neutral">${stationSummary.active_stations}/${stationSummary.total_stations} active</span>`
            : ""
        }
      </div>
      <div class="layer-toggles-grid">
        <label class="layer-toggle">
          <input type="checkbox" data-grid-layer="kv400" ${layers.kv400 ? "checked" : ""} />
          <span class="line-swatch solid" style="background:#38bdf8"></span>
          <span>400 kV lines</span>
        </label>
        <label class="layer-toggle">
          <input type="checkbox" data-grid-layer="kv275" ${layers.kv275 ? "checked" : ""} />
          <span class="line-swatch solid" style="background:#818cf8"></span>
          <span>275 kV lines</span>
        </label>
        <label class="layer-toggle" title="132 kV Scottish transmission & England/Wales DSO sub-transmission (fades in on zoom)">
          <input type="checkbox" data-grid-layer="kv132" ${layers.kv132 ? "checked" : ""} />
          <span class="line-swatch solid" style="background:#2dd4bf"></span>
          <span>132 kV lines</span>
        </label>
        <label class="layer-toggle" title="338 Grid Supply Points (Supergrid-to-DSO demand sinks)">
          <input type="checkbox" data-grid-layer="gsps" ${layers.gsps ? "checked" : ""} />
          <span class="gsp-diamond-swatch"></span>
          <span>GSPs (Demand)</span>
        </label>
        <label class="layer-toggle" title="132 kV Bulk Supply Points (zoom 8+) &amp; 66/33 kV Primary Substations (zoom 10+)">
          <input type="checkbox" data-grid-layer="primarySubs" ${layers.primarySubs ? "checked" : ""} />
          <span class="sub-bsp-swatch"></span>
          <span>Primary subs</span>
        </label>
        <label class="layer-toggle">
          <input type="checkbox" data-grid-layer="hvdc" ${layers.hvdc ? "checked" : ""} />
          <span class="line-swatch dashed" style="border-color:#c084fc"></span>
          <span>HVDC &amp; IC</span>
        </label>
        <label class="layer-toggle">
          <input type="checkbox" data-grid-layer="construction" ${layers.construction ? "checked" : ""} />
          <span class="line-swatch dashed" style="border-color:#f59e0b"></span>
          <span>Construction</span>
        </label>
        <label class="layer-toggle">
          <input type="checkbox" data-grid-layer="boundaries" ${layers.boundaries ? "checked" : ""} />
          <span class="line-swatch dashed" style="border-color:#f43f5e"></span>
          <span>Boundaries</span>
        </label>
        <label class="layer-toggle">
          <input type="checkbox" data-grid-layer="animateFlows" ${layers.animateFlows ? "checked" : ""} />
          <span class="line-swatch solid" style="background:linear-gradient(90deg,#38bdf8,#e0f2fe,#38bdf8)"></span>
          <span>Animate flows</span>
        </label>
        <label class="layer-toggle">
          <input type="checkbox" id="show-offline-toggle" ${showOffline ? "checked" : ""} />
          <span class="dot-swatch"></span>
          <span>Offline plants</span>
        </label>
      </div>
      <div class="dso-mode-bar" role="group" aria-label="DSO regional overlay mode">
        <span class="dso-mode-label">DSO Regions</span>
        <div class="dso-mode-pills">
          <button type="button" class="dso-pill ${layers.dsoMode === "off" ? "active" : ""}" data-dso-mode="off">Off</button>
          <button type="button" class="dso-pill ${layers.dsoMode === "carbon" ? "active" : ""}" data-dso-mode="carbon">Carbon</button>
          <button type="button" class="dso-pill ${layers.dsoMode === "demand" ? "active" : ""}" data-dso-mode="demand">Demand</button>
          <button type="button" class="dso-pill ${layers.dsoMode === "balance" ? "active" : ""}" data-dso-mode="balance">Net Flow</button>
        </div>
      </div>
      ${dsoLegendHtml}
    </section>

    <section aria-label="GB domestic generation by fuel type">
      <div class="section-header">
        <span>GB Generation</span>
        <div class="section-header-right">
          ${
            activeFuel || specialFilter
              ? `<button type="button" class="clear-filter-btn" id="clear-fuel-filter">Clear filter</button>`
              : ""
          }
          <span class="badge neutral">${formatGW(summary.total_generation_mw)}</span>
        </div>
      </div>
      <div class="fuel-list">${generationRowsHtml}</div>
    </section>

    ${
      sortedIc.length > 0
        ? `
      <section aria-label="Cross-border HVDC interconnectors">
        <div class="section-header">
          <span>Interconnectors</span>
          <span class="badge ${netIcClass}">${netIcLabel}</span>
        </div>
        <div class="fuel-list">${interconnectorRowsHtml}</div>
      </section>
    `
        : ""
    }
  `;

  panelBodyEl.querySelectorAll("[data-fuel-filter]").forEach((rowEl) => {
    const trigger = () => {
      const fuel = rowEl.getAttribute("data-fuel-filter");
      onToggleFuel?.(fuel);
    };
    rowEl.addEventListener("click", trigger);
    rowEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        trigger();
      }
    });
  });

  panelBodyEl.querySelectorAll("[data-special-filter]").forEach((btnEl) => {
    btnEl.addEventListener("click", () => {
      const mode = btnEl.getAttribute("data-special-filter");
      onToggleSpecialFilter?.(mode);
    });
  });

  panelBodyEl.querySelector("#focus-b6-btn")?.addEventListener("click", () => {
    onFocusBoundary?.("B6");
  });

  panelBodyEl.querySelectorAll("[data-ic-focus]").forEach((rowEl) => {
    const trigger = () => {
      const code = rowEl.getAttribute("data-ic-focus");
      onFocusInterconnector?.(code);
    };
    rowEl.addEventListener("click", trigger);
    rowEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        trigger();
      }
    });
  });

  panelBodyEl.querySelectorAll("[data-grid-layer]").forEach((inputEl) => {
    inputEl.addEventListener("change", (e) => {
      const layerKey = inputEl.getAttribute("data-grid-layer");
      onToggleGridLayer?.(layerKey, Boolean(e.target.checked));
    });
  });

  panelBodyEl.querySelectorAll("[data-dso-mode]").forEach((btnEl) => {
    btnEl.addEventListener("click", () => {
      const mode = btnEl.getAttribute("data-dso-mode");
      onChangeDsoMode?.(mode);
    });
  });

  const clearBtn = panelBodyEl.querySelector("#clear-fuel-filter");
  if (clearBtn) {
    clearBtn.addEventListener("click", () => {
      onToggleFuel?.(null);
      onToggleSpecialFilter?.(null);
    });
  }

  const offlineToggle = panelBodyEl.querySelector("#show-offline-toggle");
  if (offlineToggle) {
    offlineToggle.addEventListener("change", (e) => {
      onToggleOffline?.(Boolean(e.target.checked));
    });
  }
}

export function renderStationDrawer(
  drawerEl,
  drawerContentEl,
  station,
  { onClose }
) {
  if (!station) {
    closeStationDrawer(drawerEl);
    return;
  }

  const color = getFuelColor(station.fuel);
  const fuelLabel = getFuelLabel(station.fuel);
  const mw = Number(station.mw) || 0;
  const fpnMw = Number(station.fpn_mw) || 0;
  const deltaMw = Math.round((mw - fpnMw) * 10) / 10;
  const capMw = station.capacity_mw;
  const capFactorPct =
    station.capacity_factor != null
      ? `${(Number(station.capacity_factor) * 100).toFixed(1)}%`
      : "—";

  const isStorage = station.fuel === "BESS" || station.fuel === "PS";
  let statusText = "Offline";
  if (station.status === "charging") {
    statusText = station.fuel === "PS" ? "Pumping" : "Charging";
  } else if (station.status === "generating") {
    statusText = isStorage ? "Discharging" : "Generating";
  }

  const deltaClass =
    deltaMw > 0.5 ? "delta-pos" : deltaMw < -0.5 ? "delta-neg" : "";

  const bmus = Array.isArray(station.bmus) ? station.bmus : [];
  const bmuTableHtml =
    bmus.length > 0
      ? `
        <div class="bmu-table-wrap">
          <table class="bmu-table">
            <thead>
              <tr>
                <th>BMU</th>
                <th class="num">FPN</th>
                <th class="num">Live</th>
                <th class="num">Δ</th>
                <th class="num">BOA #</th>
              </tr>
            </thead>
            <tbody>
              ${bmus
                .map((b) => {
                  const bDelta = Math.round((b.mw - b.fpn_mw) * 10) / 10;
                  const bDeltaClass =
                    bDelta > 0.5 ? "delta-pos" : bDelta < -0.5 ? "delta-neg" : "";
                  const bDeltaStr =
                    Math.abs(bDelta) < 0.1
                      ? "0"
                      : `${bDelta > 0 ? "+" : "−"}${Math.abs(bDelta).toFixed(1)}`;
                  const boaCell = b.boalf_active
                    ? `${escapeHtml(b.acceptance_number)}${b.so_flag ? '<span class="so-tag" title="System Operator constraint flag">SO</span>' : ""}`
                    : "—";
                  return `
                    <tr>
                      <td class="bmu-id-cell">${escapeHtml(b.bmu_id)}</td>
                      <td class="num">${Number(b.fpn_mw).toFixed(1)}</td>
                      <td class="num">${Number(b.mw).toFixed(1)}</td>
                      <td class="num ${bDeltaClass}">${bDeltaStr}</td>
                      <td class="num">${boaCell}</td>
                    </tr>
                  `;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      `
      : `<div class="status-box">No active Physical Notifications (PN) for this station in the current settlement period.</div>`;

  const curtailHtml =
    station.curtailed_mw > 0.5
      ? `<div class="curtail-banner"><strong>Network constraint curtailment:</strong> ${formatMW(station.curtailed_mw)} turned down via SO-flagged BOALF bid acceptance.</div>`
      : "";

  const outages = Array.isArray(station.outages) ? station.outages : [];
  let outageHtml = "";
  if (station.outage_mw > 0.5) {
    const itemsHtml = outages
      .map((o) => {
        const isUnplanned = String(o.type || "").toLowerCase().startsWith("unplan");
        return `
          <div class="outage-item">
            <div class="outage-item-top">
              <span class="bmu-id-cell">${escapeHtml(o.unit)}</span>
              <span class="outage-type-badge ${isUnplanned ? "unplanned" : "planned"}">
                ${escapeHtml(o.type)} · ${formatMW(o.unavailable_mw)} off
              </span>
            </div>
            <div class="outage-cause">${escapeHtml(o.cause)}</div>
            <div class="outage-dates">Expected end: ${escapeHtml(formatUtcStamp(o.end_utc))}</div>
          </div>
        `;
      })
      .join("");

    outageHtml = `
      <section class="outage-card" aria-label="Active REMIT outages">
        <div class="section-header" style="margin-bottom:6px;">
          <span>Active REMIT Outage${outages.length === 1 ? "" : "s"}</span>
          <span class="badge export">${formatMW(station.outage_mw)} unavailable</span>
        </div>
        <div class="outage-list">${itemsHtml}</div>
      </section>
    `;
  }

  drawerContentEl.innerHTML = `
    <header class="drawer-header">
      <div class="drawer-title-group">
        <h2 class="drawer-title">${escapeHtml(station.name)}</h2>
        <div class="drawer-tags">
          <span class="pill">
            <span class="fuel-swatch" style="background:${color}"></span>
            ${escapeHtml(fuelLabel)}
          </span>
          <span class="pill ${escapeHtml(station.status)}">${statusText}</span>
          ${
            station.outage_mw > 0.5
              ? `<span class="pill outage-pill">${escapeHtml(station.outage_type || "REMIT")} Outage</span>`
              : ""
          }
        </div>
      </div>
      <button
        type="button"
        class="icon-btn"
        id="drawer-close-btn"
        title="Close station inspector"
        aria-label="Close station inspector"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </header>

    <div class="drawer-body">
      <div class="drawer-metrics">
        <div class="kpi-card">
          <span class="kpi-label">Live Output</span>
          <span class="kpi-value">${formatMW(mw, mw < 0)}</span>
          <span class="kpi-sub">PN + BOALF</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Planned (FPN)</span>
          <span class="kpi-value">${formatMW(fpnMw, fpnMw < 0)}</span>
          <span class="kpi-sub ${deltaClass}">BOA Δ ${formatMW(deltaMw, true)}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Capacity</span>
          <span class="kpi-value">${capMw ? formatMW(capMw) : "—"}</span>
          <span class="kpi-sub">Registered / REPD</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Load Factor</span>
          <span class="kpi-value">${capFactorPct}</span>
          <span class="kpi-sub">Live / Capacity</span>
        </div>
      </div>

      ${curtailHtml}
      ${outageHtml}

      <section aria-label="Per-BMU live breakdown">
        <div class="section-header">
          <span>BMU Breakdown</span>
          <span class="badge neutral">${bmus.length} unit${bmus.length === 1 ? "" : "s"}</span>
        </div>
        ${bmuTableHtml}
      </section>

      <div class="drawer-coords">
        Location: ${Number(station.lat).toFixed(4)}°N, ${Number(station.lon).toFixed(4)}°E
      </div>
    </div>
  `;

  drawerContentEl
    .querySelector("#drawer-close-btn")
    ?.addEventListener("click", () => onClose?.());

  drawerEl.classList.add("open");
  drawerEl.setAttribute("aria-hidden", "false");
}


const EU_FUEL_COLORS = {
  NUCLEAR: "#a855f7",
  WIND: "#22c55e",
  SOLAR: "#facc15",
  HYDRO: "#06b6d4",
  GEOTHERMAL: "#ec4899",
  BIOMASS: "#84cc16",
  GAS: "#f97316",
  COAL: "#64748b",
  LIGNITE: "#78716c",
  OIL: "#94a3b8",
  OTHER: "#cbd5e1",
};

const EU_FUEL_LABELS = {
  NUCLEAR: "Nuclear",
  WIND: "Wind",
  SOLAR: "Solar",
  HYDRO: "Hydro",
  GEOTHERMAL: "Geothermal",
  BIOMASS: "Biomass",
  GAS: "Gas",
  COAL: "Hard Coal",
  LIGNITE: "Lignite",
  OIL: "Oil",
  OTHER: "Other",
};

export function renderEuropeStatusStrip(containerEl, euData) {
  if (!containerEl || !euData) return;
  const freqs = euData.frequencies || {};
  const summary = euData.summary || {};

  const freqChip = (key, fallbackLabel) => {
    const f = freqs[key];
    const hz = f?.hz != null ? Number(f.hz) : null;
    let cls = "neutral";
    if (hz != null) {
      const dev = Math.abs(hz - 50.0);
      cls = dev >= 0.15 ? "crit" : dev >= 0.08 ? "warn" : "ok";
    }
    return `
      <div class="strip-item" title="${escapeHtml(f?.name || fallbackLabel)} synchronous frequency (${escapeHtml(f?.source || "—")})">
        <div class="strip-text">
          <span class="strip-label">${escapeHtml(f?.short || fallbackLabel)}</span>
          <span class="strip-value ${cls}">${hz != null ? `${hz.toFixed(3)} Hz` : "—"}</span>
        </div>
      </div>
    `;
  };

  const avgP = summary.avg_price_eur_mwh;
  const minP = summary.min_price;
  const maxP = summary.max_price;
  const spreadSub =
    minP && maxP
      ? `${minP.zone} €${Math.round(minP.eur_mwh)} → ${maxP.zone} €${Math.round(maxP.eur_mwh)}`
      : "Day-Ahead EUR/MWh";
  const carbon = summary.carbon_gco2_kwh;
  const carbonCls = carbon == null ? "neutral" : carbon <= 140 ? "ok" : carbon <= 260 ? "warn" : "crit";

  containerEl.innerHTML = `
    ${freqChip("CE", "Cont. EU")}
    <div class="strip-divider" aria-hidden="true"></div>
    ${freqChip("Nordic", "Nordic")}
    <div class="strip-divider" aria-hidden="true"></div>
    ${freqChip("GB", "GB")}
    <div class="strip-divider" aria-hidden="true"></div>
    <div class="strip-item" title="Average current-hour Day-Ahead spot price across European bidding zones">
      <div class="strip-text">
        <span class="strip-label">EU Avg Price</span>
        <span class="strip-value neutral">${avgP != null ? `€${Number(avgP).toFixed(0)}` : "—"}</span>
      </div>
      <span class="strip-sub">${escapeHtml(spreadSub)}</span>
    </div>
    <div class="strip-divider" aria-hidden="true"></div>
    <div class="strip-item" title="Generation-weighted European carbon intensity">
      <div class="strip-text">
        <span class="strip-label">EU Carbon</span>
        <span class="strip-value ${carbonCls}">${carbon != null ? `${carbon} g` : "—"}</span>
      </div>
      <span class="strip-sub">gCO₂/kWh</span>
    </div>
  `;
}

export function renderEuropeLeftPanel(
  panelBodyEl,
  euData,
  {
    euState,
    onChangeEuMode,
    onToggleEuBorders,
    onToggleAnimateFlows,
    onSelectZone,
    onSwitchToGb,
  }
) {
  if (!euData) {
    panelBodyEl.innerHTML = `
      <div class="status-box">
        European live telemetry (<code>./data/europe_live.json</code>) is loading or not yet generated. Run <code>python scripts/fetch_europe.py</code>.
      </div>
    `;
    return;
  }

  const summary = euData.summary || {};
  const mix = Array.isArray(euData.generation_mix) ? euData.generation_mix : [];
  const zones = Object.values(euData.zones || {});
  const totalGenMw = Number(summary.total_generation_mw || 0) || 1;
  const maxFuelMw = Math.max(1, ...mix.map((m) => Number(m.mw) || 0));

  const mixSegmentsHtml = mix
    .map((m) => {
      const share = (Number(m.mw) / totalGenMw) * 100;
      const color = EU_FUEL_COLORS[m.fuel] || "#94a3b8";
      const label = EU_FUEL_LABELS[m.fuel] || m.fuel;
      return `<div class="mix-segment" style="width:${share.toFixed(2)}%;background:${color}" title="${escapeHtml(`${label}: ${formatGW(m.mw)} (${share.toFixed(1)}%)`)}"></div>`;
    })
    .join("");

  const mixRowsHtml = mix
    .map((m) => {
      const color = EU_FUEL_COLORS[m.fuel] || "#94a3b8";
      const label = EU_FUEL_LABELS[m.fuel] || m.fuel;
      const barWidth = Math.min(100, (Number(m.mw) / maxFuelMw) * 100);
      return `
        <div class="fuel-row">
          <div class="fuel-row-top">
            <div class="fuel-name">
              <span class="fuel-swatch" style="background:${color}"></span>
              <span>${escapeHtml(label)}</span>
            </div>
            <div class="fuel-metrics">
              <span class="fuel-mw">${formatGW(m.mw)}</span>
              <span class="fuel-pct">${Number(m.pct || 0).toFixed(1)}%</span>
            </div>
          </div>
          <div class="fuel-track">
            <div class="fuel-fill" style="width:${barWidth.toFixed(1)}%;background:${color}"></div>
          </div>
        </div>
      `;
    })
    .join("");

  const pricedZones = zones
    .filter((z) => z.price_eur_mwh != null && z.zone_id !== "GB")
    .sort((a, b) => b.price_eur_mwh - a.price_eur_mwh);
  const topHigh = pricedZones.slice(0, 4);
  const topLow = pricedZones.slice(-4).reverse();

  const zonePillRow = (z) => `
    <div class="fuel-row clickable" data-eu-zone="${escapeHtml(z.zone_id)}" role="button" tabindex="0">
      <div class="fuel-row-top">
        <div class="fuel-name">
          <span class="fuel-swatch" style="background:${z.price_eur_mwh < 35 ? "#10b981" : z.price_eur_mwh > 120 ? "#f97316" : "#eab308"}"></span>
          <span>${escapeHtml(z.name)} (${escapeHtml(z.zone_id)})</span>
        </div>
        <div class="fuel-metrics">
          <span class="fuel-mw">€${Number(z.price_eur_mwh).toFixed(0)}</span>
          <span class="fuel-pct">/MWh</span>
        </div>
      </div>
    </div>
  `;

  let legendHtml = "";
  if (euState.mode === "price") {
    legendHtml = `
      <div class="carbon-legend">
        <div class="price-gradient"></div>
        <div class="carbon-legend-labels">
          <span>−€10</span>
          <span>€25</span>
          <span>€75</span>
          <span>€130</span>
          <span>€210+/MWh</span>
        </div>
        <div class="dso-hint">Current-hour Day-Ahead spot price · Click any bidding zone</div>
      </div>
    `;
  } else if (euState.mode === "carbon") {
    legendHtml = `
      <div class="carbon-legend">
        <div class="carbon-gradient"></div>
        <div class="carbon-legend-labels">
          <span>15</span>
          <span>120</span>
          <span>260</span>
          <span>520+ gCO₂/kWh</span>
        </div>
        <div class="dso-hint">Estimated from live generation mix · Click any bidding zone</div>
      </div>
    `;
  } else {
    legendHtml = `
      <div class="carbon-legend">
        <div class="balance-gradient"></div>
        <div class="carbon-legend-labels">
          <span>Importer (−5 GW)</span>
          <span>0</span>
          <span>Exporter (+6 GW)</span>
        </div>
        <div class="dso-hint">Net country balance · Click any bidding zone</div>
      </div>
    `;
  }

  panelBodyEl.innerHTML = `
    <section class="kpi-grid" aria-label="European grid summary">
      <div class="kpi-card">
        <span class="kpi-label">EU Generation</span>
        <span class="kpi-value">${(totalGenMw / 1000).toFixed(0)} GW</span>
        <span class="kpi-sub">${summary.countries_reporting || 0} countries</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Low Carbon</span>
        <span class="kpi-value">${Number(summary.low_carbon_pct || 0).toFixed(1)}%</span>
        <span class="kpi-sub">${((Number(summary.low_carbon_mw || 0)) / 1000).toFixed(0)} GW</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Renewables</span>
        <span class="kpi-value">${Number(summary.renewable_pct || 0).toFixed(1)}%</span>
        <span class="kpi-sub">${((Number(summary.renewable_mw || 0)) / 1000).toFixed(0)} GW</span>
      </div>
    </section>

    <section class="mix-bar-wrapper" aria-label="European generation share bar">
      <div class="mix-bar">${mixSegmentsHtml}</div>
    </section>

    <section class="layer-toggles-card" aria-label="European map layers">
      <div class="dso-mode-bar" style="margin-top:0;padding-top:0;border-top:none;">
        <span class="dso-mode-label">Bidding Zones</span>
        <div class="dso-mode-pills">
          <button type="button" class="dso-pill ${euState.mode === "price" ? "active" : ""}" data-eu-mode="price">Price €</button>
          <button type="button" class="dso-pill ${euState.mode === "carbon" ? "active" : ""}" data-eu-mode="carbon">Carbon</button>
          <button type="button" class="dso-pill ${euState.mode === "balance" ? "active" : ""}" data-eu-mode="balance">Net Flow</button>
        </div>
      </div>
      ${legendHtml}
      <div class="layer-toggles-grid" style="margin-top:8px;">
        <label class="layer-toggle">
          <input type="checkbox" id="eu-borders-toggle" ${euState.showBorders ? "checked" : ""} />
          <span class="line-swatch solid" style="background:#38bdf8"></span>
          <span>Border flows (${summary.active_borders || 0})</span>
        </label>
        <label class="layer-toggle">
          <input type="checkbox" id="eu-animate-toggle" ${euState.animateFlows ? "checked" : ""} />
          <span class="line-swatch solid" style="background:linear-gradient(90deg,#38bdf8,#e0f2fe,#38bdf8)"></span>
          <span>Animate flows</span>
        </label>
      </div>
    </section>

    <section aria-label="European generation by fuel type">
      <div class="section-header">
        <span>European Generation</span>
        <span class="badge neutral">${(totalGenMw / 1000).toFixed(1)} GW</span>
      </div>
      <div class="fuel-list">${mixRowsHtml}</div>
    </section>

    ${
      pricedZones.length > 0
        ? `
      <section aria-label="European price spread">
        <div class="section-header">
          <span>Price Spread (Highest / Lowest)</span>
          <span class="badge neutral">${summary.zones_with_price || 0} zones</span>
        </div>
        <div class="fuel-list">
          ${topHigh.map(zonePillRow).join("")}
          ${topLow.map(zonePillRow).join("")}
        </div>
      </section>
    `
        : ""
    }

    <button type="button" class="b6-strip clickable" id="eu-jump-gb-btn" style="width:100%;text-align:left;cursor:pointer;">
      <div class="b6-top">
        <span class="b6-title">Inspect High-Res Great Britain Grid →</span>
        <span class="b6-val normal">264 plants · 338 GSPs</span>
      </div>
    </button>
  `;

  panelBodyEl.querySelectorAll("[data-eu-mode]").forEach((btn) => {
    btn.addEventListener("click", () => onChangeEuMode?.(btn.getAttribute("data-eu-mode")));
  });
  panelBodyEl.querySelector("#eu-borders-toggle")?.addEventListener("change", (e) => {
    onToggleEuBorders?.(Boolean(e.target.checked));
  });
  panelBodyEl.querySelector("#eu-animate-toggle")?.addEventListener("change", (e) => {
    onToggleAnimateFlows?.(Boolean(e.target.checked));
  });
  panelBodyEl.querySelectorAll("[data-eu-zone]").forEach((row) => {
    row.addEventListener("click", () => onSelectZone?.(row.getAttribute("data-eu-zone")));
  });
  panelBodyEl.querySelector("#eu-jump-gb-btn")?.addEventListener("click", () => {
    onSwitchToGb?.();
  });
}

export function renderEuropeZoneDrawer(
  drawerEl,
  drawerContentEl,
  zone,
  { onClose, onSwitchToGb }
) {
  if (!zone) {
    closeStationDrawer(drawerEl);
    return;
  }

  const priceStr =
    zone.price_eur_mwh != null
      ? `€${Number(zone.price_eur_mwh).toFixed(2)}`
      : "—";
  const priceSub = zone.price_gbp_mwh != null
    ? `£${Number(zone.price_gbp_mwh).toFixed(2)}/MWh imbalance`
    : "Day-Ahead EUR/MWh";
  const genMw = Number(zone.generation_mw || 0);
  const loadMw = Number(zone.load_mw || 0);
  const balMw = Number(zone.net_balance_mw || 0);
  const balLabel = balMw >= 0 ? "Net Exporter" : "Net Importer";
  const balCls = balMw >= 0 ? "generating" : "outage-pill";

  const fuels = Array.isArray(zone.fuels) ? zone.fuels : [];
  const maxMw = Math.max(1, ...fuels.map((f) => Number(f.mw) || 0));
  const fuelsHtml = fuels.length
    ? fuels
        .map((f) => {
          const color = EU_FUEL_COLORS[f.fuel] || "#94a3b8";
          const label = EU_FUEL_LABELS[f.fuel] || f.fuel;
          const w = Math.min(100, (Number(f.mw) / maxMw) * 100);
          return `
            <div class="fuel-row">
              <div class="fuel-row-top">
                <div class="fuel-name">
                  <span class="fuel-swatch" style="background:${color}"></span>
                  <span>${escapeHtml(label)}</span>
                </div>
                <div class="fuel-metrics">
                  <span class="fuel-mw">${formatMW(f.mw)}</span>
                  <span class="fuel-pct">${Number(f.pct || 0).toFixed(1)}%</span>
                </div>
              </div>
              <div class="fuel-track">
                <div class="fuel-fill" style="width:${w.toFixed(1)}%;background:${color}"></div>
              </div>
            </div>
          `;
        })
        .join("")
    : `<div class="status-box">No generation breakdown reported for this bidding zone.</div>`;

  drawerContentEl.innerHTML = `
    <header class="drawer-header">
      <div class="drawer-title-group">
        <h2 class="drawer-title">${escapeHtml(zone.name)}</h2>
        <div class="drawer-tags">
          <span class="pill">${escapeHtml(zone.zone_id)}</span>
          <span class="pill">${escapeHtml(zone.sync_area || "EU")} Grid</span>
          <span class="pill ${balCls}">${balLabel}</span>
        </div>
      </div>
      <button type="button" class="icon-btn" id="drawer-close-btn" title="Close zone inspector" aria-label="Close zone inspector">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </header>

    <div class="drawer-body">
      <div class="drawer-metrics">
        <div class="kpi-card">
          <span class="kpi-label">Spot Price</span>
          <span class="kpi-value">${priceStr}</span>
          <span class="kpi-sub">${escapeHtml(priceSub)}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Carbon Intensity</span>
          <span class="kpi-value">${zone.carbon_gco2_kwh != null ? `${zone.carbon_gco2_kwh} g` : "—"}</span>
          <span class="kpi-sub">Low carbon ${zone.low_carbon_pct != null ? `${zone.low_carbon_pct}%` : "—"}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Generation</span>
          <span class="kpi-value">${genMw > 0 ? formatGW(genMw) : "—"}</span>
          <span class="kpi-sub">Load ${loadMw > 0 ? formatGW(loadMw) : "—"}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Net Exchange</span>
          <span class="kpi-value">${balMw >= 0 ? "+" : "−"}${formatGW(Math.abs(balMw))}</span>
          <span class="kpi-sub">${balLabel}</span>
        </div>
      </div>

      ${
        zone.zone_id === "GB"
          ? `<button type="button" class="b6-strip clickable" id="drawer-jump-gb-btn" style="width:100%;text-align:left;cursor:pointer;">
               <div class="b6-top">
                 <span class="b6-title">Open Deep GB Transmission &amp; DSO View →</span>
                 <span class="b6-val normal">Live BMUs &amp; GSPs</span>
               </div>
             </button>`
          : ""
      }

      <section aria-label="Bidding zone fuel mix">
        <div class="section-header">
          <span>Country Fuel Mix</span>
          <span class="badge neutral">${zone.renewable_pct != null ? `${zone.renewable_pct}% ren` : ""}</span>
        </div>
        <div class="fuel-list">${fuelsHtml}</div>
      </section>

      <div class="drawer-coords">
        Source: Fraunhofer ISE Energy-Charts (CC BY 4.0)${zone.timestamp_utc ? ` · Data: ${formatUtcStamp(zone.timestamp_utc)}` : ""}
      </div>
    </div>
  `;

  drawerContentEl.querySelector("#drawer-close-btn")?.addEventListener("click", () => onClose?.());
  drawerContentEl.querySelector("#drawer-jump-gb-btn")?.addEventListener("click", () => onSwitchToGb?.());

  drawerEl.classList.add("open");
  drawerEl.setAttribute("aria-hidden", "false");
}

export function closeStationDrawer(drawerEl) {
  drawerEl.classList.remove("open");
  drawerEl.setAttribute("aria-hidden", "true");
}

export function renderDsoDrawer(
  drawerEl,
  drawerContentEl,
  dsoData,
  dsoMeta,
  regionStations,
  { onClose, onSelectStation, regionGsps = [], gspDemand = {}, onSelectGsp }
) {
  if (!dsoData) {
    closeStationDrawer(drawerEl);
    return;
  }

  const name = dsoData.shortname || dsoMeta?.shortname || `Region ${dsoData.region_id}`;
  const operator = dsoMeta?.dnoregion || dsoData.dnoregion || "DSO Licence Area";
  const gspGroup = dsoMeta?.gsp_group || "";
  const estDem = Number(dsoData.est_total_demand_mw || 0);
  const bmDem = Number(dsoData.bm_demand_mw || 0);
  const txGen = Number(dsoData.tx_generation_mw || 0);
  const embExp = Number(dsoData.embedded_export_mw || 0);
  const netBal = Number(dsoData.net_balance_mw || 0);
  const carbon = dsoData.forecast;
  const carbonIdx = dsoData.index || "";

  const balClass = netBal >= 0 ? "generating" : "outage-pill";
  const balLabel = netBal >= 0 ? "Net Exporter" : "Net Importer";

  const topFuels = Array.isArray(dsoData.top_fuels) ? dsoData.top_fuels : [];
  const mixHtml = topFuels
    .filter((f) => f.perc > 0.1)
    .map(
      (f) => `
        <div class="fuel-row">
          <div class="fuel-row-top">
            <span class="fuel-name" style="text-transform:capitalize;">${escapeHtml(f.fuel)}</span>
            <span class="fuel-pct">${Number(f.perc).toFixed(1)}%</span>
          </div>
          <div class="fuel-track">
            <div class="fuel-fill" style="width:${Math.min(100, f.perc).toFixed(1)}%;background:#38bdf8"></div>
          </div>
        </div>
      `
    )
    .join("");

  const activeList = (Array.isArray(regionStations) ? regionStations : [])
    .filter((s) => Math.abs(s.mw) > 0.5)
    .sort((a, b) => Math.abs(b.mw) - Math.abs(a.mw))
    .slice(0, 8);

  const topGsps = (Array.isArray(regionGsps) ? regionGsps : [])
    .map((g) => ({ ...g, demand_mw: Number(gspDemand[g.id] || 0) }))
    .sort((a, b) => b.demand_mw - a.demand_mw)
    .slice(0, 6);

  const gspsHtml = topGsps.length
    ? topGsps
        .map(
          (g) => `
            <div class="fuel-row clickable" data-jump-gsp="${escapeHtml(g.id)}" role="button" tabindex="0">
              <div class="fuel-row-top">
                <div class="fuel-name">
                  <span class="gsp-diamond-swatch"></span>
                  <span>${escapeHtml(g.name)}</span>
                </div>
                <div class="fuel-metrics">
                  <span class="fuel-mw">~${Math.round(g.demand_mw).toLocaleString("en-GB")} MW</span>
                </div>
              </div>
            </div>
          `
        )
        .join("")
    : "";

  const stationsHtml = activeList.length
    ? activeList
        .map(
          (s) => `
            <div class="fuel-row clickable" data-jump-station="${escapeHtml(s.id)}" role="button" tabindex="0">
              <div class="fuel-row-top">
                <div class="fuel-name">
                  <span class="fuel-swatch" style="background:${getFuelColor(s.fuel)}"></span>
                  <span>${escapeHtml(s.name)}</span>
                </div>
                <div class="fuel-metrics">
                  <span class="fuel-mw">${formatMW(s.mw, s.mw < 0)}</span>
                </div>
              </div>
            </div>
          `
        )
        .join("")
    : `<div class="status-box">No active transmission stations mapped in this licence area.</div>`;

  drawerContentEl.innerHTML = `
    <header class="drawer-header">
      <div class="drawer-title-group">
        <h2 class="drawer-title">${escapeHtml(name)}</h2>
        <div class="drawer-tags">
          <span class="pill">${escapeHtml(operator)}</span>
          ${gspGroup ? `<span class="pill">GSP ${escapeHtml(gspGroup)}</span>` : ""}
          <span class="pill ${balClass}">${balLabel}</span>
        </div>
      </div>
      <button type="button" class="icon-btn" id="drawer-close-btn" title="Close DSO inspector" aria-label="Close DSO inspector">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </header>

    <div class="drawer-body">
      <div class="drawer-metrics">
        <div class="kpi-card">
          <span class="kpi-label">Est. Demand</span>
          <span class="kpi-value">${formatGW(estDem)}</span>
          <span class="kpi-sub">BM-metered: ${formatGW(bmDem)}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Net Balance</span>
          <span class="kpi-value">${netBal >= 0 ? "+" : "−"}${formatGW(Math.abs(netBal))}</span>
          <span class="kpi-sub">${balLabel}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">In-Area Tx Gen</span>
          <span class="kpi-value">${formatGW(txGen)}</span>
          <span class="kpi-sub">${dsoData.active_stations || 0} active stations</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Solar &amp; Embedded</span>
          <span class="kpi-value">${formatMW(Number(dsoData.solar_mw || 0) + embExp)}</span>
          <span class="kpi-sub">PV ${formatMW(dsoData.solar_mw || 0)} · VLP ${formatMW(embExp)}</span>
        </div>
      </div>

      ${
        mixHtml
          ? `
        <section aria-label="Regional carbon fuel mix">
          <div class="section-header">
            <span>Regional Mix (Carbon API)</span>
            <span class="badge neutral">${carbon != null ? `${carbon} gCO₂/kWh` : ""}</span>
          </div>
          <div class="fuel-list">${mixHtml}</div>
        </section>
      `
          : ""
      }

      ${
        gspsHtml
          ? `
        <section aria-label="Top Grid Supply Points in DSO area">
          <div class="section-header">
            <span>Top Grid Supply Points</span>
            <span class="badge neutral">${regionGsps.length} GSPs</span>
          </div>
          <div class="fuel-list">${gspsHtml}</div>
        </section>
      `
          : ""
      }

      <section aria-label="Top active stations in DSO area">
        <div class="section-header">
          <span>Top Active Stations</span>
          <span class="badge neutral">${activeList.length} shown</span>
        </div>
        <div class="fuel-list">${stationsHtml}</div>
      </section>

      <div class="drawer-coords">
        Est. DSO demand scales live Elexon 2__* Supplier BMU PN shares (${dsoData.active_supplier_bmus || 0} active BMUs) to GB total supply.
      </div>
    </div>
  `;

  drawerContentEl
    .querySelector("#drawer-close-btn")
    ?.addEventListener("click", () => onClose?.());

  drawerContentEl.querySelectorAll("[data-jump-station]").forEach((row) => {
    row.addEventListener("click", () => {
      const sid = row.getAttribute("data-jump-station");
      if (sid) onSelectStation?.(sid);
    });
  });

  drawerContentEl.querySelectorAll("[data-jump-gsp]").forEach((row) => {
    row.addEventListener("click", () => {
      const gid = row.getAttribute("data-jump-gsp");
      if (gid) onSelectGsp?.(gid);
    });
  });

  drawerEl.classList.add("open");
  drawerEl.setAttribute("aria-hidden", "false");
}


const EU_FUEL_COLORS = {
  NUCLEAR: "#a855f7",
  WIND: "#22c55e",
  SOLAR: "#facc15",
  HYDRO: "#06b6d4",
  GEOTHERMAL: "#ec4899",
  BIOMASS: "#84cc16",
  GAS: "#f97316",
  COAL: "#64748b",
  LIGNITE: "#78716c",
  OIL: "#94a3b8",
  OTHER: "#cbd5e1",
};

const EU_FUEL_LABELS = {
  NUCLEAR: "Nuclear",
  WIND: "Wind",
  SOLAR: "Solar",
  HYDRO: "Hydro",
  GEOTHERMAL: "Geothermal",
  BIOMASS: "Biomass",
  GAS: "Gas",
  COAL: "Hard Coal",
  LIGNITE: "Lignite",
  OIL: "Oil",
  OTHER: "Other",
};

export function renderEuropeStatusStrip(containerEl, euData) {
  if (!containerEl || !euData) return;
  const freqs = euData.frequencies || {};
  const summary = euData.summary || {};

  const freqChip = (key, fallbackLabel) => {
    const f = freqs[key];
    const hz = f?.hz != null ? Number(f.hz) : null;
    let cls = "neutral";
    if (hz != null) {
      const dev = Math.abs(hz - 50.0);
      cls = dev >= 0.15 ? "crit" : dev >= 0.08 ? "warn" : "ok";
    }
    return `
      <div class="strip-item" title="${escapeHtml(f?.name || fallbackLabel)} synchronous frequency (${escapeHtml(f?.source || "—")})">
        <div class="strip-text">
          <span class="strip-label">${escapeHtml(f?.short || fallbackLabel)}</span>
          <span class="strip-value ${cls}">${hz != null ? `${hz.toFixed(3)} Hz` : "—"}</span>
        </div>
      </div>
    `;
  };

  const avgP = summary.avg_price_eur_mwh;
  const minP = summary.min_price;
  const maxP = summary.max_price;
  const spreadSub =
    minP && maxP
      ? `${minP.zone} €${Math.round(minP.eur_mwh)} → ${maxP.zone} €${Math.round(maxP.eur_mwh)}`
      : "Day-Ahead EUR/MWh";
  const carbon = summary.carbon_gco2_kwh;
  const carbonCls = carbon == null ? "neutral" : carbon <= 140 ? "ok" : carbon <= 260 ? "warn" : "crit";

  containerEl.innerHTML = `
    ${freqChip("CE", "Cont. EU")}
    <div class="strip-divider" aria-hidden="true"></div>
    ${freqChip("Nordic", "Nordic")}
    <div class="strip-divider" aria-hidden="true"></div>
    ${freqChip("GB", "GB")}
    <div class="strip-divider" aria-hidden="true"></div>
    <div class="strip-item" title="Average current-hour Day-Ahead spot price across European bidding zones">
      <div class="strip-text">
        <span class="strip-label">EU Avg Price</span>
        <span class="strip-value neutral">${avgP != null ? `€${Number(avgP).toFixed(0)}` : "—"}</span>
      </div>
      <span class="strip-sub">${escapeHtml(spreadSub)}</span>
    </div>
    <div class="strip-divider" aria-hidden="true"></div>
    <div class="strip-item" title="Generation-weighted European carbon intensity">
      <div class="strip-text">
        <span class="strip-label">EU Carbon</span>
        <span class="strip-value ${carbonCls}">${carbon != null ? `${carbon} g` : "—"}</span>
      </div>
      <span class="strip-sub">gCO₂/kWh</span>
    </div>
  `;
}

export function renderEuropeLeftPanel(
  panelBodyEl,
  euData,
  {
    euState,
    onChangeEuMode,
    onToggleEuBorders,
    onToggleAnimateFlows,
    onSelectZone,
    onSwitchToGb,
  }
) {
  if (!euData) {
    panelBodyEl.innerHTML = `
      <div class="status-box">
        European live telemetry (<code>./data/europe_live.json</code>) is loading or not yet generated. Run <code>python scripts/fetch_europe.py</code>.
      </div>
    `;
    return;
  }

  const summary = euData.summary || {};
  const mix = Array.isArray(euData.generation_mix) ? euData.generation_mix : [];
  const zones = Object.values(euData.zones || {});
  const totalGenMw = Number(summary.total_generation_mw || 0) || 1;
  const maxFuelMw = Math.max(1, ...mix.map((m) => Number(m.mw) || 0));

  const mixSegmentsHtml = mix
    .map((m) => {
      const share = (Number(m.mw) / totalGenMw) * 100;
      const color = EU_FUEL_COLORS[m.fuel] || "#94a3b8";
      const label = EU_FUEL_LABELS[m.fuel] || m.fuel;
      return `<div class="mix-segment" style="width:${share.toFixed(2)}%;background:${color}" title="${escapeHtml(`${label}: ${formatGW(m.mw)} (${share.toFixed(1)}%)`)}"></div>`;
    })
    .join("");

  const mixRowsHtml = mix
    .map((m) => {
      const color = EU_FUEL_COLORS[m.fuel] || "#94a3b8";
      const label = EU_FUEL_LABELS[m.fuel] || m.fuel;
      const barWidth = Math.min(100, (Number(m.mw) / maxFuelMw) * 100);
      return `
        <div class="fuel-row">
          <div class="fuel-row-top">
            <div class="fuel-name">
              <span class="fuel-swatch" style="background:${color}"></span>
              <span>${escapeHtml(label)}</span>
            </div>
            <div class="fuel-metrics">
              <span class="fuel-mw">${formatGW(m.mw)}</span>
              <span class="fuel-pct">${Number(m.pct || 0).toFixed(1)}%</span>
            </div>
          </div>
          <div class="fuel-track">
            <div class="fuel-fill" style="width:${barWidth.toFixed(1)}%;background:${color}"></div>
          </div>
        </div>
      `;
    })
    .join("");

  const pricedZones = zones
    .filter((z) => z.price_eur_mwh != null && z.zone_id !== "GB")
    .sort((a, b) => b.price_eur_mwh - a.price_eur_mwh);
  const topHigh = pricedZones.slice(0, 4);
  const topLow = pricedZones.slice(-4).reverse();

  const zonePillRow = (z) => `
    <div class="fuel-row clickable" data-eu-zone="${escapeHtml(z.zone_id)}" role="button" tabindex="0">
      <div class="fuel-row-top">
        <div class="fuel-name">
          <span class="fuel-swatch" style="background:${z.price_eur_mwh < 35 ? "#10b981" : z.price_eur_mwh > 120 ? "#f97316" : "#eab308"}"></span>
          <span>${escapeHtml(z.name)} (${escapeHtml(z.zone_id)})</span>
        </div>
        <div class="fuel-metrics">
          <span class="fuel-mw">€${Number(z.price_eur_mwh).toFixed(0)}</span>
          <span class="fuel-pct">/MWh</span>
        </div>
      </div>
    </div>
  `;

  let legendHtml = "";
  if (euState.mode === "price") {
    legendHtml = `
      <div class="carbon-legend">
        <div class="price-gradient"></div>
        <div class="carbon-legend-labels">
          <span>−€10</span>
          <span>€25</span>
          <span>€75</span>
          <span>€130</span>
          <span>€210+/MWh</span>
        </div>
        <div class="dso-hint">Current-hour Day-Ahead spot price · Click any bidding zone</div>
      </div>
    `;
  } else if (euState.mode === "carbon") {
    legendHtml = `
      <div class="carbon-legend">
        <div class="carbon-gradient"></div>
        <div class="carbon-legend-labels">
          <span>15</span>
          <span>120</span>
          <span>260</span>
          <span>520+ gCO₂/kWh</span>
        </div>
        <div class="dso-hint">Estimated from live generation mix · Click any bidding zone</div>
      </div>
    `;
  } else {
    legendHtml = `
      <div class="carbon-legend">
        <div class="balance-gradient"></div>
        <div class="carbon-legend-labels">
          <span>Importer (−5 GW)</span>
          <span>0</span>
          <span>Exporter (+6 GW)</span>
        </div>
        <div class="dso-hint">Net country balance · Click any bidding zone</div>
      </div>
    `;
  }

  panelBodyEl.innerHTML = `
    <section class="kpi-grid" aria-label="European grid summary">
      <div class="kpi-card">
        <span class="kpi-label">EU Generation</span>
        <span class="kpi-value">${(totalGenMw / 1000).toFixed(0)} GW</span>
        <span class="kpi-sub">${summary.countries_reporting || 0} countries</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Low Carbon</span>
        <span class="kpi-value">${Number(summary.low_carbon_pct || 0).toFixed(1)}%</span>
        <span class="kpi-sub">${((Number(summary.low_carbon_mw || 0)) / 1000).toFixed(0)} GW</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Renewables</span>
        <span class="kpi-value">${Number(summary.renewable_pct || 0).toFixed(1)}%</span>
        <span class="kpi-sub">${((Number(summary.renewable_mw || 0)) / 1000).toFixed(0)} GW</span>
      </div>
    </section>

    <section class="mix-bar-wrapper" aria-label="European generation share bar">
      <div class="mix-bar">${mixSegmentsHtml}</div>
    </section>

    <section class="layer-toggles-card" aria-label="European map layers">
      <div class="dso-mode-bar" style="margin-top:0;padding-top:0;border-top:none;">
        <span class="dso-mode-label">Bidding Zones</span>
        <div class="dso-mode-pills">
          <button type="button" class="dso-pill ${euState.mode === "price" ? "active" : ""}" data-eu-mode="price">Price €</button>
          <button type="button" class="dso-pill ${euState.mode === "carbon" ? "active" : ""}" data-eu-mode="carbon">Carbon</button>
          <button type="button" class="dso-pill ${euState.mode === "balance" ? "active" : ""}" data-eu-mode="balance">Net Flow</button>
        </div>
      </div>
      ${legendHtml}
      <div class="layer-toggles-grid" style="margin-top:8px;">
        <label class="layer-toggle">
          <input type="checkbox" id="eu-borders-toggle" ${euState.showBorders ? "checked" : ""} />
          <span class="line-swatch solid" style="background:#38bdf8"></span>
          <span>Border flows (${summary.active_borders || 0})</span>
        </label>
        <label class="layer-toggle">
          <input type="checkbox" id="eu-animate-toggle" ${euState.animateFlows ? "checked" : ""} />
          <span class="line-swatch solid" style="background:linear-gradient(90deg,#38bdf8,#e0f2fe,#38bdf8)"></span>
          <span>Animate flows</span>
        </label>
      </div>
    </section>

    <section aria-label="European generation by fuel type">
      <div class="section-header">
        <span>European Generation</span>
        <span class="badge neutral">${(totalGenMw / 1000).toFixed(1)} GW</span>
      </div>
      <div class="fuel-list">${mixRowsHtml}</div>
    </section>

    ${
      pricedZones.length > 0
        ? `
      <section aria-label="European price spread">
        <div class="section-header">
          <span>Price Spread (Highest / Lowest)</span>
          <span class="badge neutral">${summary.zones_with_price || 0} zones</span>
        </div>
        <div class="fuel-list">
          ${topHigh.map(zonePillRow).join("")}
          ${topLow.map(zonePillRow).join("")}
        </div>
      </section>
    `
        : ""
    }

    <button type="button" class="b6-strip clickable" id="eu-jump-gb-btn" style="width:100%;text-align:left;cursor:pointer;">
      <div class="b6-top">
        <span class="b6-title">Inspect High-Res Great Britain Grid →</span>
        <span class="b6-val normal">264 plants · 338 GSPs</span>
      </div>
    </button>
  `;

  panelBodyEl.querySelectorAll("[data-eu-mode]").forEach((btn) => {
    btn.addEventListener("click", () => onChangeEuMode?.(btn.getAttribute("data-eu-mode")));
  });
  panelBodyEl.querySelector("#eu-borders-toggle")?.addEventListener("change", (e) => {
    onToggleEuBorders?.(Boolean(e.target.checked));
  });
  panelBodyEl.querySelector("#eu-animate-toggle")?.addEventListener("change", (e) => {
    onToggleAnimateFlows?.(Boolean(e.target.checked));
  });
  panelBodyEl.querySelectorAll("[data-eu-zone]").forEach((row) => {
    row.addEventListener("click", () => onSelectZone?.(row.getAttribute("data-eu-zone")));
  });
  panelBodyEl.querySelector("#eu-jump-gb-btn")?.addEventListener("click", () => {
    onSwitchToGb?.();
  });
}

export function renderEuropeZoneDrawer(
  drawerEl,
  drawerContentEl,
  zone,
  { onClose, onSwitchToGb }
) {
  if (!zone) {
    closeStationDrawer(drawerEl);
    return;
  }

  const priceStr =
    zone.price_eur_mwh != null
      ? `€${Number(zone.price_eur_mwh).toFixed(2)}`
      : "—";
  const priceSub = zone.price_gbp_mwh != null
    ? `£${Number(zone.price_gbp_mwh).toFixed(2)}/MWh imbalance`
    : "Day-Ahead EUR/MWh";
  const genMw = Number(zone.generation_mw || 0);
  const loadMw = Number(zone.load_mw || 0);
  const balMw = Number(zone.net_balance_mw || 0);
  const balLabel = balMw >= 0 ? "Net Exporter" : "Net Importer";
  const balCls = balMw >= 0 ? "generating" : "outage-pill";

  const fuels = Array.isArray(zone.fuels) ? zone.fuels : [];
  const maxMw = Math.max(1, ...fuels.map((f) => Number(f.mw) || 0));
  const fuelsHtml = fuels.length
    ? fuels
        .map((f) => {
          const color = EU_FUEL_COLORS[f.fuel] || "#94a3b8";
          const label = EU_FUEL_LABELS[f.fuel] || f.fuel;
          const w = Math.min(100, (Number(f.mw) / maxMw) * 100);
          return `
            <div class="fuel-row">
              <div class="fuel-row-top">
                <div class="fuel-name">
                  <span class="fuel-swatch" style="background:${color}"></span>
                  <span>${escapeHtml(label)}</span>
                </div>
                <div class="fuel-metrics">
                  <span class="fuel-mw">${formatMW(f.mw)}</span>
                  <span class="fuel-pct">${Number(f.pct || 0).toFixed(1)}%</span>
                </div>
              </div>
              <div class="fuel-track">
                <div class="fuel-fill" style="width:${w.toFixed(1)}%;background:${color}"></div>
              </div>
            </div>
          `;
        })
        .join("")
    : `<div class="status-box">No generation breakdown reported for this bidding zone.</div>`;

  drawerContentEl.innerHTML = `
    <header class="drawer-header">
      <div class="drawer-title-group">
        <h2 class="drawer-title">${escapeHtml(zone.name)}</h2>
        <div class="drawer-tags">
          <span class="pill">${escapeHtml(zone.zone_id)}</span>
          <span class="pill">${escapeHtml(zone.sync_area || "EU")} Grid</span>
          <span class="pill ${balCls}">${balLabel}</span>
        </div>
      </div>
      <button type="button" class="icon-btn" id="drawer-close-btn" title="Close zone inspector" aria-label="Close zone inspector">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </header>

    <div class="drawer-body">
      <div class="drawer-metrics">
        <div class="kpi-card">
          <span class="kpi-label">Spot Price</span>
          <span class="kpi-value">${priceStr}</span>
          <span class="kpi-sub">${escapeHtml(priceSub)}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Carbon Intensity</span>
          <span class="kpi-value">${zone.carbon_gco2_kwh != null ? `${zone.carbon_gco2_kwh} g` : "—"}</span>
          <span class="kpi-sub">Low carbon ${zone.low_carbon_pct != null ? `${zone.low_carbon_pct}%` : "—"}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Generation</span>
          <span class="kpi-value">${genMw > 0 ? formatGW(genMw) : "—"}</span>
          <span class="kpi-sub">Load ${loadMw > 0 ? formatGW(loadMw) : "—"}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Net Exchange</span>
          <span class="kpi-value">${balMw >= 0 ? "+" : "−"}${formatGW(Math.abs(balMw))}</span>
          <span class="kpi-sub">${balLabel}</span>
        </div>
      </div>

      ${
        zone.zone_id === "GB"
          ? `<button type="button" class="b6-strip clickable" id="drawer-jump-gb-btn" style="width:100%;text-align:left;cursor:pointer;">
               <div class="b6-top">
                 <span class="b6-title">Open Deep GB Transmission &amp; DSO View →</span>
                 <span class="b6-val normal">Live BMUs &amp; GSPs</span>
               </div>
             </button>`
          : ""
      }

      <section aria-label="Bidding zone fuel mix">
        <div class="section-header">
          <span>Country Fuel Mix</span>
          <span class="badge neutral">${zone.renewable_pct != null ? `${zone.renewable_pct}% ren` : ""}</span>
        </div>
        <div class="fuel-list">${fuelsHtml}</div>
      </section>

      <div class="drawer-coords">
        Source: Fraunhofer ISE Energy-Charts (CC BY 4.0)${zone.timestamp_utc ? ` · Data: ${formatUtcStamp(zone.timestamp_utc)}` : ""}
      </div>
    </div>
  `;

  drawerContentEl.querySelector("#drawer-close-btn")?.addEventListener("click", () => onClose?.());
  drawerContentEl.querySelector("#drawer-jump-gb-btn")?.addEventListener("click", () => onSwitchToGb?.());

  drawerEl.classList.add("open");
  drawerEl.setAttribute("aria-hidden", "false");
}

export function renderGspDrawer(
  drawerEl,
  drawerContentEl,
  gsp,
  demandMw,
  dsoData,
  { onClose, onSelectDsoRegion, childSubs = [], onSelectPrimarySub }
) {
  if (!gsp) {
    closeStationDrawer(drawerEl);
    return;
  }

  const dem = Number(demandMw || 0);
  const weightPct = (Number(gsp.weight_in_dso || 0) * 100).toFixed(1);
  const dsoDemand = dsoData ? Number(dsoData.est_total_demand_mw || 0) : 0;
  const trespLabel =
    gsp.tresp_gwh != null ? `${Number(gsp.tresp_gwh).toFixed(1)} GWh` : "Area share";
  const trespSub =
    gsp.tresp_gwh != null ? "NESO 2026 tRESP weight" : "Uniform DSO weight";
  const dsoCarbon =
    dsoData?.forecast != null ? `${Math.round(dsoData.forecast)} gCO₂/kWh` : "—";

  const subsList = Array.isArray(childSubs) ? childSubs : [];
  const bspCount = subsList.filter((s) => s.tier === "bsp").length;
  const primCount = subsList.filter((s) => s.tier === "primary").length;
  const topSubs = [...subsList]
    .sort((a, b) => (b.kv - a.kv) || a.name.localeCompare(b.name))
    .slice(0, 8);

  const childSubsHtml = topSubs.length
    ? `
      <section aria-label="Downstream BSPs and primary substations">
        <div class="section-header">
          <span>Downstream Substations</span>
          <span class="badge neutral">${bspCount} BSP · ${primCount} Prim</span>
        </div>
        <div class="fuel-list">
          ${topSubs
            .map(
              (s) => `
                <div class="fuel-row clickable" data-jump-sub="${s.id}" role="button" tabindex="0">
                  <div class="fuel-row-top">
                    <div class="fuel-name">
                      <span class="${s.tier === "bsp" ? "sub-bsp-swatch" : "sub-primary-swatch"}"></span>
                      <span>${escapeHtml(s.name)}</span>
                    </div>
                    <div class="fuel-metrics">
                      <span class="fuel-pct">${escapeHtml(s.v_label)}</span>
                    </div>
                  </div>
                </div>
              `
            )
            .join("")}
        </div>
      </section>
    `
    : "";

  drawerContentEl.innerHTML = `
    <header class="drawer-header">
      <div class="drawer-title-group">
        <h2 class="drawer-title">${escapeHtml(gsp.name)}</h2>
        <div class="drawer-tags">
          <span class="pill gsp-pill">
            <span class="gsp-diamond-swatch"></span>
            Grid Supply Point
          </span>
          <span class="pill">${escapeHtml(gsp.id)}</span>
          ${
            gsp.dno_region_id != null
              ? `<button type="button" class="pill clickable-pill" id="gsp-open-dso-btn" title="Open parent DSO inspector">${escapeHtml(gsp.dno_name || `DSO ${gsp.dno_region_id}`)} (${escapeHtml(gsp.gsp_group || "")})</button>`
              : ""
          }
        </div>
      </div>
      <button type="button" class="icon-btn" id="drawer-close-btn" title="Close GSP inspector" aria-label="Close GSP inspector">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </header>

    <div class="drawer-body">
      <div class="drawer-metrics">
        <div class="kpi-card">
          <span class="kpi-label">Est. GSP Demand</span>
          <span class="kpi-value">~${formatMW(dem)}</span>
          <span class="kpi-sub">Supergrid → DSO sink</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Share of DSO</span>
          <span class="kpi-value">${weightPct}%</span>
          <span class="kpi-sub">${escapeHtml(gsp.dno_name || "DSO area")}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Parent DSO Load</span>
          <span class="kpi-value">${dsoDemand > 0 ? formatGW(dsoDemand) : "—"}</span>
          <span class="kpi-sub">Carbon: ${escapeHtml(dsoCarbon)}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">tRESP Baseline</span>
          <span class="kpi-value">${escapeHtml(trespLabel)}</span>
          <span class="kpi-sub">${escapeHtml(trespSub)}</span>
        </div>
      </div>

      ${childSubsHtml}

      <div class="status-box">
        Grid Supply Points (GSPs) are the 400/275 kV → 132/33 kV Supergrid transformers where transmission power steps down into the regional DSO distribution network. Animated Supergrid corridor flows are solved via DC power flow from live generators &amp; interconnectors to these 338 GSP demand sinks.
      </div>

      <div class="drawer-coords">
        Location: ${Number(gsp.lat).toFixed(4)}°N, ${Number(gsp.lon).toFixed(4)}°E · GSP Group ${escapeHtml(gsp.gsp_group || "—")}
      </div>
    </div>
  `;

  drawerContentEl
    .querySelector("#drawer-close-btn")
    ?.addEventListener("click", () => onClose?.());

  drawerContentEl
    .querySelector("#gsp-open-dso-btn")
    ?.addEventListener("click", () => {
      if (gsp.dno_region_id != null) {
        onSelectDsoRegion?.(Number(gsp.dno_region_id));
      }
    });

  drawerContentEl.querySelectorAll("[data-jump-sub]").forEach((row) => {
    row.addEventListener("click", () => {
      const subId = Number(row.getAttribute("data-jump-sub"));
      if (subId) onSelectPrimarySub?.(subId);
    });
  });

  drawerEl.classList.add("open");
  drawerEl.setAttribute("aria-hidden", "false");
}


const EU_FUEL_COLORS = {
  NUCLEAR: "#a855f7",
  WIND: "#22c55e",
  SOLAR: "#facc15",
  HYDRO: "#06b6d4",
  GEOTHERMAL: "#ec4899",
  BIOMASS: "#84cc16",
  GAS: "#f97316",
  COAL: "#64748b",
  LIGNITE: "#78716c",
  OIL: "#94a3b8",
  OTHER: "#cbd5e1",
};

const EU_FUEL_LABELS = {
  NUCLEAR: "Nuclear",
  WIND: "Wind",
  SOLAR: "Solar",
  HYDRO: "Hydro",
  GEOTHERMAL: "Geothermal",
  BIOMASS: "Biomass",
  GAS: "Gas",
  COAL: "Hard Coal",
  LIGNITE: "Lignite",
  OIL: "Oil",
  OTHER: "Other",
};

export function renderEuropeStatusStrip(containerEl, euData) {
  if (!containerEl || !euData) return;
  const freqs = euData.frequencies || {};
  const summary = euData.summary || {};

  const freqChip = (key, fallbackLabel) => {
    const f = freqs[key];
    const hz = f?.hz != null ? Number(f.hz) : null;
    let cls = "neutral";
    if (hz != null) {
      const dev = Math.abs(hz - 50.0);
      cls = dev >= 0.15 ? "crit" : dev >= 0.08 ? "warn" : "ok";
    }
    return `
      <div class="strip-item" title="${escapeHtml(f?.name || fallbackLabel)} synchronous frequency (${escapeHtml(f?.source || "—")})">
        <div class="strip-text">
          <span class="strip-label">${escapeHtml(f?.short || fallbackLabel)}</span>
          <span class="strip-value ${cls}">${hz != null ? `${hz.toFixed(3)} Hz` : "—"}</span>
        </div>
      </div>
    `;
  };

  const avgP = summary.avg_price_eur_mwh;
  const minP = summary.min_price;
  const maxP = summary.max_price;
  const spreadSub =
    minP && maxP
      ? `${minP.zone} €${Math.round(minP.eur_mwh)} → ${maxP.zone} €${Math.round(maxP.eur_mwh)}`
      : "Day-Ahead EUR/MWh";
  const carbon = summary.carbon_gco2_kwh;
  const carbonCls = carbon == null ? "neutral" : carbon <= 140 ? "ok" : carbon <= 260 ? "warn" : "crit";

  containerEl.innerHTML = `
    ${freqChip("CE", "Cont. EU")}
    <div class="strip-divider" aria-hidden="true"></div>
    ${freqChip("Nordic", "Nordic")}
    <div class="strip-divider" aria-hidden="true"></div>
    ${freqChip("GB", "GB")}
    <div class="strip-divider" aria-hidden="true"></div>
    <div class="strip-item" title="Average current-hour Day-Ahead spot price across European bidding zones">
      <div class="strip-text">
        <span class="strip-label">EU Avg Price</span>
        <span class="strip-value neutral">${avgP != null ? `€${Number(avgP).toFixed(0)}` : "—"}</span>
      </div>
      <span class="strip-sub">${escapeHtml(spreadSub)}</span>
    </div>
    <div class="strip-divider" aria-hidden="true"></div>
    <div class="strip-item" title="Generation-weighted European carbon intensity">
      <div class="strip-text">
        <span class="strip-label">EU Carbon</span>
        <span class="strip-value ${carbonCls}">${carbon != null ? `${carbon} g` : "—"}</span>
      </div>
      <span class="strip-sub">gCO₂/kWh</span>
    </div>
  `;
}

export function renderEuropeLeftPanel(
  panelBodyEl,
  euData,
  {
    euState,
    onChangeEuMode,
    onToggleEuBorders,
    onToggleAnimateFlows,
    onSelectZone,
    onSwitchToGb,
  }
) {
  if (!euData) {
    panelBodyEl.innerHTML = `
      <div class="status-box">
        European live telemetry (<code>./data/europe_live.json</code>) is loading or not yet generated. Run <code>python scripts/fetch_europe.py</code>.
      </div>
    `;
    return;
  }

  const summary = euData.summary || {};
  const mix = Array.isArray(euData.generation_mix) ? euData.generation_mix : [];
  const zones = Object.values(euData.zones || {});
  const totalGenMw = Number(summary.total_generation_mw || 0) || 1;
  const maxFuelMw = Math.max(1, ...mix.map((m) => Number(m.mw) || 0));

  const mixSegmentsHtml = mix
    .map((m) => {
      const share = (Number(m.mw) / totalGenMw) * 100;
      const color = EU_FUEL_COLORS[m.fuel] || "#94a3b8";
      const label = EU_FUEL_LABELS[m.fuel] || m.fuel;
      return `<div class="mix-segment" style="width:${share.toFixed(2)}%;background:${color}" title="${escapeHtml(`${label}: ${formatGW(m.mw)} (${share.toFixed(1)}%)`)}"></div>`;
    })
    .join("");

  const mixRowsHtml = mix
    .map((m) => {
      const color = EU_FUEL_COLORS[m.fuel] || "#94a3b8";
      const label = EU_FUEL_LABELS[m.fuel] || m.fuel;
      const barWidth = Math.min(100, (Number(m.mw) / maxFuelMw) * 100);
      return `
        <div class="fuel-row">
          <div class="fuel-row-top">
            <div class="fuel-name">
              <span class="fuel-swatch" style="background:${color}"></span>
              <span>${escapeHtml(label)}</span>
            </div>
            <div class="fuel-metrics">
              <span class="fuel-mw">${formatGW(m.mw)}</span>
              <span class="fuel-pct">${Number(m.pct || 0).toFixed(1)}%</span>
            </div>
          </div>
          <div class="fuel-track">
            <div class="fuel-fill" style="width:${barWidth.toFixed(1)}%;background:${color}"></div>
          </div>
        </div>
      `;
    })
    .join("");

  const pricedZones = zones
    .filter((z) => z.price_eur_mwh != null && z.zone_id !== "GB")
    .sort((a, b) => b.price_eur_mwh - a.price_eur_mwh);
  const topHigh = pricedZones.slice(0, 4);
  const topLow = pricedZones.slice(-4).reverse();

  const zonePillRow = (z) => `
    <div class="fuel-row clickable" data-eu-zone="${escapeHtml(z.zone_id)}" role="button" tabindex="0">
      <div class="fuel-row-top">
        <div class="fuel-name">
          <span class="fuel-swatch" style="background:${z.price_eur_mwh < 35 ? "#10b981" : z.price_eur_mwh > 120 ? "#f97316" : "#eab308"}"></span>
          <span>${escapeHtml(z.name)} (${escapeHtml(z.zone_id)})</span>
        </div>
        <div class="fuel-metrics">
          <span class="fuel-mw">€${Number(z.price_eur_mwh).toFixed(0)}</span>
          <span class="fuel-pct">/MWh</span>
        </div>
      </div>
    </div>
  `;

  let legendHtml = "";
  if (euState.mode === "price") {
    legendHtml = `
      <div class="carbon-legend">
        <div class="price-gradient"></div>
        <div class="carbon-legend-labels">
          <span>−€10</span>
          <span>€25</span>
          <span>€75</span>
          <span>€130</span>
          <span>€210+/MWh</span>
        </div>
        <div class="dso-hint">Current-hour Day-Ahead spot price · Click any bidding zone</div>
      </div>
    `;
  } else if (euState.mode === "carbon") {
    legendHtml = `
      <div class="carbon-legend">
        <div class="carbon-gradient"></div>
        <div class="carbon-legend-labels">
          <span>15</span>
          <span>120</span>
          <span>260</span>
          <span>520+ gCO₂/kWh</span>
        </div>
        <div class="dso-hint">Estimated from live generation mix · Click any bidding zone</div>
      </div>
    `;
  } else {
    legendHtml = `
      <div class="carbon-legend">
        <div class="balance-gradient"></div>
        <div class="carbon-legend-labels">
          <span>Importer (−5 GW)</span>
          <span>0</span>
          <span>Exporter (+6 GW)</span>
        </div>
        <div class="dso-hint">Net country balance · Click any bidding zone</div>
      </div>
    `;
  }

  panelBodyEl.innerHTML = `
    <section class="kpi-grid" aria-label="European grid summary">
      <div class="kpi-card">
        <span class="kpi-label">EU Generation</span>
        <span class="kpi-value">${(totalGenMw / 1000).toFixed(0)} GW</span>
        <span class="kpi-sub">${summary.countries_reporting || 0} countries</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Low Carbon</span>
        <span class="kpi-value">${Number(summary.low_carbon_pct || 0).toFixed(1)}%</span>
        <span class="kpi-sub">${((Number(summary.low_carbon_mw || 0)) / 1000).toFixed(0)} GW</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Renewables</span>
        <span class="kpi-value">${Number(summary.renewable_pct || 0).toFixed(1)}%</span>
        <span class="kpi-sub">${((Number(summary.renewable_mw || 0)) / 1000).toFixed(0)} GW</span>
      </div>
    </section>

    <section class="mix-bar-wrapper" aria-label="European generation share bar">
      <div class="mix-bar">${mixSegmentsHtml}</div>
    </section>

    <section class="layer-toggles-card" aria-label="European map layers">
      <div class="dso-mode-bar" style="margin-top:0;padding-top:0;border-top:none;">
        <span class="dso-mode-label">Bidding Zones</span>
        <div class="dso-mode-pills">
          <button type="button" class="dso-pill ${euState.mode === "price" ? "active" : ""}" data-eu-mode="price">Price €</button>
          <button type="button" class="dso-pill ${euState.mode === "carbon" ? "active" : ""}" data-eu-mode="carbon">Carbon</button>
          <button type="button" class="dso-pill ${euState.mode === "balance" ? "active" : ""}" data-eu-mode="balance">Net Flow</button>
        </div>
      </div>
      ${legendHtml}
      <div class="layer-toggles-grid" style="margin-top:8px;">
        <label class="layer-toggle">
          <input type="checkbox" id="eu-borders-toggle" ${euState.showBorders ? "checked" : ""} />
          <span class="line-swatch solid" style="background:#38bdf8"></span>
          <span>Border flows (${summary.active_borders || 0})</span>
        </label>
        <label class="layer-toggle">
          <input type="checkbox" id="eu-animate-toggle" ${euState.animateFlows ? "checked" : ""} />
          <span class="line-swatch solid" style="background:linear-gradient(90deg,#38bdf8,#e0f2fe,#38bdf8)"></span>
          <span>Animate flows</span>
        </label>
      </div>
    </section>

    <section aria-label="European generation by fuel type">
      <div class="section-header">
        <span>European Generation</span>
        <span class="badge neutral">${(totalGenMw / 1000).toFixed(1)} GW</span>
      </div>
      <div class="fuel-list">${mixRowsHtml}</div>
    </section>

    ${
      pricedZones.length > 0
        ? `
      <section aria-label="European price spread">
        <div class="section-header">
          <span>Price Spread (Highest / Lowest)</span>
          <span class="badge neutral">${summary.zones_with_price || 0} zones</span>
        </div>
        <div class="fuel-list">
          ${topHigh.map(zonePillRow).join("")}
          ${topLow.map(zonePillRow).join("")}
        </div>
      </section>
    `
        : ""
    }

    <button type="button" class="b6-strip clickable" id="eu-jump-gb-btn" style="width:100%;text-align:left;cursor:pointer;">
      <div class="b6-top">
        <span class="b6-title">Inspect High-Res Great Britain Grid →</span>
        <span class="b6-val normal">264 plants · 338 GSPs</span>
      </div>
    </button>
  `;

  panelBodyEl.querySelectorAll("[data-eu-mode]").forEach((btn) => {
    btn.addEventListener("click", () => onChangeEuMode?.(btn.getAttribute("data-eu-mode")));
  });
  panelBodyEl.querySelector("#eu-borders-toggle")?.addEventListener("change", (e) => {
    onToggleEuBorders?.(Boolean(e.target.checked));
  });
  panelBodyEl.querySelector("#eu-animate-toggle")?.addEventListener("change", (e) => {
    onToggleAnimateFlows?.(Boolean(e.target.checked));
  });
  panelBodyEl.querySelectorAll("[data-eu-zone]").forEach((row) => {
    row.addEventListener("click", () => onSelectZone?.(row.getAttribute("data-eu-zone")));
  });
  panelBodyEl.querySelector("#eu-jump-gb-btn")?.addEventListener("click", () => {
    onSwitchToGb?.();
  });
}

export function renderEuropeZoneDrawer(
  drawerEl,
  drawerContentEl,
  zone,
  { onClose, onSwitchToGb }
) {
  if (!zone) {
    closeStationDrawer(drawerEl);
    return;
  }

  const priceStr =
    zone.price_eur_mwh != null
      ? `€${Number(zone.price_eur_mwh).toFixed(2)}`
      : "—";
  const priceSub = zone.price_gbp_mwh != null
    ? `£${Number(zone.price_gbp_mwh).toFixed(2)}/MWh imbalance`
    : "Day-Ahead EUR/MWh";
  const genMw = Number(zone.generation_mw || 0);
  const loadMw = Number(zone.load_mw || 0);
  const balMw = Number(zone.net_balance_mw || 0);
  const balLabel = balMw >= 0 ? "Net Exporter" : "Net Importer";
  const balCls = balMw >= 0 ? "generating" : "outage-pill";

  const fuels = Array.isArray(zone.fuels) ? zone.fuels : [];
  const maxMw = Math.max(1, ...fuels.map((f) => Number(f.mw) || 0));
  const fuelsHtml = fuels.length
    ? fuels
        .map((f) => {
          const color = EU_FUEL_COLORS[f.fuel] || "#94a3b8";
          const label = EU_FUEL_LABELS[f.fuel] || f.fuel;
          const w = Math.min(100, (Number(f.mw) / maxMw) * 100);
          return `
            <div class="fuel-row">
              <div class="fuel-row-top">
                <div class="fuel-name">
                  <span class="fuel-swatch" style="background:${color}"></span>
                  <span>${escapeHtml(label)}</span>
                </div>
                <div class="fuel-metrics">
                  <span class="fuel-mw">${formatMW(f.mw)}</span>
                  <span class="fuel-pct">${Number(f.pct || 0).toFixed(1)}%</span>
                </div>
              </div>
              <div class="fuel-track">
                <div class="fuel-fill" style="width:${w.toFixed(1)}%;background:${color}"></div>
              </div>
            </div>
          `;
        })
        .join("")
    : `<div class="status-box">No generation breakdown reported for this bidding zone.</div>`;

  drawerContentEl.innerHTML = `
    <header class="drawer-header">
      <div class="drawer-title-group">
        <h2 class="drawer-title">${escapeHtml(zone.name)}</h2>
        <div class="drawer-tags">
          <span class="pill">${escapeHtml(zone.zone_id)}</span>
          <span class="pill">${escapeHtml(zone.sync_area || "EU")} Grid</span>
          <span class="pill ${balCls}">${balLabel}</span>
        </div>
      </div>
      <button type="button" class="icon-btn" id="drawer-close-btn" title="Close zone inspector" aria-label="Close zone inspector">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </header>

    <div class="drawer-body">
      <div class="drawer-metrics">
        <div class="kpi-card">
          <span class="kpi-label">Spot Price</span>
          <span class="kpi-value">${priceStr}</span>
          <span class="kpi-sub">${escapeHtml(priceSub)}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Carbon Intensity</span>
          <span class="kpi-value">${zone.carbon_gco2_kwh != null ? `${zone.carbon_gco2_kwh} g` : "—"}</span>
          <span class="kpi-sub">Low carbon ${zone.low_carbon_pct != null ? `${zone.low_carbon_pct}%` : "—"}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Generation</span>
          <span class="kpi-value">${genMw > 0 ? formatGW(genMw) : "—"}</span>
          <span class="kpi-sub">Load ${loadMw > 0 ? formatGW(loadMw) : "—"}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Net Exchange</span>
          <span class="kpi-value">${balMw >= 0 ? "+" : "−"}${formatGW(Math.abs(balMw))}</span>
          <span class="kpi-sub">${balLabel}</span>
        </div>
      </div>

      ${
        zone.zone_id === "GB"
          ? `<button type="button" class="b6-strip clickable" id="drawer-jump-gb-btn" style="width:100%;text-align:left;cursor:pointer;">
               <div class="b6-top">
                 <span class="b6-title">Open Deep GB Transmission &amp; DSO View →</span>
                 <span class="b6-val normal">Live BMUs &amp; GSPs</span>
               </div>
             </button>`
          : ""
      }

      <section aria-label="Bidding zone fuel mix">
        <div class="section-header">
          <span>Country Fuel Mix</span>
          <span class="badge neutral">${zone.renewable_pct != null ? `${zone.renewable_pct}% ren` : ""}</span>
        </div>
        <div class="fuel-list">${fuelsHtml}</div>
      </section>

      <div class="drawer-coords">
        Source: Fraunhofer ISE Energy-Charts (CC BY 4.0)${zone.timestamp_utc ? ` · Data: ${formatUtcStamp(zone.timestamp_utc)}` : ""}
      </div>
    </div>
  `;

  drawerContentEl.querySelector("#drawer-close-btn")?.addEventListener("click", () => onClose?.());
  drawerContentEl.querySelector("#drawer-jump-gb-btn")?.addEventListener("click", () => onSwitchToGb?.());

  drawerEl.classList.add("open");
  drawerEl.setAttribute("aria-hidden", "false");
}

export function renderPrimarySubDrawer(
  drawerEl,
  drawerContentEl,
  sub,
  parentGsp,
  parentGspDemandMw,
  dsoData,
  { onClose, onSelectGsp, onSelectDsoRegion }
) {
  if (!sub) {
    closeStationDrawer(drawerEl);
    return;
  }

  const isBsp = sub.tier === "bsp";
  const tierTitle = isBsp ? "Bulk Supply Point (132 kV)" : `Primary Substation (${sub.kv} kV)`;
  const swatchClass = isBsp ? "sub-bsp-swatch" : "sub-primary-swatch";
  const dsoDemand = dsoData ? Number(dsoData.est_total_demand_mw || 0) : 0;
  const dsoCarbon =
    dsoData?.forecast != null ? `${Math.round(dsoData.forecast)} gCO₂/kWh` : "—";

  drawerContentEl.innerHTML = `
    <header class="drawer-header">
      <div class="drawer-title-group">
        <h2 class="drawer-title">${escapeHtml(sub.name)}</h2>
        <div class="drawer-tags">
          <span class="pill sub-pill">
            <span class="${swatchClass}"></span>
            ${escapeHtml(tierTitle)}
          </span>
          <span class="pill">${escapeHtml(sub.v_label)}</span>
        </div>
      </div>
      <button type="button" class="icon-btn" id="drawer-close-btn" title="Close substation inspector" aria-label="Close substation inspector">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </header>

    <div class="drawer-body">
      <div class="drawer-metrics">
        <div class="kpi-card">
          <span class="kpi-label">Voltage Tier</span>
          <span class="kpi-value">${escapeHtml(sub.v_label)}</span>
          <span class="kpi-sub">${isBsp ? "Sub-transmission BSP" : "Distribution Primary"}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">DSO Operator</span>
          <span class="kpi-value" style="font-size:0.9rem;">${escapeHtml(sub.op || "DSO")}</span>
          <span class="kpi-sub">OpenStreetMap (ODbL)</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Nearest GSP</span>
          <span class="kpi-value" style="font-size:0.9rem;">${escapeHtml(parentGsp?.name || sub.gsp_id || "—")}</span>
          <span class="kpi-sub">${parentGsp ? `~${formatMW(parentGspDemandMw || 0)} est.` : "Parent Supergrid link"}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">DSO Area Load</span>
          <span class="kpi-value">${dsoDemand > 0 ? formatGW(dsoDemand) : "—"}</span>
          <span class="kpi-sub">Carbon: ${escapeHtml(dsoCarbon)}</span>
        </div>
      </div>

      <section aria-label="Upstream network hierarchy">
        <div class="section-header">
          <span>Upstream Hierarchy</span>
          <span class="badge neutral">Click to inspect</span>
        </div>
        <div class="fuel-list">
          ${
            parentGsp
              ? `
            <div class="fuel-row clickable" id="sub-open-gsp-btn" role="button" tabindex="0">
              <div class="fuel-row-top">
                <div class="fuel-name">
                  <span class="gsp-diamond-swatch"></span>
                  <span>Parent GSP: ${escapeHtml(parentGsp.name)} (${escapeHtml(parentGsp.id)})</span>
                </div>
                <div class="fuel-metrics">
                  <span class="fuel-mw">~${Math.round(Number(parentGspDemandMw || 0)).toLocaleString("en-GB")} MW</span>
                </div>
              </div>
            </div>
          `
              : ""
          }
          ${
            sub.dno_id
              ? `
            <div class="fuel-row clickable" id="sub-open-dso-btn" role="button" tabindex="0">
              <div class="fuel-row-top">
                <div class="fuel-name">
                  <span class="fuel-swatch" style="background:#38bdf8"></span>
                  <span>DSO Area: ${escapeHtml(dsoData?.shortname || parentGsp?.dno_name || `Region ${sub.dno_id}`)}</span>
                </div>
                <div class="fuel-metrics">
                  <span class="fuel-pct">${dsoDemand > 0 ? formatGW(dsoDemand) : "View"}</span>
                </div>
              </div>
            </div>
          `
              : ""
          }
        </div>
      </section>

      <div class="status-box">
        ${
          isBsp
            ? "Bulk Supply Points step 132 kV sub-transmission down to 33 kV / 11 kV distribution circuits. The dashed link on the map shows the nearest upstream Grid Supply Point."
            : "Primary substations step 66 kV / 33 kV EHV feeders down to local 11 kV / 6.6 kV neighbourhood networks. Live per-primary SCADA metering sits on each DNO's individual portal."
        }
      </div>

      <div class="drawer-coords">
        Location: ${Number(sub.lat).toFixed(4)}°N, ${Number(sub.lon).toFixed(4)}°E · Source: OpenStreetMap (ODbL)
      </div>
    </div>
  `;

  drawerContentEl
    .querySelector("#drawer-close-btn")
    ?.addEventListener("click", () => onClose?.());

  drawerContentEl
    .querySelector("#sub-open-gsp-btn")
    ?.addEventListener("click", () => {
      if (parentGsp?.id) onSelectGsp?.(parentGsp.id);
    });

  drawerContentEl
    .querySelector("#sub-open-dso-btn")
    ?.addEventListener("click", () => {
      if (sub.dno_id) onSelectDsoRegion?.(Number(sub.dno_id));
    });

  drawerEl.classList.add("open");
  drawerEl.setAttribute("aria-hidden", "false");
}

const EU_FUEL_COLORS = {
  NUCLEAR: "#a855f7",
  WIND: "#22c55e",
  SOLAR: "#facc15",
  HYDRO: "#06b6d4",
  GEOTHERMAL: "#ec4899",
  BIOMASS: "#84cc16",
  GAS: "#f97316",
  COAL: "#64748b",
  LIGNITE: "#78716c",
  OIL: "#94a3b8",
  OTHER: "#cbd5e1",
};

const EU_FUEL_LABELS = {
  NUCLEAR: "Nuclear",
  WIND: "Wind",
  SOLAR: "Solar",
  HYDRO: "Hydro",
  GEOTHERMAL: "Geothermal",
  BIOMASS: "Biomass",
  GAS: "Gas",
  COAL: "Hard Coal",
  LIGNITE: "Lignite",
  OIL: "Oil",
  OTHER: "Other",
};

export function renderEuropeStatusStrip(containerEl, euData) {
  if (!containerEl || !euData) return;
  const freqs = euData.frequencies || {};
  const summary = euData.summary || {};

  const freqChip = (key, fallbackLabel) => {
    const f = freqs[key];
    const hz = f?.hz != null ? Number(f.hz) : null;
    let cls = "neutral";
    if (hz != null) {
      const dev = Math.abs(hz - 50.0);
      cls = dev >= 0.15 ? "crit" : dev >= 0.08 ? "warn" : "ok";
    }
    return `
      <div class="strip-item" title="${escapeHtml(f?.name || fallbackLabel)} synchronous frequency (${escapeHtml(f?.source || "—")})">
        <div class="strip-text">
          <span class="strip-label">${escapeHtml(f?.short || fallbackLabel)}</span>
          <span class="strip-value ${cls}">${hz != null ? `${hz.toFixed(3)} Hz` : "—"}</span>
        </div>
      </div>
    `;
  };

  const avgP = summary.avg_price_eur_mwh;
  const minP = summary.min_price;
  const maxP = summary.max_price;
  const spreadSub =
    minP && maxP
      ? `${minP.zone} €${Math.round(minP.eur_mwh)} → ${maxP.zone} €${Math.round(maxP.eur_mwh)}`
      : "Day-Ahead EUR/MWh";
  const carbon = summary.carbon_gco2_kwh;
  const carbonCls = carbon == null ? "neutral" : carbon <= 140 ? "ok" : carbon <= 260 ? "warn" : "crit";

  containerEl.innerHTML = `
    ${freqChip("CE", "Cont. EU")}
    <div class="strip-divider" aria-hidden="true"></div>
    ${freqChip("Nordic", "Nordic")}
    <div class="strip-divider" aria-hidden="true"></div>
    ${freqChip("GB", "GB")}
    <div class="strip-divider" aria-hidden="true"></div>
    <div class="strip-item" title="Average current-hour Day-Ahead spot price across European bidding zones">
      <div class="strip-text">
        <span class="strip-label">EU Avg Price</span>
        <span class="strip-value neutral">${avgP != null ? `€${Number(avgP).toFixed(0)}` : "—"}</span>
      </div>
      <span class="strip-sub">${escapeHtml(spreadSub)}</span>
    </div>
    <div class="strip-divider" aria-hidden="true"></div>
    <div class="strip-item" title="Generation-weighted European carbon intensity">
      <div class="strip-text">
        <span class="strip-label">EU Carbon</span>
        <span class="strip-value ${carbonCls}">${carbon != null ? `${carbon} g` : "—"}</span>
      </div>
      <span class="strip-sub">gCO₂/kWh</span>
    </div>
  `;
}

export function renderEuropeLeftPanel(
  panelBodyEl,
  euData,
  {
    euState,
    onChangeEuMode,
    onToggleEuBorders,
    onToggleAnimateFlows,
    onSelectZone,
    onSwitchToGb,
  }
) {
  if (!euData) {
    panelBodyEl.innerHTML = `
      <div class="status-box">
        European live telemetry (<code>./data/europe_live.json</code>) is loading or not yet generated. Run <code>python scripts/fetch_europe.py</code>.
      </div>
    `;
    return;
  }

  const summary = euData.summary || {};
  const mix = Array.isArray(euData.generation_mix) ? euData.generation_mix : [];
  const zones = Object.values(euData.zones || {});
  const totalGenMw = Number(summary.total_generation_mw || 0) || 1;
  const maxFuelMw = Math.max(1, ...mix.map((m) => Number(m.mw) || 0));

  const mixSegmentsHtml = mix
    .map((m) => {
      const share = (Number(m.mw) / totalGenMw) * 100;
      const color = EU_FUEL_COLORS[m.fuel] || "#94a3b8";
      const label = EU_FUEL_LABELS[m.fuel] || m.fuel;
      return `<div class="mix-segment" style="width:${share.toFixed(2)}%;background:${color}" title="${escapeHtml(`${label}: ${formatGW(m.mw)} (${share.toFixed(1)}%)`)}"></div>`;
    })
    .join("");

  const mixRowsHtml = mix
    .map((m) => {
      const color = EU_FUEL_COLORS[m.fuel] || "#94a3b8";
      const label = EU_FUEL_LABELS[m.fuel] || m.fuel;
      const barWidth = Math.min(100, (Number(m.mw) / maxFuelMw) * 100);
      return `
        <div class="fuel-row">
          <div class="fuel-row-top">
            <div class="fuel-name">
              <span class="fuel-swatch" style="background:${color}"></span>
              <span>${escapeHtml(label)}</span>
            </div>
            <div class="fuel-metrics">
              <span class="fuel-mw">${formatGW(m.mw)}</span>
              <span class="fuel-pct">${Number(m.pct || 0).toFixed(1)}%</span>
            </div>
          </div>
          <div class="fuel-track">
            <div class="fuel-fill" style="width:${barWidth.toFixed(1)}%;background:${color}"></div>
          </div>
        </div>
      `;
    })
    .join("");

  const pricedZones = zones
    .filter((z) => z.price_eur_mwh != null && z.zone_id !== "GB")
    .sort((a, b) => b.price_eur_mwh - a.price_eur_mwh);
  const topHigh = pricedZones.slice(0, 4);
  const topLow = pricedZones.slice(-4).reverse();

  const zonePillRow = (z) => `
    <div class="fuel-row clickable" data-eu-zone="${escapeHtml(z.zone_id)}" role="button" tabindex="0">
      <div class="fuel-row-top">
        <div class="fuel-name">
          <span class="fuel-swatch" style="background:${z.price_eur_mwh < 35 ? "#10b981" : z.price_eur_mwh > 120 ? "#f97316" : "#eab308"}"></span>
          <span>${escapeHtml(z.name)} (${escapeHtml(z.zone_id)})</span>
        </div>
        <div class="fuel-metrics">
          <span class="fuel-mw">€${Number(z.price_eur_mwh).toFixed(0)}</span>
          <span class="fuel-pct">/MWh</span>
        </div>
      </div>
    </div>
  `;

  let legendHtml = "";
  if (euState.mode === "price") {
    legendHtml = `
      <div class="carbon-legend">
        <div class="price-gradient"></div>
        <div class="carbon-legend-labels">
          <span>−€10</span>
          <span>€25</span>
          <span>€75</span>
          <span>€130</span>
          <span>€210+/MWh</span>
        </div>
        <div class="dso-hint">Current-hour Day-Ahead spot price · Click any bidding zone</div>
      </div>
    `;
  } else if (euState.mode === "carbon") {
    legendHtml = `
      <div class="carbon-legend">
        <div class="carbon-gradient"></div>
        <div class="carbon-legend-labels">
          <span>15</span>
          <span>120</span>
          <span>260</span>
          <span>520+ gCO₂/kWh</span>
        </div>
        <div class="dso-hint">Estimated from live generation mix · Click any bidding zone</div>
      </div>
    `;
  } else {
    legendHtml = `
      <div class="carbon-legend">
        <div class="balance-gradient"></div>
        <div class="carbon-legend-labels">
          <span>Importer (−5 GW)</span>
          <span>0</span>
          <span>Exporter (+6 GW)</span>
        </div>
        <div class="dso-hint">Net country balance · Click any bidding zone</div>
      </div>
    `;
  }

  panelBodyEl.innerHTML = `
    <section class="kpi-grid" aria-label="European grid summary">
      <div class="kpi-card">
        <span class="kpi-label">EU Generation</span>
        <span class="kpi-value">${(totalGenMw / 1000).toFixed(0)} GW</span>
        <span class="kpi-sub">${summary.countries_reporting || 0} countries</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Low Carbon</span>
        <span class="kpi-value">${Number(summary.low_carbon_pct || 0).toFixed(1)}%</span>
        <span class="kpi-sub">${((Number(summary.low_carbon_mw || 0)) / 1000).toFixed(0)} GW</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Renewables</span>
        <span class="kpi-value">${Number(summary.renewable_pct || 0).toFixed(1)}%</span>
        <span class="kpi-sub">${((Number(summary.renewable_mw || 0)) / 1000).toFixed(0)} GW</span>
      </div>
    </section>

    <section class="mix-bar-wrapper" aria-label="European generation share bar">
      <div class="mix-bar">${mixSegmentsHtml}</div>
    </section>

    <section class="layer-toggles-card" aria-label="European map layers">
      <div class="dso-mode-bar" style="margin-top:0;padding-top:0;border-top:none;">
        <span class="dso-mode-label">Bidding Zones</span>
        <div class="dso-mode-pills">
          <button type="button" class="dso-pill ${euState.mode === "price" ? "active" : ""}" data-eu-mode="price">Price €</button>
          <button type="button" class="dso-pill ${euState.mode === "carbon" ? "active" : ""}" data-eu-mode="carbon">Carbon</button>
          <button type="button" class="dso-pill ${euState.mode === "balance" ? "active" : ""}" data-eu-mode="balance">Net Flow</button>
        </div>
      </div>
      ${legendHtml}
      <div class="layer-toggles-grid" style="margin-top:8px;">
        <label class="layer-toggle">
          <input type="checkbox" id="eu-borders-toggle" ${euState.showBorders ? "checked" : ""} />
          <span class="line-swatch solid" style="background:#38bdf8"></span>
          <span>Border flows (${summary.active_borders || 0})</span>
        </label>
        <label class="layer-toggle">
          <input type="checkbox" id="eu-animate-toggle" ${euState.animateFlows ? "checked" : ""} />
          <span class="line-swatch solid" style="background:linear-gradient(90deg,#38bdf8,#e0f2fe,#38bdf8)"></span>
          <span>Animate flows</span>
        </label>
      </div>
    </section>

    <section aria-label="European generation by fuel type">
      <div class="section-header">
        <span>European Generation</span>
        <span class="badge neutral">${(totalGenMw / 1000).toFixed(1)} GW</span>
      </div>
      <div class="fuel-list">${mixRowsHtml}</div>
    </section>

    ${
      pricedZones.length > 0
        ? `
      <section aria-label="European price spread">
        <div class="section-header">
          <span>Price Spread (Highest / Lowest)</span>
          <span class="badge neutral">${summary.zones_with_price || 0} zones</span>
        </div>
        <div class="fuel-list">
          ${topHigh.map(zonePillRow).join("")}
          ${topLow.map(zonePillRow).join("")}
        </div>
      </section>
    `
        : ""
    }

    <button type="button" class="b6-strip clickable" id="eu-jump-gb-btn" style="width:100%;text-align:left;cursor:pointer;">
      <div class="b6-top">
        <span class="b6-title">Inspect High-Res Great Britain Grid →</span>
        <span class="b6-val normal">264 plants · 338 GSPs</span>
      </div>
    </button>
  `;

  panelBodyEl.querySelectorAll("[data-eu-mode]").forEach((btn) => {
    btn.addEventListener("click", () => onChangeEuMode?.(btn.getAttribute("data-eu-mode")));
  });
  panelBodyEl.querySelector("#eu-borders-toggle")?.addEventListener("change", (e) => {
    onToggleEuBorders?.(Boolean(e.target.checked));
  });
  panelBodyEl.querySelector("#eu-animate-toggle")?.addEventListener("change", (e) => {
    onToggleAnimateFlows?.(Boolean(e.target.checked));
  });
  panelBodyEl.querySelectorAll("[data-eu-zone]").forEach((row) => {
    row.addEventListener("click", () => onSelectZone?.(row.getAttribute("data-eu-zone")));
  });
  panelBodyEl.querySelector("#eu-jump-gb-btn")?.addEventListener("click", () => {
    onSwitchToGb?.();
  });
}

export function renderEuropeZoneDrawer(
  drawerEl,
  drawerContentEl,
  zone,
  { onClose, onSwitchToGb }
) {
  if (!zone) {
    closeStationDrawer(drawerEl);
    return;
  }

  const priceStr =
    zone.price_eur_mwh != null
      ? `€${Number(zone.price_eur_mwh).toFixed(2)}`
      : "—";
  const priceSub = zone.price_gbp_mwh != null
    ? `£${Number(zone.price_gbp_mwh).toFixed(2)}/MWh imbalance`
    : "Day-Ahead EUR/MWh";
  const genMw = Number(zone.generation_mw || 0);
  const loadMw = Number(zone.load_mw || 0);
  const balMw = Number(zone.net_balance_mw || 0);
  const balLabel = balMw >= 0 ? "Net Exporter" : "Net Importer";
  const balCls = balMw >= 0 ? "generating" : "outage-pill";

  const fuels = Array.isArray(zone.fuels) ? zone.fuels : [];
  const maxMw = Math.max(1, ...fuels.map((f) => Number(f.mw) || 0));
  const fuelsHtml = fuels.length
    ? fuels
        .map((f) => {
          const color = EU_FUEL_COLORS[f.fuel] || "#94a3b8";
          const label = EU_FUEL_LABELS[f.fuel] || f.fuel;
          const w = Math.min(100, (Number(f.mw) / maxMw) * 100);
          return `
            <div class="fuel-row">
              <div class="fuel-row-top">
                <div class="fuel-name">
                  <span class="fuel-swatch" style="background:${color}"></span>
                  <span>${escapeHtml(label)}</span>
                </div>
                <div class="fuel-metrics">
                  <span class="fuel-mw">${formatMW(f.mw)}</span>
                  <span class="fuel-pct">${Number(f.pct || 0).toFixed(1)}%</span>
                </div>
              </div>
              <div class="fuel-track">
                <div class="fuel-fill" style="width:${w.toFixed(1)}%;background:${color}"></div>
              </div>
            </div>
          `;
        })
        .join("")
    : `<div class="status-box">No generation breakdown reported for this bidding zone.</div>`;

  drawerContentEl.innerHTML = `
    <header class="drawer-header">
      <div class="drawer-title-group">
        <h2 class="drawer-title">${escapeHtml(zone.name)}</h2>
        <div class="drawer-tags">
          <span class="pill">${escapeHtml(zone.zone_id)}</span>
          <span class="pill">${escapeHtml(zone.sync_area || "EU")} Grid</span>
          <span class="pill ${balCls}">${balLabel}</span>
        </div>
      </div>
      <button type="button" class="icon-btn" id="drawer-close-btn" title="Close zone inspector" aria-label="Close zone inspector">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </header>

    <div class="drawer-body">
      <div class="drawer-metrics">
        <div class="kpi-card">
          <span class="kpi-label">Spot Price</span>
          <span class="kpi-value">${priceStr}</span>
          <span class="kpi-sub">${escapeHtml(priceSub)}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Carbon Intensity</span>
          <span class="kpi-value">${zone.carbon_gco2_kwh != null ? `${zone.carbon_gco2_kwh} g` : "—"}</span>
          <span class="kpi-sub">Low carbon ${zone.low_carbon_pct != null ? `${zone.low_carbon_pct}%` : "—"}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Generation</span>
          <span class="kpi-value">${genMw > 0 ? formatGW(genMw) : "—"}</span>
          <span class="kpi-sub">Load ${loadMw > 0 ? formatGW(loadMw) : "—"}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Net Exchange</span>
          <span class="kpi-value">${balMw >= 0 ? "+" : "−"}${formatGW(Math.abs(balMw))}</span>
          <span class="kpi-sub">${balLabel}</span>
        </div>
      </div>

      ${
        zone.zone_id === "GB"
          ? `<button type="button" class="b6-strip clickable" id="drawer-jump-gb-btn" style="width:100%;text-align:left;cursor:pointer;">
               <div class="b6-top">
                 <span class="b6-title">Open Deep GB Transmission &amp; DSO View →</span>
                 <span class="b6-val normal">Live BMUs &amp; GSPs</span>
               </div>
             </button>`
          : ""
      }

      <section aria-label="Bidding zone fuel mix">
        <div class="section-header">
          <span>Country Fuel Mix</span>
          <span class="badge neutral">${zone.renewable_pct != null ? `${zone.renewable_pct}% ren` : ""}</span>
        </div>
        <div class="fuel-list">${fuelsHtml}</div>
      </section>

      <div class="drawer-coords">
        Source: Fraunhofer ISE Energy-Charts (CC BY 4.0)${zone.timestamp_utc ? ` · Data: ${formatUtcStamp(zone.timestamp_utc)}` : ""}
      </div>
    </div>
  `;

  drawerContentEl.querySelector("#drawer-close-btn")?.addEventListener("click", () => onClose?.());
  drawerContentEl.querySelector("#drawer-jump-gb-btn")?.addEventListener("click", () => onSwitchToGb?.());

  drawerEl.classList.add("open");
  drawerEl.setAttribute("aria-hidden", "false");
}
