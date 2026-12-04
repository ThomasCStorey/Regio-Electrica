/**
 * Direct Browser Live Telemetry Refresh (100% client-side, CORS-open official GB APIs).
 *
 * Keeps Regio Electrica live to the exact minute on pure GitHub Pages even when
 * GitHub Actions' best-effort `on: schedule` cron is delayed or throttled.
 *
 * Uses only official keyless APIs that send `Access-Control-Allow-Origin: *`:
 *   - Elexon BMRS Insights (FUELINST, outturn/current, PN, BOALF, frequency,
 *     LOLPDRM, system prices, system warnings)
 *   - NESO / Carbon Intensity API (/regional)
 *   - NESO Open Data CKAN (constraint boundary flows/limits, embedded solar/wind)
 */

const ELEXON_BASE = "https://data.elexon.co.uk/bmrs/api/v1";
const CARBON_REGIONAL_URL = "https://api.carbonintensity.org.uk/regional";
const NESO_CKAN_BASE = "https://api.neso.energy/api/3/action";
const NESO_CONSTRAINTS_RESOURCE_ID = "38a18ec1-9e40-465d-93fb-301e80fd1352";
const NESO_EMBEDDED_RESOURCE_ID = "db6c038f-98af-4570-ab60-24d71ebd0ae5";

const FETCH_TIMEOUT_MS = 10000;

const NESO_BOUNDARY_GROUPS = {
  SCOTEX: { id: "B6", tier: "primary", name: "B6 — Scotland–England" },
  SSEN_S: { id: "B2", tier: "secondary", name: "B2 — North Scotland" },
  SSE_SP2: { id: "B4", tier: "secondary", name: "B4 — Upper Scotland" },
  NKILGRMO: { id: "B5", tier: "secondary", name: "B5 — West Scotland" },
  SSHARN3: { id: "B7", tier: "secondary", name: "B7 — Upper North England" },
  FLOWSTH: { id: "B7a", tier: "secondary", name: "B7a — North England" },
  HARSPNBLY: { id: "B8", tier: "secondary", name: "B8 — North Midlands" },
  GM_SNOW5A: { id: "B9", tier: "secondary", name: "B9 — North Wales & Mersey" },
  ESTEX: { id: "EC5", tier: "secondary", name: "EC5 — East Coast Export" },
  CANDUNEX: { id: "B14", tier: "secondary", name: "B14 — South East / Kent" },
};

const FUEL_METADATA = {
  WIND: ["Wind", "renewable"],
  SOLAR: ["Solar", "renewable"],
  NPSHYD: ["Hydro", "renewable"],
  NUCLEAR: ["Nuclear", "low_carbon"],
  BIOMASS: ["Biomass", "low_carbon"],
  CCGT: ["Gas (CCGT)", "fossil"],
  OCGT: ["Gas (OCGT)", "fossil"],
  COAL: ["Coal", "fossil"],
  OIL: ["Oil", "fossil"],
  PS: ["Pumped Storage", "storage"],
  BESS: ["Battery Storage", "storage"],
  OTHER: ["Other", "other"],
  INTFR: ["IFA (France)", "interconnector"],
  INTIFA2: ["IFA2 (France)", "interconnector"],
  INTELEC: ["ElecLink (France)", "interconnector"],
  INTNED: ["BritNed (Netherlands)", "interconnector"],
  INTNEM: ["Nemo Link (Belgium)", "interconnector"],
  INTNSL: ["North Sea Link (Norway)", "interconnector"],
  INTVKL: ["Viking Link (Denmark)", "interconnector"],
  INTIRL: ["Moyle (N. Ireland)", "interconnector"],
  INTEW: ["East–West (Ireland)", "interconnector"],
  INTGRNL: ["Greenlink (Ireland)", "interconnector"],
};

const LONDON_PARTS_FMT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function getLondonParts(date) {
  const parts = {};
  for (const p of LONDON_PARTS_FMT.formatToParts(date)) {
    if (p.type !== "literal") parts[p.type] = p.value;
  }
  return parts;
}

/**
 * Compute GB settlementDate (YYYY-MM-DD), settlementPeriod (1..46/48/50),
 * and the exact Europe/London local ISO timestamp for the start of the SP.
 * Cleanly handles GMT/BST DST transitions (46- and 50-period days).
 */
export function utcToGbSettlement(nowUtc = new Date()) {
  const lp = getLondonParts(nowUtc);
  const y = Number(lp.year);
  const m = Number(lp.month);
  const d = Number(lp.day);
  const settlementDate = `${lp.year}-${lp.month}-${lp.day}`;

  // London local midnight is either 00:00Z (GMT) or 23:00Z the previous day (BST).
  const gmtMid = Date.UTC(y, m - 1, d, 0, 0, 0);
  const bstMid = Date.UTC(y, m - 1, d - 1, 23, 0, 0);
  const bstParts = getLondonParts(new Date(bstMid));
  const midnightUtcMs =
    bstParts.year === lp.year &&
    bstParts.month === lp.month &&
    bstParts.day === lp.day &&
    bstParts.hour === "00"
      ? bstMid
      : gmtMid;

  const sp = Math.max(1, Math.floor((nowUtc.getTime() - midnightUtcMs) / 1800000) + 1);
  const spStartDate = new Date(midnightUtcMs + (sp - 1) * 1800000);
  const spParts = getLondonParts(spStartDate);
  const localSpStart = `${spParts.year}-${spParts.month}-${spParts.day}T${spParts.hour}:${spParts.minute}:00`;

  return { settlementDate, settlementPeriod: sp, localSpStart, spStartDate };
}

