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
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatCoords(lat, lon) {
  const la = Number(lat);
  const lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return "—";
  const ns = la >= 0 ? "N" : "S";
  const ew = lo >= 0 ? "E" : "W";
  return `${Math.abs(la).toFixed(4)}°${ns}, ${Math.abs(lo).toFixed(4)}°${ew}`;
}

function formatSignedCurrency(val, sym, decimals = 0) {
  const num = Number(val);
  if (!Number.isFinite(num)) return "—";
  return `${num < 0 ? "−" : ""}${sym}${Math.abs(num).toFixed(decimals)}`;
}

function bindActivate(el, handler) {
  if (!el) return;
  el.addEventListener("click", handler);
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      handler(e);
    }
  });
}

function buildFrequencySparklineSvg(trace, strokeColor) {
  if (!Array.isArray(trace) || trace.length < 2) {
    return "";
  }
  const w = 96;
  const h = 24;
  const padY = 2;
  const values = trace
    .filter((p) => p != null && p.hz != null && p.hz !== "")
    .map((p) => Number(p.hz))
    .filter((v) => Number.isFinite(v));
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
  const ftlFreqPipsCount =
    hz != null ? Math.max(4, Math.min(12, Math.round(12 - Math.abs(hz - 50.0) * 32))) : 10;
  const ftlFreqPipsHtml = `<span class="ftl-freq-pips" aria-hidden="true">${Array.from(
    { length: 12 },
    (_, i) => `<span class="ftl-freq-pip ${i < ftlFreqPipsCount ? `on-${freqClass}` : ""}"></span>`
  ).join("")}</span>`;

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

  const warnShortLabel =
    warnLevel >= 3 ? "STEP 3" : warnLevel === 2 ? "STEP 2" : warnLevel === 1 ? "STEP 1" : "NORM";

  containerEl.innerHTML = `
    <div class="strip-item strip-freq" title="GB transmission frequency (last 60 min)">
      <div class="strip-text">
        <span class="strip-label"><span class="lbl-full">Frequency</span><span class="lbl-short">Freq</span></span>
        <span class="strip-value ${freqClass}">${hz != null ? `${hz.toFixed(3)} Hz` : "—"}</span>
      </div>
      ${ftlFreqPipsHtml}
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
        <span class="strip-label"><span class="lbl-full">System Price</span><span class="lbl-short">Price</span></span>
        <span class="strip-value ${priceClass}">${priceVal}</span>
      </div>
      <span class="strip-sub">${priceSub}</span>
    </div>

    <div class="strip-divider" aria-hidden="true"></div>

    <div class="strip-item" title="Great Britain average carbon intensity">
      <div class="strip-text">
        <span class="strip-label"><span class="lbl-full">GB Carbon</span><span class="lbl-short">Carbon</span></span>
        <span class="strip-value ${carbonClass}">${natCarbon != null ? `${natCarbon} g` : "—"}</span>
      </div>
      <span class="strip-sub">${natIdx ? escapeHtml(natIdx) : "gCO₂/kWh"}</span>
    </div>

    <div class="strip-divider" aria-hidden="true"></div>

    <div class="strip-item strip-warn ${warnLevel > 0 ? "has-alert" : ""}" title="${escapeHtml(warnTitle)}">
      ${sparkSvg ? `<span class="strip-mobile-spark"><span class="strip-label">60m</span>${sparkSvg}</span>` : ""}
      <span class="strip-warn-group">
        <span class="warn-pill ${warnClass}">
          <span class="warn-dot"></span>
          <span class="warn-label-full">${escapeHtml(warn.label || "Normal")}</span>
          <span class="warn-label-short">${escapeHtml(warnShortLabel)}</span>
        </span>
        ${spLabel ? `<span class="strip-sp-tag">${escapeHtml(spLabel)}</span>` : ""}
      </span>
    </div>
  `;
  containerEl.classList.remove("europe-strip");
  if (typeof document !== "undefined" && document.body) {
    document.body.classList.toggle("has-grid-alert", warnLevel > 0);
  }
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

  const timesMs = valid.map((p) => (p.t ? Date.parse(p.t) : NaN));
  const hasAllTimes = timesMs.every((t) => Number.isFinite(t));
  const minMs = hasAllTimes ? Math.min(...timesMs) : 0;
  const maxMs = hasAllTimes ? Math.max(...timesMs) : 0;
  const timeSpanMs = maxMs - minMs;

  const xStep = w / (valid.length - 1);
  const xFor = (i) =>
    hasAllTimes && timeSpanMs > 0
      ? ((timesMs[i] - minMs) / timeSpanMs) * w
      : i * xStep;
  const yFor = (mw) => padY + ((maxMw - mw) / span) * (h - padY * 2);
  const yZero = yFor(0).toFixed(1);

  const demandLine = demandVals
    .map((v, i) => `${xFor(i).toFixed(1)},${yFor(v).toFixed(1)}`)
    .join(" ");
  const demandArea = `${xFor(0).toFixed(1)},${yZero} ${demandLine} ${xFor(valid.length - 1).toFixed(1)},${yZero}`;
  const windLine = windVals
    .map((v, i) => `${xFor(i).toFixed(1)},${yFor(v).toFixed(1)}`)
    .join(" ");
  const windArea = `${xFor(0).toFixed(1)},${yZero} ${windLine} ${xFor(valid.length - 1).toFixed(1)},${yZero}`;
  const solarLine = solarVals
    .map((v, i) => `${xFor(i).toFixed(1)},${yFor(v).toFixed(1)}`)
    .join(" ");
  const solarArea = `${xFor(0).toFixed(1)},${yZero} ${solarLine} ${xFor(valid.length - 1).toFixed(1)},${yZero}`;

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
    onChangeWeatherMode,
    onFocusInterconnector,
    onFocusBoundary,
    onFocusCorridor,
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
    const pct = Number(b6.forecast_pct ?? b6.utilization_pct ?? 0);
    const sevClass = b6.is_over_limit || pct >= 90 ? "high" : pct >= 75 ? "medium" : "normal";
    const fillPct = Math.min(100, Math.max(0, pct));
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
    weatherMode: "off",
    animateFlows: true,
  };

  const weatherMode = layers.weatherMode || "off";
  let weatherLegendHtml = "";
  if (weatherMode === "wind" || weatherMode === "both") {
    weatherLegendHtml += `
      <div class="carbon-legend" aria-label="100m hub-height wind scale">
        <div class="wind-gradient"></div>
        <div class="carbon-legend-labels">
          <span>Calm</span>
          <span>6 m/s</span>
          <span>12 m/s</span>
          <span>18+ m/s (100m)</span>
        </div>
        <div class="dso-hint">Live 100 m hub-height wind streamlines (Open-Meteo) · Rendered below grid</div>
      </div>
    `;
  }
  if (weatherMode === "solar" || weatherMode === "both") {
    weatherLegendHtml += `
      <div class="carbon-legend" aria-label="Solar irradiance scale">
        <div class="solar-weather-gradient"></div>
        <div class="carbon-legend-labels">
          <span>Cloud veil</span>
          <span>200 W/m²</span>
          <span>500+ W/m² Sun</span>
        </div>
        <div class="dso-hint">Subtle solar irradiance glow &amp; dense cloud veil (Open-Meteo)</div>
      </div>
    `;
  }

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
      <div class="carbon-legend" aria-label="DSO Area Demand scale">
        <div class="demand-gradient"></div>
        <div class="carbon-legend-labels">
          <span>0.6 GW</span>
          <span>2.2 GW</span>
          <span>3.5 GW</span>
          <span>4.8+ GW</span>
        </div>
        <div class="dso-hint">14 DSO licence areas (est. regional load) · Click any DSO to inspect</div>
      </div>
    `;
  } else if (layers.dsoMode === "gsp_demand") {
    dsoLegendHtml = `
      <div class="carbon-legend" aria-label="GSP Catchment Load Density scale">
        <div class="demand-gradient"></div>
        <div class="carbon-legend-labels">
          <span>0.02</span>
          <span>0.3</span>
          <span>1.2</span>
          <span>15+ MW/km²</span>
        </div>
        <div class="dso-hint">357 NESO GSP catchments (live MW ÷ km²) · Click any GSP to inspect</div>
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

  const prevPinchOpen = Boolean(panelBodyEl.querySelector(".pinch-details:not(.validation-details)")?.open);
  const prevValidationOpen = Boolean(panelBodyEl.querySelector(".validation-details")?.open);
  const prevScrollTop = panelBodyEl.scrollTop;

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
        <label class="layer-toggle" title="477 ETYS 400/275/132 kV transmission substations (688 electrical buses, 1,128 circuits)">
          <input type="checkbox" data-grid-layer="etysSubs" ${layers.etysSubs !== false ? "checked" : ""} />
          <span class="etys-hex-swatch"></span>
          <span>ETYS subs</span>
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
      <div class="dso-mode-bar" role="group" aria-label="Regional choropleth overlay mode">
        <span class="dso-mode-label">Regions</span>
        <div class="dso-mode-pills">
          <button type="button" class="dso-pill ${layers.dsoMode === "off" ? "active" : ""}" data-dso-mode="off" title="Hide regional overlays">Off</button>
          <button type="button" class="dso-pill ${layers.dsoMode === "carbon" ? "active" : ""}" data-dso-mode="carbon" title="14 DSO licence areas by Carbon Intensity (gCO₂/kWh)">Carbon</button>
          <button type="button" class="dso-pill ${layers.dsoMode === "demand" ? "active" : ""}" data-dso-mode="demand" title="14 DSO licence areas by Total Demand (GW)">DSO</button>
          <button type="button" class="dso-pill ${layers.dsoMode === "gsp_demand" ? "active" : ""}" data-dso-mode="gsp_demand" title="357 NESO GSP catchments by Load Density (MW/km²)">GSP</button>
          <button type="button" class="dso-pill ${layers.dsoMode === "balance" ? "active" : ""}" data-dso-mode="balance" title="14 DSO licence areas by Net Import/Export Balance">Net</button>
        </div>
      </div>
      ${dsoLegendHtml}
      <div class="dso-mode-bar" role="group" aria-label="Subtle weather underlay mode">
        <span class="dso-mode-label">Weather</span>
        <div class="dso-mode-pills">
          <button type="button" class="dso-pill ${weatherMode === "off" ? "active" : ""}" data-weather-mode="off">Off</button>
          <button type="button" class="dso-pill ${weatherMode === "wind" ? "active" : ""}" data-weather-mode="wind">Wind</button>
          <button type="button" class="dso-pill ${weatherMode === "solar" ? "active" : ""}" data-weather-mode="solar">Solar</button>
          <button type="button" class="dso-pill ${weatherMode === "both" ? "active" : ""}" data-weather-mode="both">Both</button>
        </div>
      </div>
      ${weatherLegendHtml}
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

    ${buildPinchAndFlopCardHtml(data.pinch_points, data.flop_transfers)}

    ${buildModelCrossCheckCardHtml(data.validation)}
  `;

  const newPinchDetails = panelBodyEl.querySelector(".pinch-details:not(.validation-details)");
  if (newPinchDetails && prevPinchOpen) {
    newPinchDetails.open = true;
  }
  const newValidationDetails = panelBodyEl.querySelector(".validation-details");
  if (newValidationDetails && prevValidationOpen) {
    newValidationDetails.open = true;
  }
  panelBodyEl.scrollTop = prevScrollTop;

  panelBodyEl.querySelectorAll("[data-fuel-filter]").forEach((rowEl) => {
    bindActivate(rowEl, () => {
      const fuel = rowEl.getAttribute("data-fuel-filter");
      onToggleFuel?.(fuel);
    });
  });

  panelBodyEl.querySelectorAll("[data-special-filter]").forEach((btnEl) => {
    btnEl.addEventListener("click", () => {
      const mode = btnEl.getAttribute("data-special-filter");
      onToggleSpecialFilter?.(mode);
    });
  });

  bindActivate(panelBodyEl.querySelector("#focus-b6-btn"), () => {
    onFocusBoundary?.("B6");
  });

  panelBodyEl.querySelectorAll("[data-ic-focus]").forEach((rowEl) => {
    bindActivate(rowEl, () => {
      const code = rowEl.getAttribute("data-ic-focus");
      onFocusInterconnector?.(code);
    });
  });

  panelBodyEl.querySelectorAll("[data-corridor-focus]").forEach((rowEl) => {
    bindActivate(rowEl, () => {
      const lat = Number(rowEl.getAttribute("data-lat"));
      const lon = Number(rowEl.getAttribute("data-lon"));
      const siteId = rowEl.getAttribute("data-site-id") || null;
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        onFocusCorridor?.({ lat, lon, siteId });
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

  panelBodyEl.querySelectorAll("[data-weather-mode]").forEach((btnEl) => {
    btnEl.addEventListener("click", () => {
      const mode = btnEl.getAttribute("data-weather-mode");
      onChangeWeatherMode?.(mode);
    });
  });

  const clearBtn = panelBodyEl.querySelector("#clear-fuel-filter");
  if (clearBtn) {
    clearBtn.addEventListener("click", () => {
      if (activeFuel) {
        onToggleFuel?.(null);
      } else if (specialFilter) {
        onToggleSpecialFilter?.(null);
      }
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
  {
    onClose,
    gridConnection = null,
    localWeather = null,
    onSelectGridConnection = null,
    onOpenInSchematic = null,
  }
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
  const capFactorNum =
    station.capacity_factor != null ? Number(station.capacity_factor) : null;
  const capFactorPct =
    capFactorNum != null && Number.isFinite(capFactorNum)
      ? `${capFactorNum < 0 ? "−" : ""}${Math.abs(capFactorNum * 100).toFixed(1)}%`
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
          ${station.estimated ? `<span class="pill">Est. · Crown Dependency</span>` : ""}
          ${
            station.outage_mw > 0.5
              ? `<span class="pill outage-pill">${escapeHtml(station.outage_type || "REMIT")} Outage</span>`
              : ""
          }
        </div>
      </div>
      <div class="drawer-header-actions">
        ${
          onOpenInSchematic && !station.estimated
            ? `<button type="button" class="spotlight-toggle-btn" id="drawer-schematic-btn" title="Locate in full GB network schematic (S)">⊞ Schematic</button>`
            : ""
        }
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
      </div>
    </header>

    <div class="drawer-body">
      <div class="drawer-metrics">
        <div class="kpi-card">
          <span class="kpi-label">${station.estimated ? "Est. Output" : "Live Output"}</span>
          <span class="kpi-value">${station.estimated && mw > 0 ? "~" : ""}${formatMW(mw, mw < 0)}</span>
          <span class="kpi-sub">${station.estimated ? "Annual utility model" : "PN + BOALF"}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">${station.estimated ? "Operator" : "Planned (FPN)"}</span>
          <span class="kpi-value" style="${station.estimated ? "font-size:0.9rem;" : ""}">${station.estimated ? escapeHtml(station.operator || "Local Utility") : formatMW(fpnMw, fpnMw < 0)}</span>
          <span class="kpi-sub ${station.estimated ? "" : deltaClass}">${station.estimated ? "Outside Elexon BM" : `BOA Δ ${formatMW(deltaMw, true)}`}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Capacity</span>
          <span class="kpi-value">${capMw ? formatMW(capMw) : "—"}</span>
          <span class="kpi-sub">${station.estimated ? "Installed nameplate" : "Registered / REPD"}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Load Factor</span>
          <span class="kpi-value">${capFactorPct}</span>
          <span class="kpi-sub">${station.estimated ? "Est. / Capacity" : "Live / Capacity"}</span>
        </div>
      </div>

      ${curtailHtml}
      ${outageHtml}

      ${
        gridConnection
          ? `
        <section aria-label="Grid connection point">
          <div class="section-header">
            <span>Grid Connection</span>
            <span class="badge ${mw > 0.5 ? "downstream" : mw < -0.5 ? "upstream" : "neutral"}">${gridConnection.dist_km != null ? `${Number(gridConnection.dist_km).toFixed(1)} km` : "Linked"}</span>
          </div>
          <div class="fuel-list">
            <div class="fuel-row clickable" id="station-open-grid-btn" role="button" tabindex="0">
              <div class="fuel-row-top">
                <div class="fuel-name">
                  <span class="${
                    gridConnection.target_kind === "gsp"
                      ? "gsp-diamond-swatch"
                      : gridConnection.target_kind === "bsp"
                        ? "sub-bsp-swatch"
                        : "fuel-swatch"
                  }" style="${
                    gridConnection.target_kind !== "gsp" && gridConnection.target_kind !== "bsp"
                      ? `background:${Number(gridConnection.target_kv || 0) >= 400 ? "#38bdf8" : Number(gridConnection.target_kv || 0) >= 275 ? "#818cf8" : "#2dd4bf"}`
                      : ""
                  }"></span>
                  <span>${mw < -0.5 ? "←" : "→"} ${escapeHtml(gridConnection.target_name || "Connected Substation")}</span>
                </div>
                <div class="fuel-metrics">
                  <span class="fuel-pct">${gridConnection.target_kv ? `${gridConnection.target_kv} kV` : "Inspect"}</span>
                </div>
              </div>
            </div>
          </div>
        </section>
      `
          : ""
      }

      ${
        station.estimated
          ? `<div class="status-box">${escapeHtml(station.estimated_note || "Estimated output based on published annual utility statistics.")}</div>`
          : `<section aria-label="Per-BMU live breakdown">
               <div class="section-header">
                 <span>BMU Breakdown</span>
                 <span class="badge neutral">${bmus.length} unit${bmus.length === 1 ? "" : "s"}</span>
               </div>
               ${bmuTableHtml}
             </section>`
      }

      <div class="drawer-coords">
        Location: ${formatCoords(station.lat, station.lon)}${
          localWeather
            ? ` · 100m Wind: ${Number(localWeather.speed_ms).toFixed(1)} m/s ${escapeHtml(localWeather.compass)}${
                localWeather.irradiance_wm2 > 5 ? ` · ${localWeather.irradiance_wm2} W/m²` : ""
              }`
            : ""
        }
      </div>
    </div>
  `;

  drawerContentEl
    .querySelector("#drawer-close-btn")
    ?.addEventListener("click", () => onClose?.());

  drawerContentEl
    .querySelector("#drawer-schematic-btn")
    ?.addEventListener("click", () => onOpenInSchematic?.());

  bindActivate(drawerContentEl.querySelector("#station-open-grid-btn"), () => {
    if (gridConnection) onSelectGridConnection?.(gridConnection);
  });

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
  const hasNetBal = dsoData.net_balance_mw != null;
  const netBal = hasNetBal ? Number(dsoData.net_balance_mw) : 0;
  const carbon = dsoData.forecast;
  const carbonIdx = dsoData.index || "";

  const balClass = !hasNetBal || Math.abs(netBal) < 0.5
    ? "neutral"
    : netBal > 0
      ? "generating"
      : "outage-pill";
  const balLabel = !hasNetBal
    ? "No Balance Data"
    : Math.abs(netBal) < 0.5
      ? "Balanced"
      : netBal > 0
        ? "Net Exporter"
        : "Net Importer";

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
          <span class="kpi-value">${!hasNetBal ? "—" : Math.abs(netBal) < 0.5 ? "0.00 GW" : `${netBal > 0 ? "+" : "−"}${formatGW(Math.abs(netBal))}`}</span>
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
    bindActivate(row, () => {
      const sid = row.getAttribute("data-jump-station");
      if (sid) onSelectStation?.(sid);
    });
  });

  drawerContentEl.querySelectorAll("[data-jump-gsp]").forEach((row) => {
    bindActivate(row, () => {
      const gid = row.getAttribute("data-jump-gsp");
      if (gid) onSelectGsp?.(gid);
    });
  });

  drawerEl.classList.add("open");
  drawerEl.setAttribute("aria-hidden", "false");
}