function toNum(v, decimals = null) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  if (decimals === null) return n;
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

function parseIsoMs(v) {
  if (!v || typeof v !== "string") return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
}

function formatUtcIso(date) {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function extractRecords(payload) {
  if (payload && Array.isArray(payload.data)) return payload.data;
  if (Array.isArray(payload)) return payload;
  return [];
}

async function fetchJsonTimed(url, timeoutMs = FETCH_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: "application/json" },
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return await resp.json();
  } finally {
    clearTimeout(timer);
  }
}

function classifyFuel(codeRaw) {
  const code = String(codeRaw || "").trim().toUpperCase();
  if (FUEL_METADATA[code]) return FUEL_METADATA[code];
  if (code.startsWith("INT")) {
    return [`Interconnector (${code.slice(3) || code})`, "interconnector"];
  }
  return [code ? code[0] + code.slice(1).toLowerCase() : "Other", "other"];
}

function extractLatestFuelinst(rawPayload) {
  const latest = new Map();
  for (const rec of extractRecords(rawPayload)) {
    const ft = String(rec.fuelType || "").trim().toUpperCase();
    const gen = toNum(rec.generation, 2);
    const ts = parseIsoMs(rec.startTime || rec.publishTime);
    if (!ft || gen === null || ts === null) continue;
    const prev = latest.get(ft);
    if (!prev || ts >= prev.ts) {
      latest.set(ft, { ts, mw: gen });
    }
  }
  const out = {};
  for (const [k, v] of latest.entries()) out[k] = v.mw;
  return out;
}

function normalizeFuelMix(rawPayload, signedOverrides, embeddedSolarMw, solarLabel) {
  const records = extractRecords(rawPayload);
  if (!records.length) return null;

  const signed = signedOverrides || {};
  const generation = [];
  const interconnectors = [];
  let hasSolar = false;

  for (const item of records) {
    const fuelType = String(item.fuelType || "").trim().toUpperCase();
    if (!fuelType) continue;
    let currentMw = toNum(item.currentUsage, 2);
    if (currentMw === null) continue;

    let [label, category] = classifyFuel(fuelType);
    if (fuelType in signed && (category === "interconnector" || fuelType === "PS")) {
      currentMw = signed[fuelType];
    }
    if (fuelType === "SOLAR") {
      hasSolar = true;
      if (embeddedSolarMw != null && embeddedSolarMw >= 0) {
        currentMw = toNum(embeddedSolarMw, 1);
        label = solarLabel;
      }
    }

    const entry = {
      fuel_type: fuelType,
      label,
      category,
      mw: currentMw,
      pct: null,
      half_hour_mw: toNum(item.halfHourUsage, 2),
      twenty_four_hour_mw: toNum(item.twentyFourHourUsage, 2),
    };
    if (category === "interconnector") interconnectors.push(entry);
    else generation.push(entry);
  }

  if (!hasSolar && embeddedSolarMw != null && embeddedSolarMw >= 0) {
    generation.push({
      fuel_type: "SOLAR",
      label: solarLabel,
      category: "renewable",
      mw: toNum(embeddedSolarMw, 1),
      pct: null,
      half_hour_mw: null,
      twenty_four_hour_mw: null,
      embedded: true,
    });
  }

  if (!generation.length && !interconnectors.length) return null;

  generation.sort((a, b) => b.mw - a.mw);
  interconnectors.sort((a, b) => Math.abs(b.mw) - Math.abs(a.mw));

  const grossGen = generation.reduce((s, r) => s + Math.max(0, r.mw), 0);
  const netGen = toNum(generation.reduce((s, r) => s + r.mw, 0), 2);
  const icImp = toNum(interconnectors.reduce((s, r) => s + Math.max(0, r.mw), 0), 2);
  const icExp = toNum(interconnectors.reduce((s, r) => s + Math.min(0, r.mw), 0), 2);
  const netIc = toNum(interconnectors.reduce((s, r) => s + r.mw, 0), 2);
  const totalSupply = toNum(netGen + netIc, 2);

  const renewableMw = toNum(
    generation.reduce((s, r) => s + (r.category === "renewable" ? Math.max(0, r.mw) : 0), 0),
    2
  );
  const lowCarbonMw = toNum(
    generation.reduce(
      (s, r) =>
        s + (r.category === "renewable" || r.category === "low_carbon" ? Math.max(0, r.mw) : 0),
      0
    ),
    2
  );
  const fossilMw = toNum(
    generation.reduce((s, r) => s + (r.category === "fossil" ? Math.max(0, r.mw) : 0), 0),
    2
  );

  const genDenom = grossGen > 0 ? grossGen : 1;
  const supDenom = grossGen + icImp > 0 ? grossGen + icImp : 1;

  for (const r of generation) {
    r.pct = r.mw > 0 ? toNum((r.mw / genDenom) * 100, 2) : 0;
  }
  for (const r of interconnectors) {
    r.pct = toNum((r.mw / supDenom) * 100, 2);
  }

  return {
    summary: {
      total_supply_mw: totalSupply,
      total_generation_mw: toNum(grossGen, 2),
      net_generation_mw: netGen,
      net_interconnector_mw: netIc,
      interconnector_import_mw: icImp,
      interconnector_export_mw: icExp,
      renewable_mw: renewableMw,
      renewable_pct: toNum((renewableMw / genDenom) * 100, 1),
      low_carbon_mw: lowCarbonMw,
      low_carbon_pct: toNum((lowCarbonMw / genDenom) * 100, 1),
      fossil_mw: fossilMw,
      fossil_pct: toNum((fossilMw / genDenom) * 100, 1),
    },
    generation,
    interconnectors,
  };
}

function downsampleFrequency(rawPayload, maxPoints = 60) {
  const parsed = [];
  for (const rec of extractRecords(rawPayload)) {
    const ms = parseIsoMs(rec.measurementTime);
    const hz = toNum(rec.frequency, 3);
    if (ms !== null && hz !== null) parsed.push([ms, hz]);
  }
  if (!parsed.length) return null;
  parsed.sort((a, b) => a[0] - b[0]);
  const [latestMs, latestHz] = parsed[parsed.length - 1];

  const byMin = new Map();
  for (const [ms, hz] of parsed) {
    const d = new Date(ms);
    const key = d.toISOString().slice(0, 16);
    byMin.set(key, [d, hz]);
  }
  const ordered = Array.from(byMin.entries())
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .slice(-maxPoints);
  const trace = ordered.map(([, [d, hz]]) => ({
    t: d.toISOString().slice(11, 16),
    hz,
  }));

  return {
    frequency_hz: latestHz,
    frequency_utc: formatUtcIso(new Date(latestMs)),
    frequency_trace: trace,
  };
}

function classifyWarnings(rawPayload, nowMs) {
  const cutoff = nowMs - 24 * 3600 * 1000;
  const active = [];
  let infoCount = 0;
  let highestStep = 0;

  for (const rec of extractRecords(rawPayload)) {
    if (!rec || typeof rec !== "object") continue;
    const pubMs = parseIsoMs(rec.publishTime);
    if (pubMs !== null && pubMs < cutoff) continue;

    const wType = String(rec.warningType || "").trim();
    const wText = String(rec.warningText || "").trim();
    const hay = `${wType} ${wText}`.toUpperCase();

    let step = 0;
    if (hay.includes("DEMAND CONTROL IMMINENT") || wType.toUpperCase().includes("DCI")) {
      step = 3;
    } else if (hay.includes("HIGH RISK OF DEMAND REDUCTION") || wType.toUpperCase().includes("HRDR")) {
      step = 2;
    } else if (
      hay.includes("ELECTRICITY MARGIN NOTICE") ||
      hay.includes("CAPACITY MARKET NOTICE") ||
      hay.includes("INADEQUATE SYSTEM MARGIN") ||
      hay.includes("MARGIN NOTICE") ||
      hay.includes("SYSTEM WARNING")
    ) {
      step = 1;
    }

    const entry = {
      step,
      type: wType || "NOTICE",
      publish_utc: pubMs !== null ? formatUtcIso(new Date(pubMs)) : null,
      summary: wText.replace(/\s+/g, " ").slice(0, 220),
    };
    if (step > 0) {
      highestStep = Math.max(highestStep, step);
      active.push(entry);
    } else {
      infoCount += 1;
    }
  }

  const labels = {
    0: "Normal",
    1: "Step 1 — Margin Notice",
    2: "Step 2 — High Risk Demand Reduction",
    3: "Step 3 — Demand Control Imminent",
  };
  return {
    level: highestStep,
    label: labels[highestStep],
    active_warnings: active.slice(0, 5),
    info_notice_count: infoCount,
  };
}

function parseLolpdrm(rawPayload, settlementDate, settlementPeriod) {
  const rows = extractRecords(rawPayload);
  const candidates = [];
  for (const rec of rows) {
    const sd = String(rec.settlementDate || "").slice(0, 10);
    const sp = toNum(rec.settlementPeriod);
    const drm = toNum(rec.deratedMargin, 1);
    if (!sd || sp === null || drm === null) continue;
    if (sd > settlementDate || (sd === settlementDate && sp >= settlementPeriod)) {
      candidates.push({ sd, sp, pub: String(rec.publishTime || ""), rec });
    }
  }
  let chosen = null;
  if (candidates.length) {
    candidates.sort((a, b) => {
      if (a.sd !== b.sd) return a.sd < b.sd ? -1 : 1;
      if (a.sp !== b.sp) return a.sp - b.sp;
      return a.pub < b.pub ? -1 : 1;
    });
    const minSd = candidates[0].sd;
    const minSp = candidates[0].sp;
    const sameSp = candidates.filter((c) => c.sd === minSd && c.sp === minSp);
    chosen = sameSp[sameSp.length - 1].rec;
  } else if (rows.length) {
    const sorted = [...rows].sort((a, b) =>
      String(a.publishTime || "").localeCompare(String(b.publishTime || ""))
    );
    chosen = sorted[sorted.length - 1];
  }
  if (!chosen) return null;
  return {
    derated_margin_mw: toNum(chosen.deratedMargin, 0),
    lolp: toNum(chosen.lossOfLoadProbability, 5),
    margin_settlement_period: toNum(chosen.settlementPeriod),
  };
}