function buildConnectedStationsSectionHtml(connectedStations) {
  const list = Array.isArray(connectedStations) ? connectedStations : [];
  if (!list.length) return "";
  const totalMw = list.reduce((sum, s) => sum + Number(s.mw || 0), 0);
  const badgeText =
    Math.abs(totalMw) >= 0.5
      ? `${formatMW(totalMw, true)} · ${list.length} ${list.length === 1 ? "plant" : "plants"}`
      : `${list.length} connected`;
  const badgeCls = totalMw > 0.5 ? "upstream" : totalMw < -0.5 ? "downstream" : "neutral";

  return `
    <section aria-label="Connected power stations">
      <div class="section-header">
        <span>⚡ Connected Generation</span>
        <span class="badge ${badgeCls}">${escapeHtml(badgeText)}</span>
      </div>
      <div class="fuel-list">
        ${list
          .map((st) => {
            const mw = Number(st.mw || 0);
            const cap = Number(st.capacity_mw || 0);
            const color = getFuelColor(st.fuel);
            const pct = cap > 0 ? Math.min(100, Math.round((Math.abs(mw) / cap) * 100)) : mw > 0.5 ? 100 : 0;
            const mwCls = mw > 0.5 ? "import-txt" : mw < -0.5 ? "export-txt" : "";
            const mwText =
              mw > 0.5
                ? `+${Math.round(mw).toLocaleString("en-GB")} MW`
                : mw < -0.5
                  ? `−${Math.round(Math.abs(mw)).toLocaleString("en-GB")} MW`
                  : "0 MW";
            return `
              <div class="fuel-row clickable" data-jump-station="${escapeHtml(st.id)}" role="button" tabindex="0">
                <div class="fuel-row-top">
                  <div class="fuel-name" style="min-width:0;">
                    <span class="fuel-swatch" style="background:${color}"></span>
                    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(st.name)}</span>
                    <span class="etys-ckt-tag">${escapeHtml(getFuelLabel(st.fuel))}</span>
                  </div>
                  <div class="fuel-metrics">
                    <span class="fuel-mw ${mwCls}">${mwText}</span>
                    ${cap > 0 ? `<span class="fuel-pct">${Math.round(cap)} MW</span>` : ""}
                  </div>
                </div>
                <div class="fuel-track">
                  <div class="fuel-fill" style="width:${pct}%;background:${color}"></div>
                </div>
              </div>
            `;
          })
          .join("")}
      </div>
    </section>
  `;
}