function parseSystemPrices(rawPayload, fallbackDate) {
  const valid = extractRecords(rawPayload).filter(
    (r) => toNum(r.systemSellPrice) !== null && toNum(r.settlementPeriod) !== null
  );
  if (!valid.length) return null;
  valid.sort((a, b) => Number(a.settlementPeriod) - Number(b.settlementPeriod));
  const latest = valid[valid.length - 1];
  return {
    imbalance_price_gbp_mwh: toNum(latest.systemSellPrice, 2),
    net_imbalance_volume_mw: toNum(latest.netImbalanceVolume, 1),
    imbalance_settlement_period: toNum(latest.settlementPeriod),
    imbalance_settlement_date: String(latest.settlementDate || fallbackDate).slice(0, 10),
  };
}

function parseCarbonRegional(rawPayload, existingDnoCarbon) {
  const blocks = rawPayload && Array.isArray(rawPayload.data) ? rawPayload.data : [];
  if (!blocks.length || !Array.isArray(blocks[0]?.regions)) return null;

  const mergedDno = { ...(existingDnoCarbon || {}) };
  let national = null;

  for (const reg of blocks[0].regions) {
    const rid = toNum(reg.regionid);
    if (rid === null) continue;
    const forecast = toNum(reg.intensity?.forecast, 0);
    const index = String(reg.intensity?.index || "");

    if (rid === 18) {
      national = {
        national_carbon_gco2_kwh: forecast,
        national_carbon_index: index,
      };
      continue;
    }
    if (rid < 1 || rid > 14) continue;

    const topFuels = (Array.isArray(reg.generationmix) ? reg.generationmix : [])
      .map((m) => ({ fuel: String(m.fuel || ""), perc: toNum(m.perc, 1) || 0 }))
      .sort((a, b) => b.perc - a.perc)
      .slice(0, 4);

    const prev = mergedDno[String(rid)] || {};
    mergedDno[String(rid)] = {
      ...prev,
      region_id: rid,
      shortname: String(reg.shortname || prev.shortname || ""),
      dnoregion: String(reg.dnoregion || prev.dnoregion || ""),
      forecast,
      index,
      top_fuels: topFuels,
    };
  }

  return { dnoCarbon: mergedDno, national };
}

function parseNesoBoundaries(rawPayload, localSpStart) {
  const records = rawPayload?.result?.records;
  if (!Array.isArray(records) || !records.length) return null;
  const out = {};
  for (const rec of records) {
    const grp = String(rec["Constraint Group"] || "").trim();
    const meta = NESO_BOUNDARY_GROUPS[grp];
    if (!meta) continue;
    const flowMw = toNum(rec.Flow_MW, 1);
    const limitMw = toNum(rec.Limit_MW, 1);
    const rawUtil =
      flowMw !== null && limitMw && limitMw > 0 ? toNum((Math.abs(flowMw) / limitMw) * 100, 1) : null;
    const overMw =
      flowMw !== null && limitMw && limitMw > 0
        ? toNum(Math.max(0, Math.abs(flowMw) - limitMw), 1)
        : 0;
    const isOver = overMw > 0.5;
    out[meta.id] = {
      id: meta.id,
      tier: meta.tier || "secondary",
      constraint_group: grp,
      name: meta.name,
      flow_mw: flowMw,
      limit_mw: limitMw,
      utilization_pct: rawUtil !== null ? Math.min(100, rawUtil) : null,
      forecast_pct: rawUtil,
      over_limit_mw: overMw,
      is_over_limit: isOver,
      constrained: Boolean(isOver || (rawUtil !== null && rawUtil >= 90)),
      timestamp_local: String(rec["Date_ Time GMT_BST"] || localSpStart),
    };
  }
  return Object.keys(out).length ? out : null;
}

function parseNesoEmbedded(rawPayload, settlementDate, settlementPeriod) {
  const records = rawPayload?.result?.records;
  if (!Array.isArray(records) || !records.length) return null;
  let match = records.find(
    (r) =>
      String(r.SETTLEMENT_DATE || "").slice(0, 10) === settlementDate &&
      Number(r.SETTLEMENT_PERIOD) === settlementPeriod
  );
  if (!match) match = records[0];
  if (!match) return null;
  return {
    embedded_wind_mw: toNum(match.EMBEDDED_WIND_FORECAST, 1),
    embedded_wind_capacity_mw: toNum(match.EMBEDDED_WIND_CAPACITY, 1),
    embedded_solar_mw: toNum(match.EMBEDDED_SOLAR_FORECAST, 1),
    embedded_solar_capacity_mw: toNum(match.EMBEDDED_SOLAR_CAPACITY, 1),
  };
}

function interpolateSegment(targetMs, tFrom, lFrom, tTo, lTo) {
  const span = tTo - tFrom;
  if (span <= 0) return lTo;
  const frac = Math.max(0, Math.min(1, (targetMs - tFrom) / span));
  return lFrom + (lTo - lFrom) * frac;
}

function computeLiveStations(pnRecords, boalfRecords, staticRegistry, prevStations, targetMs) {
  if (!staticRegistry?.stations || !pnRecords.length) return null;

  const pnByBmu = new Map();
  for (const rec of pnRecords) {
    const elexonId = String(rec.bmUnit || "").trim().toUpperCase();
    const ngcId = String(rec.nationalGridBmUnit || "").trim().toUpperCase();
    const key = elexonId || ngcId;
    if (!key) continue;
    const tFrom = parseIsoMs(rec.timeFrom);
    const tTo = parseIsoMs(rec.timeTo);
    const lFrom = toNum(rec.levelFrom);
    const lTo = toNum(rec.levelTo);
    if (tFrom === null || tTo === null || lFrom === null || lTo === null) continue;
    if (!pnByBmu.has(key)) pnByBmu.set(key, []);
    pnByBmu.get(key).push({ tFrom, tTo, lFrom, lTo });
  }

  const boalfByBmu = new Map();
  for (const rec of boalfRecords) {
    const elexonId = String(rec.bmUnit || "").trim().toUpperCase();
    const ngcId = String(rec.nationalGridBmUnit || "").trim().toUpperCase();
    const key = elexonId || ngcId;
    if (!key) continue;
    const tFrom = parseIsoMs(rec.timeFrom);
    const tTo = parseIsoMs(rec.timeTo);
    const lFrom = toNum(rec.levelFrom);
    const lTo = toNum(rec.levelTo);
    const accNum = toNum(rec.acceptanceNumber);
    if (tFrom === null || tTo === null || lFrom === null || lTo === null || accNum === null) continue;
    if (!boalfByBmu.has(key)) boalfByBmu.set(key, []);
    boalfByBmu.get(key).push({
      tFrom,
      tTo,
      lFrom,
      lTo,
      accNum,
      soFlag: Boolean(rec.soFlag),
    });
  }

  // Evaluate every BMU referenced in PN or BOALF at targetMs.
  const bmuOut = new Map();
  const allKeys = new Set([...pnByBmu.keys(), ...boalfByBmu.keys()]);
  for (const key of allKeys) {
    let fpnMw = null;
    const pnMatches = (pnByBmu.get(key) || []).filter(
      (s) => s.tFrom <= targetMs && targetMs <= s.tTo
    );
    if (pnMatches.length) {
      pnMatches.sort((a, b) => a.tFrom - b.tFrom || a.tTo - b.tTo);
      const seg = pnMatches[pnMatches.length - 1];
      fpnMw = interpolateSegment(targetMs, seg.tFrom, seg.lFrom, seg.tTo, seg.lTo);
    }

    const boalfMatches = (boalfByBmu.get(key) || []).filter(
      (s) => s.tFrom <= targetMs && targetMs <= s.tTo
    );
    let liveMw = fpnMw;
    let boalfActive = false;
    let accNum = null;
    let soFlag = false;

    if (boalfMatches.length) {
      // Highest acceptanceNumber strictly overrides earlier overlapping segments.
      boalfMatches.sort((a, b) => a.accNum - b.accNum || a.tFrom - b.tFrom || a.tTo - b.tTo);
      const win = boalfMatches[boalfMatches.length - 1];
      liveMw = interpolateSegment(targetMs, win.tFrom, win.lFrom, win.tTo, win.lTo);
      boalfActive = true;
      accNum = win.accNum;
      soFlag = win.soFlag;
    }

    if (liveMw === null) continue;
    const fpnVal = fpnMw !== null ? fpnMw : liveMw;
    const bidDelta = boalfActive ? liveMw - fpnVal : 0;
    bmuOut.set(key, {
      bmu_id: key,
      mw: liveMw,
      fpn_mw: fpnVal,
      boalf_active: boalfActive,
      acceptance_number: accNum,
      so_flag: soFlag,
      so_curtail_mw: soFlag && bidDelta < -0.5 ? -bidDelta : 0,
    });
  }

  // Map BMU -> station using staticRegistry.bmu_to_station (and station.bmus / ngc_bmus)
  const bmuToStation = staticRegistry.bmu_to_station || {};
  const prevById = new Map((Array.isArray(prevStations) ? prevStations : []).map((s) => [s.id, s]));
  const grouped = new Map();

  for (const [bmuKey, info] of bmuOut.entries()) {
    const stId = bmuToStation[bmuKey];
    if (!stId || !staticRegistry.stations[stId]) continue;
    if (!grouped.has(stId)) grouped.set(stId, []);
    grouped.get(stId).push(info);
  }

  const stationsOut = [];
  for (const [stId, meta] of Object.entries(staticRegistry.stations)) {
    const bmus = (grouped.get(stId) || []).sort((a, b) => Math.abs(b.mw) - Math.abs(a.mw));
    const mw = toNum(bmus.reduce((s, b) => s + b.mw, 0), 1);
    const fpnMw = toNum(bmus.reduce((s, b) => s + b.fpn_mw, 0), 1);
    const isWind = String(meta.fuel || "").toUpperCase() === "WIND";
    const curtailedMw = isWind
      ? toNum(bmus.reduce((s, b) => s + b.so_curtail_mw, 0), 1)
      : 0;
    const cap = toNum(meta.capacity_mw, 1);
    const capFactor = cap && cap > 0 ? toNum((mw / cap) * 100, 1) : null;
    const status = mw < -0.5 ? "charging" : mw > 0.5 ? "generating" : "offline";

    const prev = prevById.get(stId);
    const entry = {
      id: stId,
      name: meta.name,
      fuel: meta.fuel,
      lat: meta.lat,
      lon: meta.lon,
      dno_region_id: meta.dno_region_id ?? null,
      capacity_mw: cap,
      mw,
      fpn_mw: fpnMw,
      curtailed_mw: curtailedMw,
      capacity_factor: capFactor,
      status,
      outage_mw: prev?.outage_mw ?? 0,
      outage_type: prev?.outage_type ?? null,
      outage_reason: prev?.outage_reason ?? null,
      outage_end_utc: prev?.outage_end_utc ?? null,
      bmus: bmus.map((b) => ({
        bmu_id: b.bmu_id,
        mw: toNum(b.mw, 1),
        fpn_mw: toNum(b.fpn_mw, 1),
        boalf_active: b.boalf_active,
        acceptance_number: b.acceptance_number,
        so_flag: b.so_flag,
      })),
    };
    if (prev?.outages) entry.outages = prev.outages;
    stationsOut.push(entry);
  }

  stationsOut.sort(
    (a, b) =>
      Math.abs(b.mw) - Math.abs(a.mw) ||
      (b.outage_mw || 0) - (a.outage_mw || 0) ||
      (b.capacity_mw || 0) - (a.capacity_mw || 0) ||
      a.name.localeCompare(b.name)
  );
  return stationsOut;
}