export function renderGspDrawer(
  drawerEl,
  drawerContentEl,
  gsp,
  demandMw,
  dsoData,
  {
    onClose,
    onSelectDsoRegion,
    childSubs = [],
    onSelectPrimarySub,
    etysSite = null,
    etysSiteFlow = null,
    corridorFlows = null,
    onSelectEtysSub = null,
    connectedStations = [],
    onSelectStation = null,
    onOpenInSchematic = null,
    spotlightDim = true,
    onToggleSpotlight = null,
  }
) {
  if (!gsp) {
    closeStationDrawer(drawerEl);
    return;
  }

  const rawDem = Number(demandMw || 0);
  const gspIdsAtSite = Array.isArray(etysSite?.gsp_ids) ? etysSite.gsp_ids : [];
  const isSingleGspSite = gspIdsAtSite.length <= 1;
  const solvedSiteLoad =
    Array.isArray(etysSiteFlow) && etysSiteFlow.length >= 2 ? Math.max(0, Number(etysSiteFlow[1] || 0)) : null;
  // On single-GSP sites, display the exact DC-reconciled GSP demand so the KPI card and
  // Bus Throughput balance bar match to the MW (never ~13 MW vs -12 MW).
  const dem = isSingleGspSite && solvedSiteLoad != null ? solvedSiteLoad : rawDem;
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
          <span>➡ Downstream Distribution</span>
          <span class="badge downstream">${bspCount} BSP · ${primCount} Prim</span>
        </div>
        <div class="fuel-list">
          ${topSubs
            .map(
              (s) => `
                <div class="fuel-row clickable" data-jump-sub="${s.id}" role="button" tabindex="0">
                  <div class="fuel-row-top">
                    <div class="fuel-name">
                      <span class="${s.tier === "bsp" ? "sub-bsp-swatch" : "sub-primary-swatch"}"></span>
                      <span>→ ${escapeHtml(s.name)}</span>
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
            gsp.minor_flop
              ? `<span class="pill">FLOP ${escapeHtml(gsp.minor_flop)}</span>`
              : ""
          }
          ${
            etysSite?.voltages?.length
              ? `<span class="pill etys-kv-pill">${etysSite.voltages.map((v) => `${v} kV`).join(" / ")}</span>`
              : ""
          }
          ${
            gsp.dno_region_id != null
              ? `<button type="button" class="pill clickable-pill" id="gsp-open-dso-btn" title="Open parent DSO inspector">${escapeHtml(gsp.dno_name || `DSO ${gsp.dno_region_id}`)} (${escapeHtml(gsp.gsp_group || "")})</button>`
              : ""
          }
        </div>
      </div>
      <div class="drawer-header-actions">
        ${
          onOpenInSchematic
            ? `<button type="button" class="spotlight-toggle-btn" id="drawer-schematic-btn" title="Locate in full GB network schematic (S)">⊞ Schematic</button>`
            : ""
        }
        <button type="button" class="spotlight-toggle-btn ${spotlightDim ? "active" : ""}" id="drawer-spotlight-btn" title="Dim unrelated background grid corridors">
          ${spotlightDim ? "● Spotlight" : "○ Spotlight"}
        </button>
        <button type="button" class="icon-btn" id="drawer-close-btn" title="Close GSP inspector" aria-label="Close GSP inspector">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>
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

      ${buildConnectedStationsSectionHtml(connectedStations)}

      ${buildEtysCircuitsSectionHtml(etysSite, corridorFlows, etysSiteFlow)}

      ${childSubsHtml}

      <div class="status-box">
        Grid Supply Points (GSPs) are the 400/275 kV → 132/33 kV Supergrid transformers where transmission power steps down into the regional DSO distribution network. Animated Supergrid corridor flows are solved on the 688-bus, 1,128-circuit ETYS DC network model from live generators &amp; interconnectors to these 338 GSP demand sinks.
      </div>

      <div class="drawer-coords">
        Location: ${formatCoords(gsp.lat, gsp.lon)} · GSP Group ${escapeHtml(gsp.gsp_group || "—")}
      </div>
    </div>
  `;

  drawerContentEl
    .querySelector("#drawer-close-btn")
    ?.addEventListener("click", () => onClose?.());

  drawerContentEl
    .querySelector("#drawer-spotlight-btn")
    ?.addEventListener("click", () => onToggleSpotlight?.());

  drawerContentEl
    .querySelector("#drawer-schematic-btn")
    ?.addEventListener("click", () => onOpenInSchematic?.());

  drawerContentEl
    .querySelector("#gsp-open-dso-btn")
    ?.addEventListener("click", () => {
      if (gsp.dno_region_id != null) {
        onSelectDsoRegion?.(Number(gsp.dno_region_id));
      }
    });

  drawerContentEl.querySelectorAll("[data-jump-sub]").forEach((row) => {
    bindActivate(row, () => {
      const subId = Number(row.getAttribute("data-jump-sub"));
      if (subId) onSelectPrimarySub?.(subId);
    });
  });

  drawerContentEl.querySelectorAll("[data-jump-etys]").forEach((row) => {
    bindActivate(row, () => {
      const peerId = row.getAttribute("data-jump-etys");
      if (peerId) onSelectEtysSub?.(peerId);
    });
  });

  drawerContentEl.querySelectorAll("[data-jump-station]").forEach((row) => {
    bindActivate(row, () => {
      const sid = row.getAttribute("data-jump-station");
      if (sid) onSelectStation?.(sid);
    });
  });

  drawerEl.classList.add("open");
  drawerEl.setAttribute("aria-hidden", "false");
}

function buildPinchAndFlopCardHtml(pinchPoints, flopTransfers) {
  const pinches = Array.isArray(pinchPoints) ? pinchPoints.slice(0, 6) : [];
  const flops = Array.isArray(flopTransfers) ? flopTransfers.slice(0, 6) : [];
  if (!pinches.length && !flops.length) return "";

  const topLoadPct = pinches.length ? Math.round(Number(pinches[0].load_pct || 0)) : 0;
  const badgeClass = topLoadPct >= 80 ? "export" : topLoadPct >= 55 ? "neutral" : "import";

  const pinchRowsHtml = pinches
    .map((p) => {
      const absMw = Math.round(Math.abs(Number(p.flow_mw || 0)));
      const pct = Math.round(Number(p.load_pct || 0));
      const barW = Math.min(100, Math.max(4, pct));
      const barColor = pct >= 85 ? "#f43f5e" : pct >= 60 ? "#f59e0b" : "#38bdf8";
      const cktTag = p.hvdc ? "HVDC" : `${p.kv}kV · ${p.circuits}×`;
      return `
        <div
          class="fuel-row clickable"
          data-corridor-focus="1"
          data-lat="${p.lat}"
          data-lon="${p.lon}"
          data-site-id="${escapeHtml(p.u_site || "")}"
          role="button"
          tabindex="0"
          title="Fly to ${escapeHtml(p.name)} (${absMw} MW / ${p.cap_mw} MW thermal proxy)"
        >
          <div class="fuel-row-top">
            <div class="fuel-name" style="min-width:0;">
              <span class="fuel-swatch" style="background:${barColor}"></span>
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(p.name)}</span>
            </div>
            <div class="fuel-metrics">
              <span class="fuel-mw">${absMw.toLocaleString("en-GB")} MW</span>
              <span class="fuel-pct" style="color:${barColor};">${pct}%</span>
            </div>
          </div>
          <div class="fuel-track">
            <div class="fuel-fill" style="width:${barW}%;background:${barColor};"></div>
          </div>
          <div class="pinch-sub-row">
            <span>${escapeHtml(cktTag)}</span>
            ${p.flop_pair ? `<span>FLOP ${escapeHtml(p.flop_pair)}</span>` : ""}
          </div>
        </div>
      `;
    })
    .join("");

  const flopRowsHtml = flops
    .map((f) => {
      const mw = Math.round(Number(f.mw || 0));
      return `
        <div
          class="flop-chip clickable"
          data-corridor-focus="1"
          data-lat="${f.lat}"
          data-lon="${f.lon}"
          role="button"
          tabindex="0"
          title="Fly to inter-FLOP tie ${escapeHtml(f.pair)} (${f.circuits} circuit${f.circuits === 1 ? "" : "s"})"
        >
          <span class="flop-pair">${escapeHtml(f.pair)}</span>
          <span class="flop-mw">${mw >= 1000 ? `${(mw / 1000).toFixed(2)} GW` : `${mw} MW`}</span>
          <span class="flop-ckts">${f.circuits} ckt${f.circuits === 1 ? "" : "s"}</span>
        </div>
      `;
    })
    .join("");

  return `
    <details class="pinch-details" aria-label="Congested corridors and FLOP flows">
      <summary class="pinch-summary">
        <span>ETYS Pinch Points &amp; FLOP Flows</span>
        <span class="badge ${badgeClass}">Max ${topLoadPct}%</span>
      </summary>
      <div class="pinch-body">
        ${
          pinchRowsHtml
            ? `<div class="pinch-sub-label">Top Loaded 400/275 kV Corridors (689-Bus DC Flow)</div>
               <div class="fuel-list">${pinchRowsHtml}</div>`
            : ""
        }
        ${
          flopRowsHtml
            ? `<div class="pinch-sub-label" style="margin-top:10px;">Top Inter-FLOP Net Transfers</div>
               <div class="flop-grid">${flopRowsHtml}</div>`
            : ""
        }
      </div>
    </details>
  `;
}

function buildModelCrossCheckCardHtml(validation) {
  if (!validation || typeof validation !== "object") return "";
  const covPct = validation.coverage_pct;
  const badgeClass =
    covPct == null ? "neutral" : covPct >= 85 ? "import" : covPct >= 70 ? "neutral" : "export";
  const badgeLabel = covPct != null ? `${Math.round(covPct)}% BMU Match` : "Live Check";

  const fuelRowsHtml = (validation.by_fuel || [])
    .map((r) => {
      const color = getFuelColor(r.fuel);
      const pctNum = r.pct != null ? Math.round(r.pct) : null;
      const barW = pctNum != null ? Math.min(100, Math.max(3, Math.abs(pctNum))) : 0;
      const mStr = Math.round(Number(r.mapped_mw || 0)).toLocaleString("en-GB");
      const fStr = Math.round(Number(r.fuelinst_mw || 0)).toLocaleString("en-GB");
      return `
        <div class="fuel-row">
          <div class="fuel-row-top">
            <div class="fuel-name">
              <span class="fuel-swatch" style="background:${color}"></span>
              <span>${escapeHtml(getFuelLabel(r.fuel))}</span>
            </div>
            <div class="fuel-metrics">
              <span class="fuel-mw">${mStr} / ${fStr} MW</span>
              <span class="fuel-pct">${pctNum != null ? `${pctNum}%` : "—"}</span>
            </div>
          </div>
          <div class="fuel-track">
            <div class="fuel-fill" style="width:${barW}%;background:${color};"></div>
          </div>
        </div>
      `;
    })
    .join("");

  const bndRowsHtml = (validation.boundaries || [])
    .map((b) => {
      const dcMw = Math.round(Number(b.dc_mw || 0));
      const nesoMw = Math.round(Number(b.neso_mw || 0));
      const diffMw = Math.round(Number(b.diff_mw || 0));
      const diffCls = Math.abs(diffMw) <= 450 ? "import-txt" : Math.abs(diffMw) <= 900 ? "" : "export-txt";
      const diffStr = `${diffMw >= 0 ? "+" : "−"}${Math.abs(diffMw).toLocaleString("en-GB")}`;
      return `
        <tr>
          <td><strong>${escapeHtml(b.id)}</strong> <span style="color:var(--text-muted)">${escapeHtml(b.name)}</span></td>
          <td class="num">${dcMw.toLocaleString("en-GB")}</td>
          <td class="num">${nesoMw.toLocaleString("en-GB")}</td>
          <td class="num ${diffCls}">${diffStr}</td>
        </tr>
      `;
    })
    .join("");

  const scaleStr = validation.load_scale != null ? `${Number(validation.load_scale).toFixed(2)}×` : "—";
  const ovlCount = Number(validation.overloaded_corridors || 0);
  const embSolar = Math.round(Number(validation.embedded_solar_mw || 0));

  return `
    <details class="pinch-details validation-details" aria-label="Power flow and generation cross-check">
      <summary class="pinch-summary">
        <span>Model Cross-Check</span>
        <span class="badge ${badgeClass}">${escapeHtml(badgeLabel)}</span>
      </summary>
      <div class="pinch-body">
        <div class="pinch-sub-row" style="margin-bottom:8px;">
          <span>KCL: <strong class="import-txt">OK</strong> (${validation.bus_count || 689} buses)</span>
          <span>GSP scale: <strong>${scaleStr}</strong> · Overloads: <strong class="${ovlCount ? "export-txt" : "import-txt"}">${ovlCount}</strong></span>
        </div>
        ${
          fuelRowsHtml
            ? `<div class="pinch-sub-label">Mapped Stations vs Elexon FUELINST (Tx)${embSolar >= 10 ? ` · Solar +${embSolar.toLocaleString("en-GB")} MW emb.` : ""}</div>
               <div class="fuel-list">${fuelRowsHtml}</div>`
            : ""
        }
        ${
          bndRowsHtml
            ? `<div class="pinch-sub-label" style="margin-top:10px;">DC Power Flow vs NESO Metered Cuts (MW)</div>
               <div class="bmu-table-wrap">
                 <table class="bmu-table">
                   <thead>
                     <tr>
                       <th>Cut</th>
                       <th class="num">DC</th>
                       <th class="num">NESO</th>
                       <th class="num">Δ</th>
                     </tr>
                   </thead>
                   <tbody>${bndRowsHtml}</tbody>
                 </table>
               </div>`
            : ""
        }
      </div>
    </details>
  `;
}

function buildEtysCircuitsSectionHtml(site, corridorFlowsMap, siteFlow) {
  if (!site || !Array.isArray(site.circuits) || !site.circuits.length) return "";
  const flows = corridorFlowsMap || {};

  const enriched = site.circuits
    .map((c) => {
      const rawMw = Number(flows[String(c.edge_id)] ?? 0);
      const outMw = rawMw * Number(c.sign || 1); // positive = leaving this substation
      const absMw = Math.abs(outMw);
      const capMw = Math.max(1, Number(c.cap_mw || 1800));
      const loadPct = Math.round((absMw / capMw) * 100);
      return { ...c, outMw, absMw, loadPct };
    })
    .sort((a, b) => b.absMw - a.absMw);

  const incoming = enriched.filter((c) => c.outMw < -0.5);
  const outgoing = enriched.filter((c) => c.outMw > 0.5);
  const idle = enriched.filter((c) => Math.abs(c.outMw) <= 0.5);

  const inflowMw = incoming.reduce((s, c) => s + c.absMw, 0);
  const outflowMw = outgoing.reduce((s, c) => s + c.absMw, 0);
  const rawLocalGenMw = Number(siteFlow?.[0] || 0);
  const localGenPosMw = Math.max(0, rawLocalGenMw);
  const localExportMw = Math.max(0, -rawLocalGenMw);
  const localLoadMw = Math.max(0, Number(siteFlow?.[1] || 0));
  const totalIn = inflowMw + localGenPosMw;
  const totalOut = outflowMw + localLoadMw + localExportMw;
  const throughputMw = Math.max(totalIn, totalOut);
  const srcGridPct = totalIn > 0.5 ? (inflowMw / totalIn) * 100 : 0;
  const srcGenPct = totalIn > 0.5 ? (localGenPosMw / totalIn) * 100 : 0;
  const useGridPct = totalOut > 0.5 ? (outflowMw / totalOut) * 100 : 0;
  const useLoadPct = totalOut > 0.5 ? ((localLoadMw + localExportMw) / totalOut) * 100 : 0;

  const renderRow = (c, dir) => {
    const isIn = dir === "in";
    const isOut = dir === "out";
    const arrow = isIn ? "←" : isOut ? "→" : "·";
    const color = isIn ? "#34d399" : isOut ? "#fb923c" : "#94a3b8";
    const mwClass = isIn ? "import-txt" : isOut ? "export-txt" : "";
    const kvBadge = c.hvdc ? `HVDC` : `${c.kv}kV · ${c.circuits}×`;
    const barW = Math.min(100, Math.max(2, c.loadPct));
    const mwPrefix = isIn ? "+" : isOut ? "−" : "";
    return `
      <div
        class="fuel-row clickable"
        data-jump-etys="${escapeHtml(c.peer_site_id)}"
        role="button"
        tabindex="0"
        title="Fly ${isIn ? "upstream" : isOut ? "downstream" : ""} to ${escapeHtml(c.peer_name)} (${escapeHtml(c.peer_site_id)})"
      >
        <div class="fuel-row-top">
          <div class="fuel-name" style="min-width:0;">
            <span class="fuel-swatch" style="background:${color}"></span>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${arrow} ${escapeHtml(c.peer_name)}</span>
            <span class="etys-ckt-tag">${escapeHtml(kvBadge)}</span>
          </div>
          <div class="fuel-metrics">
            <span class="fuel-mw ${mwClass}">${mwPrefix}${Math.round(c.absMw).toLocaleString("en-GB")} MW</span>
            <span class="fuel-pct">${c.loadPct}%</span>
          </div>
        </div>
        <div class="fuel-track">
          <div class="fuel-fill" style="width:${barW}%;background:${color};"></div>
        </div>
      </div>
    `;
  };

  const angleNote =
    Array.isArray(siteFlow) && siteFlow.length >= 4
      ? `θ ${siteFlow[3] >= 0 ? "+" : "−"}${Math.abs(Number(siteFlow[3])).toFixed(1)}°`
      : "";

  const nodeRole =
    localGenPosMw >= 5 && localLoadMw >= 5
      ? "Gen & supply hub"
      : localGenPosMw >= 5
        ? "Generation hub"
        : localLoadMw >= 5
          ? "Supply point"
          : localExportMw >= 5
            ? "Export / charge hub"
            : "Transit node";

  const localUseMw = localLoadMw + localExportMw;
  const gspCountAtSite = Array.isArray(site?.gsp_ids) ? site.gsp_ids.length : 0;
  const gspLoadTag =
    gspCountAtSite > 1 ? `Site GSPs (${gspCountAtSite}) → DSO` : "GSP → DSO";
  const localUseLabel =
    localLoadMw >= 1 && localExportMw >= 1
      ? `DSO/chg −${Math.round(localUseMw).toLocaleString("en-GB")} MW`
      : localLoadMw >= 1
        ? `${gspLoadTag} −${Math.round(localLoadMw).toLocaleString("en-GB")} MW`
        : localExportMw >= 1
          ? `Charge/exp −${Math.round(localExportMw).toLocaleString("en-GB")} MW`
          : "";

  const balanceHtml = `
    <div class="flow-balance-card" aria-label="Node power balance (Kirchhoff conservation)">
      <div class="flow-balance-sub">
        <span>Bus Throughput: <strong>${Math.round(throughputMw).toLocaleString("en-GB")} MW</strong>${angleNote ? ` · ${escapeHtml(angleNote)}` : ""}</span>
        <span>${escapeHtml(nodeRole)}</span>
      </div>
      <div class="flow-balance-row">
        <span class="flow-balance-in">Sources: Grid +${Math.round(inflowMw).toLocaleString("en-GB")} MW${localGenPosMw >= 1 ? ` · Gen +${Math.round(localGenPosMw).toLocaleString("en-GB")} MW` : ""}</span>
      </div>
      <div class="flow-balance-bar" title="Sources: ${Math.round(srcGridPct)}% grid inflow + ${Math.round(srcGenPct)}% local generation">
        ${srcGridPct > 0.5 ? `<div class="flow-balance-bar-in" style="width:${srcGridPct.toFixed(1)}%;background:#2dd4bf;"></div>` : ""}
        ${srcGenPct > 0.5 ? `<div class="flow-balance-bar-in" style="width:${srcGenPct.toFixed(1)}%;background:#22c55e;"></div>` : ""}
      </div>
      <div class="flow-balance-row">
        <span class="flow-balance-out">Offtake: Grid −${Math.round(outflowMw).toLocaleString("en-GB")} MW${localUseLabel ? ` · ${localUseLabel}` : ""}</span>
      </div>
      <div class="flow-balance-bar" title="Offtake: ${Math.round(useGridPct)}% grid outflow + ${Math.round(useLoadPct)}% local load/charge">
        ${useGridPct > 0.5 ? `<div class="flow-balance-bar-out" style="width:${useGridPct.toFixed(1)}%;background:#fb923c;"></div>` : ""}
        ${useLoadPct > 0.5 ? `<div class="flow-balance-bar-out" style="width:${useLoadPct.toFixed(1)}%;background:#e879f9;"></div>` : ""}
      </div>
    </div>
  `;

  const inSection = incoming.length
    ? `
      <section aria-label="Upstream incoming circuits">
        <div class="section-header">
          <span>⬅ Upstream · Flowing In</span>
          <span class="badge upstream">${incoming.length} · +${Math.round(inflowMw).toLocaleString("en-GB")} MW</span>
        </div>
        <div class="fuel-list">${incoming.map((c) => renderRow(c, "in")).join("")}</div>
      </section>
    `
    : "";

  const outSection = outgoing.length
    ? `
      <section aria-label="Downstream outgoing circuits">
        <div class="section-header">
          <span>➡ Downstream · Flowing Out</span>
          <span class="badge downstream">${outgoing.length} · −${Math.round(outflowMw).toLocaleString("en-GB")} MW</span>
        </div>
        <div class="fuel-list">${outgoing.map((c) => renderRow(c, "out")).join("")}</div>
      </section>
    `
    : "";

  const idleSection = idle.length
    ? `
      <section aria-label="Balanced or idle circuits">
        <div class="section-header">
          <span>Balanced / Idle Links</span>
          <span class="badge neutral">${idle.length}</span>
        </div>
        <div class="fuel-list">${idle.map((c) => renderRow(c, "idle")).join("")}</div>
      </section>
    `
    : "";

  return `${balanceHtml}${inSection}${outSection}${idleSection}`;
}

export function renderEtysSubDrawer(
  drawerEl,
  drawerContentEl,
  site,
  siteFlow,
  corridorFlowsMap,
  dsoMeta,
  {
    onClose,
    onSelectEtysSub,
    onSelectDsoRegion,
    connectedStations = [],
    onSelectStation = null,
    onOpenInSchematic = null,
    spotlightDim = true,
    onToggleSpotlight = null,
  }
) {
  if (!site) {
    closeStationDrawer(drawerEl);
    return;
  }

  const f = Array.isArray(siteFlow) ? siteFlow : [0, 0, 0, 0];
  const genMw = Number(f[0] || 0);
  const loadMw = Number(f[1] || 0);
  const netMw = Number(f[2] || 0);
  const angleDeg = Number(f[3] || 0);
  const maxKv = Number(site.max_kv || 132);
  const swatch = maxKv >= 400 ? "#38bdf8" : maxKv >= 275 ? "#a78bfa" : "#2dd4bf";
  const voltagesStr = Array.isArray(site.voltages)
    ? site.voltages.map((v) => `${v} kV`).join(" / ")
    : `${maxKv} kV`;
  const busCodesStr = Array.isArray(site.bus_ids) ? site.bus_ids.join(", ") : site.id;
  const netLabel =
    Math.abs(netMw) < 1
      ? "0 MW"
      : `${netMw > 0 ? "+" : "−"}${Math.round(Math.abs(netMw)).toLocaleString("en-GB")} MW`;
  const netSub = netMw > 5 ? "Net generation export" : netMw < -5 ? "Net demand sink" : "Supergrid transit hub";

  drawerContentEl.innerHTML = `
    <header class="drawer-header">
      <div class="drawer-title-group">
        <h2 class="drawer-title">${escapeHtml(site.name)}</h2>
        <div class="drawer-tags">
          <span class="pill etys-pill">
            <span class="etys-hex-swatch" style="background:${swatch}"></span>
            ${escapeHtml(voltagesStr)} ETYS
          </span>
          <span class="pill">${escapeHtml(site.id)}</span>
          ${site.minor_flop ? `<span class="pill">FLOP ${escapeHtml(site.minor_flop)}</span>` : ""}
          ${
            site.dno_region_id != null
              ? `<button type="button" class="pill clickable-pill" id="etys-open-dso-btn" title="Open DSO licence area inspector">${escapeHtml(dsoMeta?.shortname || dsoMeta?.dno_name || `DSO ${site.dno_region_id}`)}</button>`
              : ""
          }
        </div>
      </div>
      <div class="drawer-header-actions">
        ${
          onOpenInSchematic
            ? `<button type="button" class="spotlight-toggle-btn" id="drawer-schematic-btn" title="Locate in full GB network schematic (S)">⊞ Schematic</button>`
            : ""
        }
        <button type="button" class="spotlight-toggle-btn ${spotlightDim ? "active" : ""}" id="drawer-spotlight-btn" title="Dim unrelated background grid corridors">
          ${spotlightDim ? "● Spotlight" : "○ Spotlight"}
        </button>
        <button type="button" class="icon-btn" id="drawer-close-btn" title="Close substation inspector" aria-label="Close substation inspector">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>
    </header>

    <div class="drawer-body">
      <div class="drawer-metrics">
        <div class="kpi-card">
          <span class="kpi-label">Net Nodal Balance</span>
          <span class="kpi-value">${escapeHtml(netLabel)}</span>
          <span class="kpi-sub">${escapeHtml(netSub)}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Bus Phase Angle</span>
          <span class="kpi-value">${angleDeg >= 0 ? "+" : "−"}${Math.abs(angleDeg).toFixed(1)}°</span>
          <span class="kpi-sub">Rel. Ratcliffe 400 kV</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Local Generation</span>
          <span class="kpi-value">${formatMW(genMw)}</span>
          <span class="kpi-sub">Attached BMUs &amp; ICs</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Local GSP Demand</span>
          <span class="kpi-value">${formatMW(loadMw)}</span>
          <span class="kpi-sub">${site.is_gsp ? "Active GSP sink" : "Transmission node"}</span>
        </div>
      </div>

      ${buildConnectedStationsSectionHtml(connectedStations)}

      ${buildEtysCircuitsSectionHtml(site, corridorFlowsMap, siteFlow)}

      <div class="status-box">
        ETYS busbars: <strong>${escapeHtml(busCodesStr)}</strong>. Click any connected substation above to trace flows step-by-step across the 688-bus GB Supergrid.
      </div>

      <div class="drawer-coords">
        Location: ${formatCoords(site.lat, site.lon)}
      </div>
    </div>
  `;

  drawerContentEl
    .querySelector("#drawer-close-btn")
    ?.addEventListener("click", () => onClose?.());

  drawerContentEl
    .querySelector("#drawer-spotlight-btn")
    ?.addEventListener("click", () => onToggleSpotlight?.());

  drawerContentEl
    .querySelector("#drawer-schematic-btn")
    ?.addEventListener("click", () => onOpenInSchematic?.());

  drawerContentEl
    .querySelector("#etys-open-dso-btn")
    ?.addEventListener("click", () => {
      if (site.dno_region_id != null) {
        onSelectDsoRegion?.(Number(site.dno_region_id));
      }
    });

  drawerContentEl.querySelectorAll("[data-jump-etys]").forEach((row) => {
    bindActivate(row, () => {
      const peerId = row.getAttribute("data-jump-etys");
      if (peerId) onSelectEtysSub?.(peerId);
    });
  });

  drawerContentEl.querySelectorAll("[data-jump-station]").forEach((row) => {
    bindActivate(row, () => {
      const sid = row.getAttribute("data-jump-station");
      if (sid) onSelectStation?.(sid);
    });
  });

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
  {
    onClose,
    parentBsp = null,
    directEtysHub = null,
    parentGspTopFeeders = [],
    childPrimaries = [],
    connectedStations = [],
    onSelectStation = null,
    onOpenInSchematic = null,
    spotlightDim = true,
    onToggleSpotlight = null,
    onSelectBsp = null,
    onSelectPrimarySub = null,
    onSelectGsp,
    onSelectEtysSub = null,
    onSelectDsoRegion,
  }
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

  const feedersList = Array.isArray(parentGspTopFeeders) ? parentGspTopFeeders.slice(0, 3) : [];
  const childrenList = Array.isArray(childPrimaries) ? childPrimaries.slice(0, 10) : [];

  const childPrimariesHtml = childrenList.length
    ? `
      <section aria-label="Downstream primary substations">
        <div class="section-header">
          <span>➡ Downstream Primaries</span>
          <span class="badge downstream">${childPrimaries.length} fed by this BSP</span>
        </div>
        <div class="fuel-list">
          ${childrenList
            .map(
              (c) => `
                <div class="fuel-row clickable" data-jump-child-sub="${c.id}" role="button" tabindex="0">
                  <div class="fuel-row-top">
                    <div class="fuel-name">
                      <span class="sub-primary-swatch"></span>
                      <span>→ ${escapeHtml(c.name)}</span>
                    </div>
                    <div class="fuel-metrics">
                      <span class="fuel-pct">${escapeHtml(c.v_label || `${c.kv} kV`)}</span>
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
        <h2 class="drawer-title">${escapeHtml(sub.name)}</h2>
        <div class="drawer-tags">
          <span class="pill sub-pill">
            <span class="${swatchClass}"></span>
            ${escapeHtml(tierTitle)}
          </span>
          <span class="pill">${escapeHtml(sub.v_label)}</span>
        </div>
      </div>
      <div class="drawer-header-actions">
        ${
          onOpenInSchematic && (parentGsp || directEtysHub)
            ? `<button type="button" class="spotlight-toggle-btn" id="drawer-schematic-btn" title="Locate upstream busbar in GB network schematic (S)">⊞ Schematic</button>`
            : ""
        }
        <button type="button" class="spotlight-toggle-btn ${spotlightDim ? "active" : ""}" id="drawer-spotlight-btn" title="Dim unrelated background grid corridors">
          ${spotlightDim ? "● Spotlight" : "○ Spotlight"}
        </button>
        <button type="button" class="icon-btn" id="drawer-close-btn" title="Close substation inspector" aria-label="Close substation inspector">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>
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
          <span class="kpi-label">${sub.traced ? "Parent GSP (Traced)" : "Nearest GSP"}</span>
          <span class="kpi-value" style="font-size:0.9rem;">${escapeHtml(parentGsp?.name || sub.gsp_id || "—")}</span>
          <span class="kpi-sub">${sub.traced ? "Traced along 132 kV line" : (parentGsp ? `~${formatMW(parentGspDemandMw || 0)} · underground/est.` : "Parent Supergrid link")}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">DSO Area Load</span>
          <span class="kpi-value">${dsoDemand > 0 ? formatGW(dsoDemand) : "—"}</span>
          <span class="kpi-sub">Carbon: ${escapeHtml(dsoCarbon)}</span>
        </div>
      </div>

      <section aria-label="Upstream supply chain">
        <div class="section-header">
          <span>⬅ Upstream Supply Chain</span>
          <span class="badge upstream">Click to trace up</span>
        </div>
        <div class="fuel-list">
          ${
            parentBsp
              ? `
            <div class="fuel-row clickable" id="sub-open-bsp-btn" role="button" tabindex="0">
              <div class="fuel-row-top">
                <div class="fuel-name">
                  <span class="sub-bsp-swatch"></span>
                  <span>← Upstream BSP: ${escapeHtml(parentBsp.name)}</span>
                </div>
                <div class="fuel-metrics">
                  <span class="fuel-pct">${escapeHtml(parentBsp.v_label || "132 kV")}</span>
                </div>
              </div>
            </div>
          `
              : ""
          }
          ${
            !parentBsp && !parentGsp && directEtysHub
              ? `
            <div class="fuel-row clickable" data-jump-etys="${escapeHtml(directEtysHub.id)}" role="button" tabindex="0">
              <div class="fuel-row-top">
                <div class="fuel-name">
                  <span class="etys-hex-swatch" style="background:#2dd4bf"></span>
                  <span>← Upstream Hub: ${escapeHtml(directEtysHub.name)} (${escapeHtml(directEtysHub.id)})</span>
                </div>
                <div class="fuel-metrics">
                  <span class="fuel-pct">${directEtysHub.max_kv || 132} kV</span>
                </div>
              </div>
            </div>
          `
              : ""
          }
          ${
            parentGsp
              ? `
            <div class="fuel-row clickable" id="sub-open-gsp-btn" role="button" tabindex="0">
              <div class="fuel-row-top">
                <div class="fuel-name">
                  <span class="gsp-diamond-swatch"></span>
                  <span>← Parent GSP: ${escapeHtml(parentGsp.name)} (${escapeHtml(parentGsp.id)})</span>
                </div>
                <div class="fuel-metrics">
                  <span class="fuel-mw">~${Math.round(Number(parentGspDemandMw || 0)).toLocaleString("en-GB")} MW</span>
                </div>
              </div>
            </div>
          `
              : ""
          }
          ${feedersList
            .map(
              (f) => `
            <div class="fuel-row clickable" data-jump-etys="${escapeHtml(f.peer_site_id)}" role="button" tabindex="0">
              <div class="fuel-row-top">
                <div class="fuel-name">
                  <span class="fuel-swatch" style="background:#34d399"></span>
                  <span>← Supergrid Feeder: ${escapeHtml(f.peer_name)}</span>
                  <span class="etys-ckt-tag">${f.kv}kV</span>
                </div>
                <div class="fuel-metrics">
                  <span class="fuel-mw import-txt">+${Math.round(f.absMw).toLocaleString("en-GB")} MW</span>
                </div>
              </div>
            </div>
          `
            )
            .join("")}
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

      ${buildConnectedStationsSectionHtml(connectedStations)}

      ${childPrimariesHtml}

      <div class="status-box">
        ${
          isBsp
            ? "Bulk Supply Points step 132 kV sub-transmission down to 33 kV / 11 kV distribution circuits. Glowing green lines show power arriving from upstream; amber lines show downstream primary feeders."
            : "Primary substations step 66 kV / 33 kV EHV feeders down to local 11 kV / 6.6 kV neighbourhood networks. Glowing green lines trace the upstream chain back to the Supergrid."
        }
      </div>

      <div class="drawer-coords">
        Location: ${formatCoords(sub.lat, sub.lon)} · Source: OpenStreetMap (ODbL)
      </div>
    </div>
  `;

  drawerContentEl
    .querySelector("#drawer-close-btn")
    ?.addEventListener("click", () => onClose?.());

  drawerContentEl
    .querySelector("#drawer-spotlight-btn")
    ?.addEventListener("click", () => onToggleSpotlight?.());

  drawerContentEl
    .querySelector("#drawer-schematic-btn")
    ?.addEventListener("click", () => onOpenInSchematic?.());

  bindActivate(drawerContentEl.querySelector("#sub-open-bsp-btn"), () => {
    if (parentBsp) onSelectBsp?.(parentBsp.id);
  });

  bindActivate(drawerContentEl.querySelector("#sub-open-gsp-btn"), () => {
    if (parentGsp?.id) onSelectGsp?.(parentGsp.id);
  });

  bindActivate(drawerContentEl.querySelector("#sub-open-dso-btn"), () => {
    if (sub.dno_id) onSelectDsoRegion?.(Number(sub.dno_id));
  });

  drawerContentEl.querySelectorAll("[data-jump-etys]").forEach((row) => {
    bindActivate(row, () => {
      const peerId = row.getAttribute("data-jump-etys");
      if (peerId) onSelectEtysSub?.(peerId);
    });
  });

  drawerContentEl.querySelectorAll("[data-jump-child-sub]").forEach((row) => {
    bindActivate(row, () => {
      const childId = Number(row.getAttribute("data-jump-child-sub"));
      if (childId) onSelectPrimarySub?.(childId);
    });
  });

  drawerContentEl.querySelectorAll("[data-jump-station]").forEach((row) => {
    bindActivate(row, () => {
      const sid = row.getAttribute("data-jump-station");
      if (sid) onSelectStation?.(sid);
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
  STORAGE: "#3b82f6",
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
  STORAGE: "Pumped Storage",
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
      ? `${minP.zone} ${formatSignedCurrency(Math.round(minP.eur_mwh), "€", 0)} → ${maxP.zone} ${formatSignedCurrency(Math.round(maxP.eur_mwh), "€", 0)}`
      : "Day-Ahead EUR/MWh";
  const carbon = summary.carbon_gco2_kwh;
  const carbonCls = carbon == null ? "neutral" : carbon <= 140 ? "ok" : carbon <= 260 ? "warn" : "crit";

  const ieChip = freqs.IE
    ? `<div class="strip-divider" aria-hidden="true"></div>${freqChip("IE", "Ireland")}`
    : "";

  containerEl.classList.add("europe-strip");
  containerEl.innerHTML = `
    ${freqChip("CE", "Cont. EU")}
    <div class="strip-divider" aria-hidden="true"></div>
    ${freqChip("Nordic", "Nordic")}
    <div class="strip-divider" aria-hidden="true"></div>
    ${freqChip("GB", "GB")}
    ${ieChip}
    <div class="strip-divider" aria-hidden="true"></div>
    <div class="strip-item" title="Average current-hour Day-Ahead spot price across European bidding zones">
      <div class="strip-text">
        <span class="strip-label">EU Avg Price</span>
        <span class="strip-value neutral">${avgP != null ? formatSignedCurrency(avgP, "€", 0) : "—"}</span>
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
    euStationCount = 0,
    onChangeEuMode,
    onToggleEuBorders,
    onToggleEuGrid,
    onToggleEuStations,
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
  const topHighIds = new Set(topHigh.map((z) => z.zone_id));
  const topLow = pricedZones
    .filter((z) => !topHighIds.has(z.zone_id))
    .slice(-4)
    .reverse();

  const zonePillRow = (z) => `
    <div class="fuel-row clickable" data-eu-zone="${escapeHtml(z.zone_id)}" role="button" tabindex="0">
      <div class="fuel-row-top">
        <div class="fuel-name">
          <span class="fuel-swatch" style="background:${z.price_eur_mwh < 35 ? "#10b981" : z.price_eur_mwh > 120 ? "#f97316" : "#eab308"}"></span>
          <span>${escapeHtml(z.name)} (${escapeHtml(z.zone_id)})</span>
        </div>
        <div class="fuel-metrics">
          <span class="fuel-mw">${formatSignedCurrency(z.price_eur_mwh, "€", 0)}</span>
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
          <span>180</span>
          <span>320</span>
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

  const prevScrollTop = panelBodyEl.scrollTop;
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
          <input type="checkbox" id="eu-grid-toggle" ${euState.showGrid !== false ? "checked" : ""} />
          <span class="line-swatch solid" style="background:#38bdf8"></span>
          <span>400 kV &amp; HVDC</span>
        </label>
        <label class="layer-toggle">
          <input type="checkbox" id="eu-stations-toggle" ${euState.showStations !== false ? "checked" : ""} />
          <span class="dot-swatch" style="background:#a855f7"></span>
          <span>Plants (${euStationCount ? euStationCount.toLocaleString("en-GB") : "1.1k"})</span>
        </label>
        <label class="layer-toggle">
          <input type="checkbox" id="eu-borders-toggle" ${euState.showBorders ? "checked" : ""} />
          <span class="line-swatch solid" style="background:#0284c7"></span>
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
          <span class="badge neutral">${pricedZones.length} zones</span>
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
        <span class="b6-val normal">688 ETYS buses · 338 GSPs</span>
      </div>
    </button>
  `;

  panelBodyEl.scrollTop = prevScrollTop;

  panelBodyEl.querySelectorAll("[data-eu-mode]").forEach((btn) => {
    btn.addEventListener("click", () => onChangeEuMode?.(btn.getAttribute("data-eu-mode")));
  });
  panelBodyEl.querySelector("#eu-grid-toggle")?.addEventListener("change", (e) => {
    onToggleEuGrid?.(Boolean(e.target.checked));
  });
  panelBodyEl.querySelector("#eu-stations-toggle")?.addEventListener("change", (e) => {
    onToggleEuStations?.(Boolean(e.target.checked));
  });
  panelBodyEl.querySelector("#eu-borders-toggle")?.addEventListener("change", (e) => {
    onToggleEuBorders?.(Boolean(e.target.checked));
  });
  panelBodyEl.querySelector("#eu-animate-toggle")?.addEventListener("change", (e) => {
    onToggleAnimateFlows?.(Boolean(e.target.checked));
  });
  panelBodyEl.querySelectorAll("[data-eu-zone]").forEach((row) => {
    bindActivate(row, () => onSelectZone?.(row.getAttribute("data-eu-zone")));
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
      ? formatSignedCurrency(zone.price_eur_mwh, "€", 2)
      : "—";
  const priceSub = zone.price_gbp_mwh != null
    ? `${formatSignedCurrency(zone.price_gbp_mwh, "£", 2)}/MWh imbalance`
    : "Day-Ahead EUR/MWh";
  const genMw = Number(zone.generation_mw || 0);
  const loadMw = Number(zone.load_mw || 0);
  const hasBal = zone.net_balance_mw != null;
  const balMw = hasBal ? Number(zone.net_balance_mw) : 0;
  const balLabel = !hasBal
    ? "No Exchange Data"
    : Math.abs(balMw) < 0.5
      ? "Balanced"
      : balMw > 0
        ? "Net Exporter"
        : "Net Importer";
  const balCls = !hasBal || Math.abs(balMw) < 0.5
    ? "neutral"
    : balMw > 0
      ? "generating"
      : "outage-pill";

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
          <span class="kpi-value">${!hasBal ? "—" : Math.abs(balMw) < 0.5 ? "0.00 GW" : `${balMw > 0 ? "+" : "−"}${formatGW(Math.abs(balMw))}`}</span>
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
        Source: Fraunhofer ISE Energy-Charts (CC BY 4.0)${zone.timestamp_utc ? ` · Data: ${escapeHtml(formatUtcStamp(zone.timestamp_utc))}` : ""}
      </div>
    </div>
  `;

  drawerContentEl.querySelector("#drawer-close-btn")?.addEventListener("click", () => onClose?.());
  drawerContentEl.querySelector("#drawer-jump-gb-btn")?.addEventListener("click", () => onSwitchToGb?.());

  drawerEl.classList.add("open");
  drawerEl.setAttribute("aria-hidden", "false");
}

export function renderEuropeStationDrawer(
  drawerEl,
  drawerContentEl,
  station,
  parentZone,
  { onClose, onSelectZone }
) {
  if (!station) {
    closeStationDrawer(drawerEl);
    return;
  }

  const fuelKey = String(station.fuel || "other").toUpperCase();
  const color = EU_FUEL_COLORS[fuelKey] || "#94a3b8";
  const fuelLabel = EU_FUEL_LABELS[fuelKey] || station.fuel || "Other";
  const capMw = Number(station.cap_mw || 0);
  const estMw = station.est_mw != null ? Number(station.est_mw) : null;
  const cfPct = station.cf_pct != null ? Number(station.cf_pct) : null;

  drawerContentEl.innerHTML = `
    <header class="drawer-header">
      <div class="drawer-title-group">
        <h2 class="drawer-title">${escapeHtml(station.name)}</h2>
        <div class="drawer-tags">
          <span class="pill">
            <span class="fuel-swatch" style="background:${color}"></span>
            ${escapeHtml(fuelLabel)}
          </span>
          <span class="pill">${escapeHtml(station.cc)}</span>
          ${station.year ? `<span class="pill">Built ${escapeHtml(station.year)}</span>` : ""}
        </div>
      </div>
      <button type="button" class="icon-btn" id="drawer-close-btn" title="Close station inspector" aria-label="Close station inspector">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </header>

    <div class="drawer-body">
      <div class="drawer-metrics">
        <div class="kpi-card">
          <span class="kpi-label">Nameplate Capacity</span>
          <span class="kpi-value">${formatMW(capMw)}</span>
          <span class="kpi-sub">WRI Global Power Plant DB</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Est. Live Output</span>
          <span class="kpi-value">${estMw != null ? `~${formatMW(estMw)}` : "—"}</span>
          <span class="kpi-sub">${cfPct != null ? `${cfPct}% live ${escapeHtml(station.cc)} ${escapeHtml(fuelLabel)} CF` : "Country mix unavailable"}</span>
        </div>
      </div>

      ${
        station.owner
          ? `<div class="status-box">Operator / Owner: <strong>${escapeHtml(station.owner)}</strong></div>`
          : ""
      }

      ${
        parentZone
          ? `
        <button type="button" class="b6-strip clickable" id="eu-station-open-zone-btn" style="width:100%;text-align:left;cursor:pointer;">
          <div class="b6-top">
            <span class="b6-title">Inspect ${escapeHtml(parentZone.name)} (${escapeHtml(parentZone.zone_id)}) →</span>
            <span class="b6-val normal">${parentZone.carbon_gco2_kwh != null ? `${parentZone.carbon_gco2_kwh} gCO₂` : "Zone mix"}</span>
          </div>
        </button>
      `
          : ""
      }

      <div class="status-box">
        Output is estimated from the live national ${escapeHtml(fuelLabel.toLowerCase())} fleet capacity factor (Energy-Charts CC BY 4.0) scaled to this station's nameplate capacity. Adding an ENTSO-E API token later enables exact per-unit metered MW.
      </div>

      <div class="drawer-coords">
        Location: ${formatCoords(station.lat, station.lon)} · ID ${escapeHtml(station.id)}
      </div>
    </div>
  `;

  drawerContentEl.querySelector("#drawer-close-btn")?.addEventListener("click", () => onClose?.());
  drawerContentEl.querySelector("#eu-station-open-zone-btn")?.addEventListener("click", () => {
    if (parentZone?.zone_id) onSelectZone?.(parentZone.zone_id);
  });

  drawerEl.classList.add("open");
  drawerEl.setAttribute("aria-hidden", "false");
}

export function renderBoundaryDrawer(
  drawerEl,
  drawerContentEl,
  boundary,
  { onClose }
) {
  if (!boundary) {
    closeStationDrawer(drawerEl);
    return;
  }

  const flowMw = boundary.flow_mw != null ? Number(boundary.flow_mw) : null;
  const limitMw = boundary.limit_mw != null ? Number(boundary.limit_mw) : null;
  const utilPct = boundary.utilization_pct != null ? Number(boundary.utilization_pct) : null;
  const displayPct =
    boundary.forecast_pct != null ? Number(boundary.forecast_pct) : utilPct;
  const isOver = Boolean(boundary.is_over_limit);
  const overMw = Number(boundary.over_limit_mw || 0);
  const headroomMw = flowMw != null && limitMw != null ? Math.round(limitMw - Math.abs(flowMw)) : null;

  let statusLabel = "Normal";
  let statusCls = "generating";
  let barColor = "#22c55e";
  if (isOver || (displayPct != null && displayPct >= 90)) {
    statusLabel = isOver ? "Over Limit (BM Active)" : "Constrained";
    statusCls = "outage-pill";
    barColor = "#f43f5e";
  } else if (displayPct != null && displayPct >= 75) {
    statusLabel = "Elevated";
    statusCls = "charging";
    barColor = "#f59e0b";
  }

  const barW = displayPct != null ? Math.min(100, Math.max(2, displayPct)) : 0;
  const stampText = boundary.timestamp_local
    ? String(boundary.timestamp_local)
    : boundary.timestamp_utc
      ? formatUtcStamp(boundary.timestamp_utc)
      : "";

  drawerContentEl.innerHTML = `
    <header class="drawer-header">
      <div class="drawer-title-group">
        <h2 class="drawer-title">${escapeHtml(boundary.name || boundary.id)}</h2>
        <div class="drawer-tags">
          <span class="pill">${escapeHtml(boundary.id)}</span>
          ${boundary.constraint_group ? `<span class="pill">${escapeHtml(boundary.constraint_group)}</span>` : ""}
          <span class="pill ${statusCls}">${statusLabel}</span>
        </div>
      </div>
      <button type="button" class="icon-btn" id="drawer-close-btn" title="Close boundary inspector" aria-label="Close boundary inspector">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </header>

    <div class="drawer-body">
      <div class="drawer-metrics">
        <div class="kpi-card">
          <span class="kpi-label">Boundary Flow</span>
          <span class="kpi-value">${flowMw != null ? formatMW(flowMw) : "—"}</span>
          <span class="kpi-sub">${escapeHtml(boundary.flow_direction || "NESO forecast")}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Thermal Limit</span>
          <span class="kpi-value">${limitMw != null ? formatMW(limitMw) : "—"}</span>
          <span class="kpi-sub">NESO boundary capability</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Utilization</span>
          <span class="kpi-value">${displayPct != null ? `${Math.round(displayPct)}%` : "—"}</span>
          <span class="kpi-sub">${isOver ? "Exceeds pre-BM limit" : "Of thermal limit"}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">${isOver ? "Over Limit" : "Headroom"}</span>
          <span class="kpi-value">${
            isOver
              ? `+${formatMW(overMw)}`
              : headroomMw != null
                ? formatMW(Math.max(0, headroomMw))
                : "—"
          }</span>
          <span class="kpi-sub">${isOver ? "Requires BM curtailment" : "Available margin"}</span>
        </div>
      </div>

      ${
        displayPct != null
          ? `
        <div style="margin-top:2px;">
          <div class="fuel-track" style="height:8px;">
            <div class="fuel-fill" style="width:${barW.toFixed(1)}%;background:${barColor};"></div>
          </div>
        </div>
      `
          : ""
      }

      <div class="status-box">
        NESO transmission constraint boundaries define the maximum safe power transfer across key GB pinch points (such as Scotland–England B6). When pre-BM forecast flows exceed the thermal limit, NESO instructs wind curtailment upstream and replacement generation downstream via the Balancing Mechanism.
      </div>

      <div class="drawer-coords">
        Source: NESO Day-Ahead Constraint Flows &amp; Limits${stampText ? ` · ${escapeHtml(stampText)}` : ""}
      </div>
    </div>
  `;

  drawerContentEl.querySelector("#drawer-close-btn")?.addEventListener("click", () => onClose?.());
  drawerEl.classList.add("open");
  drawerEl.setAttribute("aria-hidden", "false");
}

export function renderUserLocationDrawer(
  drawerEl,
  drawerContentEl,
  trace,
  {
    onClose,
    onSelectPrimarySub,
    onSelectGsp,
    onSelectEtysSub,
    onSelectDsoRegion,
    onSelectStation,
    onSpotlightLocal,
    onOpenSchematicLocal,
    onRefreshLocation,
    onClearLocation,
  }
) {
  if (!trace) {
    closeStationDrawer(drawerEl);
    return;
  }

  const {
    lat,
    lon,
    accuracy,
    inGb,
    primary,
    primaryDistKm,
    bsp,
    bspDistKm,
    gsp,
    gspDistKm,
    gspDemandMw,
    etysSite,
    upstreamFeeders = [],
    dsoMeta,
    dsoLive,
    nearestPlant,
    nearestPlantDistKm,
  } = trace;

  const carbonNum = dsoLive?.forecast ?? dsoLive?.intensity ?? null;
  const carbonVal = carbonNum != null ? `${Math.round(Number(carbonNum))} g` : "—";
  const carbonIdx = dsoLive?.index ? String(dsoLive.index).toUpperCase() : "gCO₂/kWh";
  const dsoName = dsoLive?.shortname || dsoMeta?.shortname || dsoMeta?.short_name || (inGb ? "GB DSO" : "Outside GB");
  const dsoEstDem = dsoLive?.est_total_demand_mw ?? dsoLive?.demand_mw ?? null;
  const dsoDemandTxt =
    dsoEstDem != null && Number(dsoEstDem) > 0
      ? `${(Number(dsoEstDem) / 1000).toFixed(2)} GW load`
      : dsoMeta?.dnoregion || dsoLive?.dnoregion || "Distribution region";

  const primaryTitle = primary ? primary.name : gsp ? gsp.name : "—";
  const primaryDistTxt =
    primary && primaryDistKm != null
      ? `${primaryDistKm.toFixed(1)} km`
      : gsp && gspDistKm != null
        ? `${gspDistKm.toFixed(1)} km`
        : "—";
  const primarySubTxt = primary
    ? `${primary.kv || 33} kV · ${primary.name}`
    : gsp
      ? `GSP · ${gsp.name}`
      : "No nearby GB node";

  const plantTitle = nearestPlant ? `${Math.round(nearestPlant.mw)} MW` : "—";
  const plantSub = nearestPlant
    ? `${nearestPlant.name} (${nearestPlantDistKm.toFixed(1)} km)`
    : "No active plant";

  const chainRows = [];
  if (primary) {
    chainRows.push(`
      <div class="fuel-row clickable" data-loc-primary="${escapeHtml(primary.id)}">
        <div class="fuel-row-top">
          <div class="fuel-name" style="min-width:0;">
            <span class="fuel-swatch" style="background:#38bdf8;"></span>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(primary.name)}</span>
            <span class="etys-ckt-tag">${escapeHtml(String(primary.kv || 33))}kV Primary</span>
          </div>
          <div class="fuel-metrics">
            <span class="fuel-mw">${primaryDistKm.toFixed(1)} km</span>
          </div>
        </div>
      </div>
    `);
  }
  if (bsp) {
    chainRows.push(`
      <div class="fuel-row clickable" data-loc-primary="${escapeHtml(bsp.id)}">
        <div class="fuel-row-top">
          <div class="fuel-name" style="min-width:0;">
            <span class="fuel-swatch" style="background:#2dd4bf;"></span>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">↑ ${escapeHtml(bsp.name)}</span>
            <span class="etys-ckt-tag">${escapeHtml(String(bsp.kv || 132))}kV BSP</span>
          </div>
          <div class="fuel-metrics">
            <span class="fuel-mw">${bspDistKm != null ? `${bspDistKm.toFixed(1)} km` : "Parent"}</span>
          </div>
        </div>
      </div>
    `);
  }
  if (gsp) {
    chainRows.push(`
      <div class="fuel-row clickable" data-loc-gsp="${escapeHtml(gsp.id)}">
        <div class="fuel-row-top">
          <div class="fuel-name" style="min-width:0;">
            <span class="fuel-swatch" style="background:#e879f9;"></span>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">↑ ${escapeHtml(gsp.name)}</span>
            <span class="etys-ckt-tag">GSP</span>
          </div>
          <div class="fuel-metrics">
            <span class="fuel-mw">${gspDemandMw != null ? `~${Math.round(gspDemandMw)} MW` : `${gspDistKm.toFixed(1)} km`}</span>
          </div>
        </div>
      </div>
    `);
  }
  if (etysSite && (!gsp || etysSite.site_id !== gsp.etys_site_id)) {
    chainRows.push(`
      <div class="fuel-row clickable" data-loc-etys="${escapeHtml(etysSite.site_id)}">
        <div class="fuel-row-top">
          <div class="fuel-name" style="min-width:0;">
            <span class="fuel-swatch" style="background:#38bdf8;"></span>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">↑ ${escapeHtml(etysSite.name)}</span>
            <span class="etys-ckt-tag">${escapeHtml(String(etysSite.max_kv || 400))}kV ETYS</span>
          </div>
          <div class="fuel-metrics">
            <span class="fuel-mw">${escapeHtml(etysSite.site_id)}</span>
          </div>
        </div>
      </div>
    `);
  }
  for (const f of upstreamFeeders.slice(0, 3)) {
    chainRows.push(`
      <div class="fuel-row clickable" data-loc-etys="${escapeHtml(f.peer_site_id)}">
        <div class="fuel-row-top">
          <div class="fuel-name" style="min-width:0;">
            <span class="fuel-swatch" style="background:#22c55e;"></span>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">⬅ ${escapeHtml(f.peer_name)}</span>
            <span class="etys-ckt-tag">${escapeHtml(String(f.voltage_kv || 400))}kV Feeder</span>
          </div>
          <div class="fuel-metrics">
            <span class="fuel-mw" style="color:#34d399;">+${Math.round(f.absMw ?? f.mw ?? 0)} MW</span>
          </div>
        </div>
      </div>
    `);
  }

  const accText = accuracy != null ? `±${Math.round(accuracy)}m` : "GPS";
  const spotAvailable = Boolean(primary || bsp || gsp || etysSite);

  drawerContentEl.innerHTML = `
    <header class="drawer-header">
      <div class="drawer-title-group">
        <h2 class="drawer-title">Your Location</h2>
        <div class="drawer-tags">
          <span class="pill ${inGb ? "generating" : "neutral"}">${inGb ? "GB Grid Connected" : "Outside GB Footprint"}</span>
          <span class="pill">${escapeHtml(accText)}</span>
          ${dsoMeta?.region_id ? `<span class="pill clickable" id="loc-dso-pill" title="Inspect DSO region">${escapeHtml(dsoName)}</span>` : ""}
        </div>
      </div>
      <div class="drawer-header-actions">
        ${
          spotAvailable
            ? `<button type="button" class="spotlight-toggle-btn active" id="loc-spotlight-btn" title="Spotlight your local feeder">● Spotlight</button>`
            : ""
        }
        <button type="button" class="icon-btn" id="drawer-close-btn" title="Close location inspector" aria-label="Close location inspector">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>
    </header>

    <div class="drawer-body">
      <div class="drawer-metrics">
        <div class="kpi-card">
          <span class="kpi-label">Local Carbon</span>
          <span class="kpi-value">${escapeHtml(carbonVal)}</span>
          <span class="kpi-sub">${escapeHtml(carbonIdx)}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Your DSO</span>
          <span class="kpi-value" style="font-size:0.95rem;">${escapeHtml(dsoName)}</span>
          <span class="kpi-sub">${escapeHtml(dsoDemandTxt)}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Nearest Primary</span>
          <span class="kpi-value">${escapeHtml(primaryDistTxt)}</span>
          <span class="kpi-sub" title="${escapeHtml(primaryTitle)}">${escapeHtml(primarySubTxt)}</span>
        </div>
        <div class="kpi-card ${nearestPlant ? "clickable" : ""}" ${nearestPlant ? `id="loc-nearest-plant-card"` : ""}>
          <span class="kpi-label">Closest Plant</span>
          <span class="kpi-value">${escapeHtml(plantTitle)}</span>
          <span class="kpi-sub">${escapeHtml(plantSub)}</span>
        </div>
      </div>

      ${
        chainRows.length
          ? `
        <section aria-label="Upstream electrical supply chain">
          <div class="section-header">
            <span>⚡ Your Upstream Supply Chain</span>
            <span class="badge upstream">${chainRows.length} tiers</span>
          </div>
          <div class="fuel-list">${chainRows.join("")}</div>
        </section>
      `
          : `
        <div class="status-box">
          Your GPS coordinates (${lat.toFixed(4)}°, ${lon.toFixed(4)}°) are outside Great Britain's transmission footprint. Tap a GB region or substation on the map to explore live flows.
        </div>
      `
      }

      <div class="loc-action-row">
        ${spotAvailable ? `<button type="button" class="loc-action-btn primary" id="loc-schematic-btn">Trace in Schematic</button>` : ""}
        <button type="button" class="loc-action-btn" id="loc-refresh-btn">Refresh GPS</button>
        <button type="button" class="loc-action-btn" id="loc-clear-btn">Clear Pin</button>
      </div>

      <div class="drawer-coords">
        GPS fix: ${lat.toFixed(5)}°N, ${Math.abs(lon).toFixed(5)}°${lon >= 0 ? "E" : "W"} (${escapeHtml(accText)}) · Location stays strictly on-device.
      </div>
    </div>
  `;

  drawerContentEl.querySelector("#drawer-close-btn")?.addEventListener("click", () => onClose?.());
  drawerContentEl.querySelector("#loc-spotlight-btn")?.addEventListener("click", () => onSpotlightLocal?.());
  drawerContentEl.querySelector("#loc-schematic-btn")?.addEventListener("click", () => onOpenSchematicLocal?.());
  drawerContentEl.querySelector("#loc-refresh-btn")?.addEventListener("click", () => onRefreshLocation?.());
  drawerContentEl.querySelector("#loc-clear-btn")?.addEventListener("click", () => onClearLocation?.());
  drawerContentEl.querySelector("#loc-dso-pill")?.addEventListener("click", () => {
    if (dsoMeta?.region_id) onSelectDsoRegion?.(dsoMeta.region_id);
  });
  drawerContentEl.querySelector("#loc-nearest-plant-card")?.addEventListener("click", () => {
    if (nearestPlant?.id) onSelectStation?.(nearestPlant.id);
  });
  drawerContentEl.querySelectorAll("[data-loc-primary]").forEach((el) => {
    el.addEventListener("click", () => onSelectPrimarySub?.(Number(el.dataset.locPrimary)));
  });
  drawerContentEl.querySelectorAll("[data-loc-gsp]").forEach((el) => {
    el.addEventListener("click", () => onSelectGsp?.(el.dataset.locGsp));
  });
  drawerContentEl.querySelectorAll("[data-loc-etys]").forEach((el) => {
    el.addEventListener("click", () => onSelectEtysSub?.(el.dataset.locEtys));
  });

  drawerEl.classList.add("open");
  drawerEl.setAttribute("aria-hidden", "false");
}

const FTL_IC_SHORT = {
  INTNSL: { code: "NSL", cc: "NO", cap: 1400 },
  INTVKL: { code: "VKL", cc: "DK", cap: 1400 },
  INTFR: { code: "IFA", cc: "FR", cap: 2000 },
  INTIFA2: { code: "IFA2", cc: "FR", cap: 1000 },
  INTELEC: { code: "ELEC", cc: "FR", cap: 1000 },
  INTNED: { code: "NED", cc: "NL", cap: 1000 },
  INTNEM: { code: "NEMO", cc: "BE", cap: 1000 },
  INTIRL: { code: "MOYL", cc: "NI", cap: 500 },
  INTEW: { code: "EW", cc: "IE", cap: 500 },
  INTGRNL: { code: "GRNL", cc: "IE", cap: 500 },
};

const FTL_FUEL_COLS = [
  { id: "WIND", label: "WIND", maxPips: 10, gwPerPip: 2.2, color: "#64ff64" },
  { id: "CCGT", label: "GAS", maxPips: 8, gwPerPip: 2.5, color: "#ffb43b" },
  { id: "NUCLEAR", label: "NUCL", maxPips: 5, gwPerPip: 1.5, color: "#c084fc" },
  { id: "BIOMASS", label: "BIO", maxPips: 4, gwPerPip: 1.2, color: "#a3e635" },
  { id: "NPSHYD", label: "HYD", maxPips: 3, gwPerPip: 0.5, color: "#4cc9ff" },
  { id: "SOLAR", label: "SOL", maxPips: 5, gwPerPip: 2.2, color: "#facc15" },
  { id: "PS", label: "PUMP", maxPips: 3, gwPerPip: 0.6, color: "#3b82f6" },
];

export function renderFtlBottomDock(
  dockEl,
  data,
  { activeFuel = null, onSelectFuel, onFocusInterconnector, onFocusBoundary }
) {
  if (!dockEl || !data) return;

  const mix = data.fuel_mix || {};
  const genArr = Array.isArray(mix.generation) ? mix.generation : [];
  const icArr = Array.isArray(mix.interconnectors) ? mix.interconnectors : [];
  const summary = mix.summary || {};
  const totalGenMw =
    summary.total_generation_mw != null
      ? Number(summary.total_generation_mw)
      : genArr.reduce((acc, g) => acc + Math.max(0, Number(g.mw || 0)), 0);
  const totalGenGw = totalGenMw / 1000;
  const totalCorePips = Math.max(1, Math.min(10, Math.round(totalGenGw / 4.2)));

  const genByType = new Map(genArr.map((g) => [String(g.fuel_type || "").toUpperCase(), Number(g.mw || 0)]));
  const curtWindGw = Number(data.curtailment_summary?.total_curtailed_mw || 0) / 1000;

  const corePipsHtml = Array.from(
    { length: 10 },
    (_, i) =>
      `<span class="ftl-pip ${i < totalCorePips ? "on" : ""}" style="${i < totalCorePips ? "background:#64ff64;" : ""}"></span>`
  ).join("");

  const fuelColsHtml = FTL_FUEL_COLS.map((fc) => {
    const mw = Math.max(0, genByType.get(fc.id) || 0);
    const gw = mw / 1000;
    const onPips = gw > 0.04 ? Math.max(1, Math.min(fc.maxPips, Math.round(gw / fc.gwPerPip))) : 0;
    const curtPips =
      fc.id === "WIND" && curtWindGw > 0.2
        ? Math.min(fc.maxPips - onPips, Math.max(1, Math.round(curtWindGw / 2.0)))
        : 0;
    const pipsHtml = Array.from({ length: fc.maxPips }, (_, k) => {
      if (k < onPips) return `<span class="ftl-pip on" style="background:${fc.color};"></span>`;
      if (k < onPips + curtPips) return `<span class="ftl-pip curt"></span>`;
      return `<span class="ftl-pip"></span>`;
    }).join("");
    const valTxt = gw >= 1 ? `${gw.toFixed(1)}` : mw >= 10 ? `${Math.round(mw)}M` : "0.0";
    const isSel = activeFuel === fc.id;
    return `
      <div class="ftl-fuel-col">
        <span class="ftl-fuel-gw" style="color:${fc.color}">${valTxt}</span>
        <div class="ftl-pip-stack">${pipsHtml}</div>
        <button type="button" class="ftl-fuel-btn ${isSel ? "active" : ""}" data-ftl-fuel="${fc.id}" title="Filter ${fc.label} (${gw.toFixed(2)} GW)">${fc.label}</button>
      </div>
    `;
  }).join("");

  // Interconnectors horizontal slot bar (Top 6 by |MW|)
  const topIcs = [...icArr]
    .filter((ic) => Math.abs(Number(ic.mw || 0)) >= 5)
    .sort((a, b) => Math.abs(Number(b.mw || 0)) - Math.abs(Number(a.mw || 0)))
    .slice(0, 6);
  const grossImp = icArr.filter((i) => Number(i.mw || 0) > 0).reduce((s, i) => s + Number(i.mw || 0), 0) / 1000;
  const grossExp = icArr.filter((i) => Number(i.mw || 0) < 0).reduce((s, i) => s + Math.abs(Number(i.mw || 0)), 0) / 1000;
  const netIc = Number(summary.net_interconnector_mw || 0) / 1000;
  const netCol = netIc >= 0 ? "#4cc9ff" : "#ffb43b";

  const icSlotsHtml = topIcs
    .map((ic) => {
      const code = String(ic.fuel_type || "");
      const meta = FTL_IC_SHORT[code] || { code: code.replace(/^INT/, "").slice(0, 4), cc: "", cap: 1000 };
      const mw = Number(ic.mw || 0);
      const isImp = mw >= 0;
      const col = isImp ? "#4cc9ff" : "#ffb43b";
      const pct = Math.min(100, Math.round((Math.abs(mw) / meta.cap) * 100));
      const valTxt =
        Math.abs(mw) >= 1000
          ? `${isImp ? "+" : "−"}${(Math.abs(mw) / 1000).toFixed(1)}G`
          : `${isImp ? "+" : "−"}${Math.round(Math.abs(mw))}M`;
      return `
        <button type="button" class="ftl-ic-slot" data-ftl-ic="${escapeHtml(code)}" title="${escapeHtml(meta.code)} (${escapeHtml(meta.cc)}): ${valTxt}">
          <div class="ftl-ic-top">
            <span class="ftl-ic-code">${escapeHtml(meta.code)}</span>
            <span class="ftl-ic-dir" style="color:${col}">${isImp ? "◀" : "▶"}</span>
          </div>
          <div class="ftl-ic-bar-track">
            <div class="ftl-ic-bar-fill" style="width:${pct}%;background:${col};"></div>
          </div>
          <span class="ftl-ic-mw" style="color:${col}">${valTxt}</span>
        </button>
      `;
    })
    .join("");

  // Top 3 NESO thermal constraints
  const boundsObj = data.boundaries || {};
  const topBounds = ["B7a", "B6", "B9", "B5", "B4", "B2"]
    .map((id) => (boundsObj[id] ? { id, ...boundsObj[id] } : null))
    .filter(Boolean)
    .sort((a, b) => (b.is_over_limit ? 200 : 0) + Number(b.utilization_pct || 0) - ((a.is_over_limit ? 200 : 0) + Number(a.utilization_pct || 0)))
    .slice(0, 3);
  const lowCPct = summary.low_carbon_pct != null ? `${Math.round(Number(summary.low_carbon_pct))}%` : "—";

  const boundsHtml = topBounds
    .map((b) => {
      const pct = Math.min(100, Math.max(0, Math.round(Number(b.utilization_pct || 0))));
      const isOver = Boolean(b.is_over_limit);
      const col = isOver || pct >= 88 ? "#ff4a4a" : pct >= 65 ? "#ffb43b" : "#64ff64";
      return `
        <button type="button" class="ftl-bound-row ${isOver ? "over" : ""}" data-ftl-bound="${escapeHtml(b.id)}" title="Inspect constraint ${escapeHtml(b.id)}">
          <span class="ftl-bound-id">${escapeHtml(b.id)}</span>
          <span class="ftl-bound-track"><span class="ftl-bound-fill" style="display:block;width:${pct}%;background:${col};"></span></span>
          <span class="ftl-bound-pct" style="color:${col}">${isOver ? "MAX" : `${pct}%`}</span>
        </button>
      `;
    })
    .join("");

  dockEl.innerHTML = `
    <div class="ftl-dock-module ftl-dock-gen">
      <div class="ftl-dock-core">
        <span class="ftl-dock-core-val">${totalGenGw.toFixed(1)}G</span>
        <div class="ftl-pip-stack">${corePipsHtml}</div>
        <span class="ftl-dock-core-lbl">GEN</span>
      </div>
      <div class="ftl-fuels-row">${fuelColsHtml}</div>
    </div>

    ${
      icSlotsHtml
        ? `
      <div class="ftl-dock-module ftl-dock-ics">
        <div class="ftl-dock-head">
          <span class="ftl-dock-title">INTERCONNECTORS</span>
          <span class="ftl-dock-sub" style="color:${netCol}">+${grossImp.toFixed(1)}G / −${grossExp.toFixed(1)}G · NET ${netIc >= 0 ? "+" : "−"}${Math.abs(netIc).toFixed(1)}G</span>
        </div>
        <div class="ftl-ic-grid">${icSlotsHtml}</div>
      </div>
    `
        : ""
    }

    ${
      boundsHtml
        ? `
      <div class="ftl-dock-module ftl-dock-bounds">
        <div class="ftl-dock-head">
          <span class="ftl-dock-title">CONSTRAINTS</span>
          <span class="ftl-dock-sub" style="color:#64ff64">0-C ${lowCPct}</span>
        </div>
        <div class="ftl-bound-list">${boundsHtml}</div>
      </div>
    `
        : ""
    }
  `;

  dockEl.querySelectorAll("[data-ftl-fuel]").forEach((btn) => {
    btn.addEventListener("click", () => onSelectFuel?.(btn.dataset.ftlFuel));
  });
  dockEl.querySelectorAll("[data-ftl-ic]").forEach((btn) => {
    btn.addEventListener("click", () => onFocusInterconnector?.(btn.dataset.ftlIc));
  });
  dockEl.querySelectorAll("[data-ftl-bound]").forEach((btn) => {
    btn.addEventListener("click", () => onFocusBoundary?.(btn.dataset.ftlBound));
  });
}

export function renderIslandDrawer(
  drawerEl,
  drawerContentEl,
  item,
  { onClose }
) {
  if (!item) {
    closeStationDrawer(drawerEl);
    return;
  }

  const isMicro = item.node_role === "microgrid";
  const isCable = item.kind === "island_cable";
  const isStation = item.node_role === "island_station";
  const kvVal = item.voltage_kv != null ? `${item.voltage_kv} kV` : "—";
  const capMw =
    item.capacity_mw != null && item.capacity_mw !== ""
      ? Number(item.capacity_mw)
      : null;
  const capStr =
    capMw != null && Number.isFinite(capMw)
      ? capMw < 1
        ? `${Math.round(capMw * 1000)} kW`
        : `${capMw.toFixed(capMw >= 10 ? 0 : 1)} MW`
      : null;

  const badgeText = isMicro
    ? "Off-Grid Microgrid"
    : isCable
      ? item.subsea
        ? "Subsea AC Cable"
        : item.line_type === "underground"
          ? "Underground Cable"
          : "Island Overhead"
      : isStation
        ? "Island Generation"
        : "Island Substation";

  const badgeCls = isMicro ? "generating" : isCable ? "charging" : "";
  const connText =
    item.connection_type ||
    (isCable && item.subsea
      ? "Submarine island crossing"
      : isCable
        ? "Island distribution circuit"
        : "Island electricity grid");

  const coordText =
    typeof item.lat === "number" && typeof item.lon === "number"
      ? `${item.lat.toFixed(4)}°N, ${Math.abs(item.lon).toFixed(4)}°${item.lon < 0 ? "W" : "E"}`
      : "";

  drawerContentEl.innerHTML = `
    <header class="drawer-header">
      <div class="drawer-title-group">
        <h2 class="drawer-title">${escapeHtml(item.name || item.island_group || "Island Grid Asset")}</h2>
        <div class="drawer-tags">
          <span class="pill ${badgeCls}">${escapeHtml(badgeText)}</span>
          ${item.island_group ? `<span class="pill">${escapeHtml(item.island_group)}</span>` : ""}
          ${item.voltage_kv != null ? `<span class="pill">${escapeHtml(kvVal)}</span>` : ""}
        </div>
      </div>
      <button type="button" class="icon-btn" id="drawer-close-btn" title="Close island inspector" aria-label="Close island inspector">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </header>

    <div class="drawer-body">
      <div class="drawer-metrics">
        <div class="kpi-card">
          <span class="kpi-label">Island / Group</span>
          <span class="kpi-value" style="font-size:0.92rem;">${escapeHtml(item.island_group || "British Isles")}</span>
          <span class="kpi-sub">${escapeHtml(connText)}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">${capStr ? "Installed Capacity" : "Nominal Voltage"}</span>
          <span class="kpi-value">${escapeHtml(capStr || kvVal)}</span>
          <span class="kpi-sub">${capStr ? `Grid voltage: ${escapeHtml(kvVal)}` : isCable ? "AC island circuit" : "Distribution hub"}</span>
        </div>
        <div class="kpi-card" style="grid-column:1 / -1;">
          <span class="kpi-label">Network Operator</span>
          <span class="kpi-value" style="font-size:0.9rem;">${escapeHtml(item.operator || "Local Island Utility")}</span>
          <span class="kpi-sub">${isMicro ? "Independent island microgrid (outside GB Balancing Mechanism)" : "Outside Elexon GB BM metering"}</span>
        </div>
      </div>

      ${
        item.note
          ? `<div class="status-box">${escapeHtml(item.note)}</div>`
          : ""
      }

      <div class="drawer-coords">
        ${coordText ? `Location: ${coordText} · ` : ""}Source: OpenStreetMap (ODbL)
      </div>
    </div>
  `;

  drawerContentEl.querySelector("#drawer-close-btn")?.addEventListener("click", () => {
    onClose?.();
  });
  drawerEl.classList.add("open");
  drawerEl.setAttribute("aria-hidden", "false");
}