/**
 * Fetch fresh live GB grid telemetry directly from CORS-open official APIs
 * and merge it cleanly onto `baseLiveData`. Never throws on partial failures.
 */
export async function fetchBrowserLiveOverlay(baseLiveData, staticStationsRegistry) {
  if (!baseLiveData || typeof baseLiveData !== "object") return null;

  const nowUtc = new Date();
  const nowMs = nowUtc.getTime();
  const { settlementDate, settlementPeriod, localSpStart } = utcToGbSettlement(nowUtc);
  const prevSp = utcToGbSettlement(new Date(nowMs - 30 * 60 * 1000));

  const toIso = formatUtcIso(nowUtc);
  const frm20m = formatUtcIso(new Date(nowMs - 20 * 60 * 1000));
  const frm65m = formatUtcIso(new Date(nowMs - 65 * 60 * 1000));
  const frm6h = formatUtcIso(new Date(nowMs - 6 * 3600 * 1000));

  const groupsSql = Object.keys(NESO_BOUNDARY_GROUPS)
    .map((g) => `'${g}'`)
    .join(", ");
  const boundarySql =
    `SELECT "Constraint Group", "Date_ Time GMT_BST", "Limit_MW", "Flow_MW" ` +
    `FROM "${NESO_CONSTRAINTS_RESOURCE_ID}" ` +
    `WHERE "Date_ Time GMT_BST" = '${localSpStart}' ` +
    `AND "Constraint Group" IN (${groupsSql})`;

  const urls = {
    outturn: `${ELEXON_BASE}/generation/outturn/current`,
    fuelinst: `${ELEXON_BASE}/datasets/FUELINST/stream?publishDateTimeFrom=${encodeURIComponent(frm20m)}&publishDateTimeTo=${encodeURIComponent(toIso)}`,
    freq: `${ELEXON_BASE}/system/frequency?from=${encodeURIComponent(frm65m)}&to=${encodeURIComponent(toIso)}`,
    lolpdrm: `${ELEXON_BASE}/datasets/LOLPDRM?publishDateTimeFrom=${encodeURIComponent(frm6h)}&publishDateTimeTo=${encodeURIComponent(toIso)}`,
    warnings: `${ELEXON_BASE}/system/warnings`,
    prices: `${ELEXON_BASE}/balancing/settlement/system-prices/${encodeURIComponent(settlementDate)}`,
    carbon: CARBON_REGIONAL_URL,
    boundaries: `${NESO_CKAN_BASE}/datastore_search_sql?sql=${encodeURIComponent(boundarySql)}`,
    embedded: `${NESO_CKAN_BASE}/datastore_search?resource_id=${NESO_EMBEDDED_RESOURCE_ID}&limit=96`,
    pn: staticStationsRegistry
      ? `${ELEXON_BASE}/balancing/physical/all?dataset=PN&settlementDate=${encodeURIComponent(settlementDate)}&settlementPeriod=${settlementPeriod}`
      : null,
    boalfCurr: staticStationsRegistry
      ? `${ELEXON_BASE}/balancing/acceptances/all?settlementDate=${encodeURIComponent(settlementDate)}&settlementPeriod=${settlementPeriod}`
      : null,
    boalfPrev: staticStationsRegistry
      ? `${ELEXON_BASE}/balancing/acceptances/all?settlementDate=${encodeURIComponent(prevSp.settlementDate)}&settlementPeriod=${prevSp.settlementPeriod}`
      : null,
  };

  const keys = Object.keys(urls);
  const settled = await Promise.allSettled(
    keys.map((k) => (urls[k] ? fetchJsonTimed(urls[k]) : Promise.resolve(null)))
  );
  const res = {};
  keys.forEach((k, i) => {
    res[k] = settled[i].status === "fulfilled" ? settled[i].value : null;
  });

  // Yesterday fallback for imbalance price right after local midnight (SP 1).
  let priceData = res.prices ? parseSystemPrices(res.prices, settlementDate) : null;
  if (!priceData && prevSp.settlementDate !== settlementDate) {
    try {
      const prevPriceRaw = await fetchJsonTimed(
        `${ELEXON_BASE}/balancing/settlement/system-prices/${encodeURIComponent(prevSp.settlementDate)}`,
        6000
      );
      priceData = parseSystemPrices(prevPriceRaw, prevSp.settlementDate);
    } catch {
      // Keep fallback from live.json
    }
  }

  let updatedAny = false;
  const refreshedFeeds = [];

  const embeddedData = res.embedded
    ? parseNesoEmbedded(res.embedded, settlementDate, settlementPeriod)
    : null;
  if (embeddedData) refreshedFeeds.push("neso_embedded");

  const signedOverrides = res.fuelinst ? extractLatestFuelinst(res.fuelinst) : {};
  const liveSolarMw =
    embeddedData?.embedded_solar_mw ?? baseLiveData.system?.embedded_solar_mw ?? null;
  const solarLabel = embeddedData?.embedded_solar_mw != null ? "Solar (NESO Est.)" : "Solar (PV_Live)";

  let fuelMix = baseLiveData.fuel_mix;
  if (res.outturn) {
    const parsedMix = normalizeFuelMix(res.outturn, signedOverrides, liveSolarMw, solarLabel);
    if (parsedMix) {
      fuelMix = parsedMix;
      updatedAny = true;
      refreshedFeeds.push("elexon_fuel");
    }
  }

  const freqData = res.freq ? downsampleFrequency(res.freq) : null;
  if (freqData) {
    updatedAny = true;
    refreshedFeeds.push("elexon_freq");
  }

  const drmData = res.lolpdrm ? parseLolpdrm(res.lolpdrm, settlementDate, settlementPeriod) : null;
  if (drmData) refreshedFeeds.push("elexon_drm");

  const warnObj = res.warnings ? classifyWarnings(res.warnings, nowMs) : null;
  if (warnObj) refreshedFeeds.push("elexon_warnings");
  if (priceData) refreshedFeeds.push("elexon_price");

  const carbonParsed = res.carbon
    ? parseCarbonRegional(res.carbon, baseLiveData.dno_carbon)
    : null;
  if (carbonParsed) {
    updatedAny = true;
    refreshedFeeds.push("carbon_intensity");
  }

  const boundariesParsed = res.boundaries
    ? parseNesoBoundaries(res.boundaries, localSpStart)
    : null;
  if (boundariesParsed) {
    updatedAny = true;
    refreshedFeeds.push("neso_boundaries");
  }

  let stations = baseLiveData.stations;
  if (res.pn && staticStationsRegistry) {
    const pnRecs = extractRecords(res.pn);
    const boalfRecs = [
      ...extractRecords(res.boalfCurr),
      ...extractRecords(res.boalfPrev),
    ];
    const computedStations = computeLiveStations(
      pnRecs,
      boalfRecs,
      staticStationsRegistry,
      baseLiveData.stations,
      nowMs
    );
    if (computedStations && computedStations.length) {
      stations = computedStations;
      updatedAny = true;
      refreshedFeeds.push("elexon_bmus");
    }
  }

  if (!updatedAny) return null;

  const activeStations = (stations || []).filter((s) => Math.abs(s.mw) > 0.5);
  const mappedMw = toNum((stations || []).reduce((s, x) => s + (x.mw || 0), 0), 1);
  const totalCurtailedMw = toNum(
    (stations || []).reduce((s, x) => s + (x.curtailed_mw || 0), 0),
    1
  );
  const curtailedCount = (stations || []).filter((s) => (s.curtailed_mw || 0) > 0.5).length;
  const outageCount = (stations || []).filter((s) => (s.outage_mw || 0) > 0.5).length;
  const totalOutageMw = toNum((stations || []).reduce((s, x) => s + (x.outage_mw || 0), 0), 1);

  const nextSystem = {
    ...(baseLiveData.system || {}),
    ...(freqData || {}),
    ...(drmData || {}),
    ...(priceData || {}),
    ...(warnObj ? { warnings: warnObj } : {}),
    ...(carbonParsed?.national || {}),
    ...(embeddedData || {}),
  };
  if (liveSolarMw !== null) {
    nextSystem.embedded_solar_mw = liveSolarMw;
  }

  return {
    ...baseLiveData,
    updated_utc: toIso,
    settlement_date: settlementDate,
    settlement_period: settlementPeriod,
    system: nextSystem,
    fuel_mix: fuelMix,
    boundaries: boundariesParsed
      ? { ...(baseLiveData.boundaries || {}), ...boundariesParsed }
      : baseLiveData.boundaries,
    dno_carbon: carbonParsed ? carbonParsed.dnoCarbon : baseLiveData.dno_carbon,
    stations,
    meta: {
      ...(baseLiveData.meta || {}),
      browser_live: true,
      browser_refreshed_feeds: refreshedFeeds,
      stale_sections: [],
      station_summary: {
        total_stations: (stations || []).length,
        active_stations: activeStations.length,
        mapped_generation_mw: mappedMw,
        curtailed_wind_mw: totalCurtailedMw,
        curtailed_stations: curtailedCount,
        outage_stations: outageCount,
        total_outage_mw: totalOutageMw,
      },
    },
  };
}

/**
 * Append the fresh browser-fetched live point to the 24h rolling history array
 * in memory so the demand/generation chart extends right up to the current minute.
 */
export function appendLiveHistoryPoint(historyData, liveSnapshot) {
  if (!historyData || !Array.isArray(historyData.points) || !liveSnapshot?.updated_utc) {
    return historyData;
  }
  const nowMs = parseIsoMs(liveSnapshot.updated_utc);
  if (nowMs === null) return historyData;

  const fm = liveSnapshot.fuel_mix || {};
  const summary = fm.summary || {};
  const genByType = {};
  for (const r of fm.generation || []) {
    if (r?.fuel_type) genByType[r.fuel_type] = Number(r.mw || 0);
  }
  const sys = liveSnapshot.system || {};
  const b6 = liveSnapshot.boundaries?.B6 || {};
  const stSum = liveSnapshot.meta?.station_summary || {};

  const pt = {
    t: liveSnapshot.updated_utc,
    sp: liveSnapshot.settlement_period,
    demand_mw: sys.gb_demand_mw ?? summary.total_supply_mw ?? null,
    tx_demand_mw: sys.indo_demand_mw ?? null,
    supply_mw: summary.total_supply_mw ?? null,
    gen_mw: summary.total_generation_mw ?? null,
    net_ic_mw: summary.net_interconnector_mw ?? null,
    wind_mw: genByType.WIND ?? 0,
    solar_mw: genByType.SOLAR ?? sys.embedded_solar_mw ?? 0,
    gas_mw: toNum((genByType.CCGT || 0) + (genByType.OCGT || 0), 1),
    nuclear_mw: genByType.NUCLEAR ?? 0,
    biomass_mw: genByType.BIOMASS ?? 0,
    renewable_pct: summary.renewable_pct ?? null,
    low_carbon_pct: summary.low_carbon_pct ?? null,
    curtailed_mw: stSum.curtailed_wind_mw ?? 0,
    hz: sys.frequency_hz ?? null,
    price: sys.imbalance_price_gbp_mwh ?? null,
    carbon: sys.national_carbon_gco2_kwh ?? null,
    b6_mw: b6.flow_mw ?? null,
    b6_limit: b6.limit_mw ?? null,
  };

  const cutoff = nowMs - 24 * 3600 * 1000;
  const kept = historyData.points.filter((p) => {
    const ms = parseIsoMs(p?.t);
    return ms !== null && ms >= cutoff && Math.abs(nowMs - ms) >= 4 * 60 * 1000;
  });
  kept.push(pt);
  return {
    ...historyData,
    updated_utc: liveSnapshot.updated_utc,
    points: kept,
  };
}

/**
 * Keep Ireland (IE-SEM) net interconnector balance in europeLiveData synced
 * with live Elexon GB-Ireland interconnectors (INTIRL, INTEW, INTGRNL).
 */
export function syncLiveIrelandFlow(europeLiveData, liveSnapshot) {
  if (!europeLiveData?.zones?.["IE-SEM"] || !liveSnapshot?.fuel_mix?.interconnectors) {
    return europeLiveData;
  }
  const ics = liveSnapshot.fuel_mix.interconnectors;
  let ieNet = 0;
  let found = false;
  for (const row of ics) {
    if (row.fuel_type === "INTIRL" || row.fuel_type === "INTEW" || row.fuel_type === "INTGRNL") {
      // GB perspective: positive = import into GB (so IE exporting to GB = positive net export for IE)
      ieNet += Number(row.mw || 0);
      found = true;
    }
  }
  if (!found) return europeLiveData;
  return {
    ...europeLiveData,
    zones: {
      ...europeLiveData.zones,
      "IE-SEM": {
        ...europeLiveData.zones["IE-SEM"],
        net_balance_mw: toNum(ieNet, 1),
      },
    },
  };
}
