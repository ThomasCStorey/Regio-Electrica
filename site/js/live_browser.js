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

const GSP_GROUP_TO_REGION_ID = {
  _P: 1,
  _N: 2,
  _G: 3,
  _F: 4,
  _M: 5,
  _D: 6,
  _K: 7,
  _E: 8,
  _B: 9,
  _A: 10,
  _L: 11,
  _H: 12,
  _C: 13,
  _J: 14,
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
    const startMs = parseIsoMs(rec.startTime || rec.publishTime);
    const pubMs = parseIsoMs(rec.publishTime) ?? startMs ?? 0;
    if (!ft || gen === null || startMs === null) continue;
    const prev = latest.get(ft);
    if (!prev || startMs > prev.startMs || (startMs === prev.startMs && pubMs >= prev.pubMs)) {
      latest.set(ft, { startMs, pubMs, mw: gen });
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
    if (fuelType in signed && (category === "interconnector" || category === "storage" || fuelType === "PS")) {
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
    const isCancellation =
      hay.includes("CANCELLED") ||
      hay.includes("CANCELED") ||
      hay.includes("CANCELLATION") ||
      hay.includes("WITHDRAWN") ||
      hay.includes("WITHDRAWAL") ||
      hay.includes("TEST MESSAGE") ||
      hay.includes("EXERCISE");
    if (!isCancellation) {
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
  active.sort((a, b) => b.step - a.step || String(b.publish_utc || "").localeCompare(String(a.publish_utc || "")));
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
  const nivMwh = toNum(latest.netImbalanceVolume, 1);
  return {
    imbalance_price_gbp_mwh: toNum(latest.systemSellPrice, 2),
    net_imbalance_volume_mw: nivMwh !== null ? toNum(nivMwh * 2, 1) : null,
    net_imbalance_volume_mwh: nivMwh,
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
  if (!match) {
    // Pick the nearest prior settlement period rather than blindly taking records[0]
    let bestKey = "";
    const targetKey = `${settlementDate}|${String(settlementPeriod).padStart(2, "0")}`;
    for (const r of records) {
      const d = String(r.SETTLEMENT_DATE || "").slice(0, 10);
      const sp = Number(r.SETTLEMENT_PERIOD);
      if (!d || !Number.isFinite(sp)) continue;
      const k = `${d}|${String(sp).padStart(2, "0")}`;
      if (k <= targetKey && k > bestKey) {
        bestKey = k;
        match = r;
      }
    }
  }
  if (!match) match = records[records.length - 1];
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
  const ngcLookup = new Map();
  const ngcToCanonical = new Map();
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
    if (ngcId) {
      ngcLookup.set(key, ngcId);
      if (elexonId) ngcToCanonical.set(ngcId, elexonId);
    }
  }

  const seenBoalf = new Set();
  const boalfByBmu = new Map();
  for (const rec of boalfRecords) {
    const dedupKey = `${rec.bmUnit}|${rec.nationalGridBmUnit}|${rec.acceptanceNumber}|${rec.timeFrom}|${rec.timeTo}|${rec.levelFrom}|${rec.levelTo}`;
    if (seenBoalf.has(dedupKey)) continue;
    seenBoalf.add(dedupKey);
    const elexonId = String(rec.bmUnit || "").trim().toUpperCase();
    const ngcId = String(rec.nationalGridBmUnit || "").trim().toUpperCase();
    const key = elexonId || ngcToCanonical.get(ngcId) || ngcId;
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
    if (ngcId && !ngcLookup.has(key)) ngcLookup.set(key, ngcId);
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
    const fpnVal = fpnMw !== null ? fpnMw : 0;
    const soCurtailMw =
      boalfActive && soFlag && fpnVal > 0 && liveMw < fpnVal
        ? Math.max(0, fpnVal - Math.max(0, liveMw))
        : 0;
    bmuOut.set(key, {
      bmu_id: key,
      ngc_bmu_id: ngcLookup.get(key) || "",
      mw: liveMw,
      fpn_mw: fpnVal,
      boalf_active: boalfActive,
      acceptance_number: accNum,
      so_flag: soFlag,
      so_curtail_mw: soCurtailMw,
    });
  }

  // Guard against browser clock skew or empty SP boundary wiping all stations offline.
  if (bmuOut.size < 20) return null;

  // Map BMU -> station using staticRegistry.bmu_to_station (with ngc_bmu_id fallback)
  const bmuToStation = staticRegistry.bmu_to_station || {};
  const prevById = new Map((Array.isArray(prevStations) ? prevStations : []).map((s) => [s.id, s]));
  const grouped = new Map();

  for (const [bmuKey, info] of bmuOut.entries()) {
    const stId = bmuToStation[bmuKey] || (info.ngc_bmu_id ? bmuToStation[info.ngc_bmu_id] : null);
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
    // Match fetch_grid.py convention: 0..1 ratio (panels.js multiplies by 100 for %).
    const capFactor = cap && cap > 0 ? toNum(mw / cap, 3) : null;
    const status = mw < -0.5 ? "charging" : mw > 0.5 ? "generating" : "offline";

    const prev = prevById.get(stId);
    // Filter out expired cached REMIT outages whose end_utc has already passed.
    let activeOutages = Array.isArray(prev?.outages)
      ? prev.outages.filter((o) => {
          const endMs = parseIsoMs(o?.end_utc);
          return endMs === null || endMs >= targetMs;
        })
      : [];
    let outageMw = 0;
    let outageType = null;
    let outageReason = null;
    let outageEndUtc = null;
    if (activeOutages.length) {
      const unitMax = new Map();
      for (const o of activeOutages) {
        const u = String(o.unit || "").replace(/^[TE]_/, "");
        unitMax.set(u, Math.max(unitMax.get(u) || 0, Number(o.unavailable_mw || 0)));
      }
      outageMw = toNum(Array.from(unitMax.values()).reduce((s, v) => s + v, 0), 1);
      outageType = activeOutages.some((o) => String(o.type || "").toLowerCase().startsWith("unplan"))
        ? "Unplanned"
        : activeOutages[0].type || null;
      outageReason = activeOutages[0].cause || null;
      outageEndUtc = activeOutages.reduce(
        (maxE, o) => (!maxE || String(o.end_utc || "") > maxE ? o.end_utc : maxE),
        null
      );
    } else if (!prev?.outages && (prev?.outage_mw || 0) > 0) {
      const prevEnd = parseIsoMs(prev.outage_end_utc);
      if (prevEnd === null || prevEnd >= targetMs) {
        outageMw = prev.outage_mw;
        outageType = prev.outage_type ?? null;
        outageReason = prev.outage_reason ?? null;
        outageEndUtc = prev.outage_end_utc ?? null;
      }
    }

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
      outage_mw: outageMw,
      outage_type: outageType,
      outage_reason: outageReason,
      outage_end_utc: outageEndUtc,
      bmus: bmus.map((b) => ({
        bmu_id: b.bmu_id,
        mw: toNum(b.mw, 1),
        fpn_mw: toNum(b.fpn_mw, 1),
        boalf_active: b.boalf_active,
        acceptance_number: b.acceptance_number,
        so_flag: b.so_flag,
      })),
    };
    if (activeOutages.length) entry.outages = activeOutages;
    stationsOut.push(entry);
  }

  stationsOut.sort(
    (a, b) =>
      Math.abs(b.mw) - Math.abs(a.mw) ||
      (b.outage_mw || 0) - (a.outage_mw || 0) ||
      (b.capacity_mw || 0) - (a.capacity_mw || 0) ||
      a.name.localeCompare(b.name)
  );
  return { stations: stationsOut, bmuOut };
}

function enrichDsoRegionsJs(dnoCarbon, bmuOut, bmuToGsp, stations, totalGbSupplyMw, liveSolarMw = null, syncSolar = false) {
  if (!dnoCarbon || !bmuOut || !bmuOut.size) return dnoCarbon;
  const stationBmus = new Set();
  for (const st of stations || []) {
    for (const b of st.bmus || []) {
      if (b?.bmu_id) stationBmus.add(b.bmu_id);
    }
  }
  const enriched = {};
  for (let rid = 1; rid <= 14; rid += 1) {
    const key = String(rid);
    const prev = dnoCarbon[key] || { region_id: rid };
    enriched[key] = {
      ...prev,
      bm_demand_mw: 0,
      est_total_demand_mw: 0,
      solar_mw: Number(prev.solar_mw || 0),
      embedded_export_mw: 0,
      tx_generation_mw: 0,
      net_balance_mw: 0,
      curtailed_mw: 0,
      outage_mw: 0,
      active_stations: 0,
      active_supplier_bmus: 0,
    };
  }
  for (const [bmuId, bmu] of bmuOut.entries()) {
    let gsp = (bmuToGsp || {})[bmuId];
    if (!gsp && bmuId.startsWith("2__") && bmuId.length >= 4) {
      const cand = `_${bmuId[3]}`;
      if (cand in GSP_GROUP_TO_REGION_ID) gsp = cand;
    }
    const rid = GSP_GROUP_TO_REGION_ID[gsp || ""];
    if (!rid) continue;
    const reg = enriched[String(rid)];
    const mw = Number(bmu.mw || 0);
    if (bmuId.startsWith("2__")) {
      if (Math.abs(mw) > 0.1) reg.active_supplier_bmus += 1;
      if (mw < 0) reg.bm_demand_mw += -mw;
      else reg.embedded_export_mw += mw;
    } else if ((bmuId.startsWith("E_") || bmuId.startsWith("V__")) && mw > 0 && !stationBmus.has(bmuId)) {
      reg.embedded_export_mw += mw;
    }
  }
  for (const st of stations || []) {
    const rid = st.dno_region_id;
    if (!rid || !enriched[String(rid)]) continue;
    const reg = enriched[String(rid)];
    const mw = Number(st.mw || 0);
    reg.tx_generation_mw += mw;
    reg.curtailed_mw += Number(st.curtailed_mw || 0);
    reg.outage_mw += Number(st.outage_mw || 0);
    if (Math.abs(mw) > 0.5) reg.active_stations += 1;
  }
  let totalBm = 0;
  let prevSolarSum = 0;
  for (const reg of Object.values(enriched)) {
    totalBm += reg.bm_demand_mw;
    prevSolarSum += Math.max(0, Number(reg.solar_mw || 0));
  }
  if (syncSolar && liveSolarMw != null && Number.isFinite(Number(liveSolarMw))) {
    const targetSolar = Math.max(0, Number(liveSolarMw));
    if (targetSolar < 0.5) {
      for (const reg of Object.values(enriched)) reg.solar_mw = 0;
    } else if (prevSolarSum > 1) {
      const solarScale = targetSolar / prevSolarSum;
      for (const reg of Object.values(enriched)) {
        reg.solar_mw = toNum(Math.max(0, Number(reg.solar_mw || 0)) * solarScale, 1);
      }
    } else if (totalBm > 1) {
      // Daybreak fallback when previous snapshot was night (prevSolarSum == 0): distribute by DSO size
      for (const reg of Object.values(enriched)) {
        reg.solar_mw = toNum(targetSolar * (reg.bm_demand_mw / totalBm), 1);
      }
    }
  }
  const scale = totalBm > 500 && totalGbSupplyMw > 0 ? totalGbSupplyMw / totalBm : 1;
  for (const reg of Object.values(enriched)) {
    reg.bm_demand_mw = toNum(reg.bm_demand_mw, 1);
    reg.est_total_demand_mw = toNum(reg.bm_demand_mw * scale, 1);
    reg.solar_mw = toNum(Number(reg.solar_mw || 0), 1);
    reg.embedded_export_mw = toNum(reg.embedded_export_mw, 1);
    reg.tx_generation_mw = toNum(reg.tx_generation_mw, 1);
    reg.curtailed_mw = toNum(reg.curtailed_mw, 1);
    reg.outage_mw = toNum(reg.outage_mw, 1);
    reg.net_balance_mw = toNum(
      reg.tx_generation_mw + reg.embedded_export_mw + reg.solar_mw - reg.est_total_demand_mw,
      1
    );
  }
  return enriched;
}

function allocateGspDemandJs(gspsData, dnoRegions) {
  if (!gspsData?.gsps || !dnoRegions) return null;
  const out = {};
  let sumPos = 0;
  for (const gsp of gspsData.gsps) {
    if (!gsp?.id) continue;
    const dso = dnoRegions[String(gsp.dno_region_id || "")];
    const grossDem = Number(dso?.est_total_demand_mw || 0);
    const embSolar = Math.max(0, Number(dso?.solar_mw || 0));
    const embExport = Math.max(0, Number(dso?.embedded_export_mw || 0));
    // Embedded solar & distribution-connected generation offset transmission GSP offtake.
    const txDem = Math.max(0, grossDem - embSolar - embExport);
    const w = Number(gsp.weight_in_dso || 0);
    const val = toNum(Math.max(0, txDem * w), 1);
    out[gsp.id] = val;
    sumPos += val;
  }
  return sumPos > 100 ? out : null;
}

function solveDcPowerFlowJs(flowModel, stations, interconnectors, gspDemand) {
  const buses = flowModel?.buses;
  const edges = flowModel?.edges;
  if (!Array.isArray(buses) || !Array.isArray(edges) || buses.length < 2 || !edges.length) return null;
  const n = buses.length;
  const stationBus = flowModel.station_bus || {};
  const gspBus = flowModel.gsp_bus || {};
  const icBus = flowModel.ic_bus || {};
  const siteBuses = flowModel.site_buses || {};
  let slackBus = Number(flowModel.slack_bus || 0);
  if (slackBus < 0 || slackBus >= n) slackBus = 0;

  const genBus = new Float64Array(n);
  for (const st of stations || []) {
    const bIdx = stationBus[st.id];
    if (bIdx != null && bIdx >= 0 && bIdx < n) genBus[bIdx] += Number(st.mw || 0);
  }
  for (const ic of interconnectors || []) {
    const bIdx = icBus[ic.fuel_type];
    if (bIdx != null && bIdx >= 0 && bIdx < n) genBus[bIdx] += Number(ic.mw || 0);
  }
  const loadBus = new Float64Array(n);
  for (const [gid, dem] of Object.entries(gspDemand || {})) {
    const bIdx = gspBus[gid];
    if (bIdx != null && bIdx >= 0 && bIdx < n && Number(dem) > 0) loadBus[bIdx] += Number(dem);
  }

  let totalGen = 0;
  let totalLoad = 0;
  for (let i = 0; i < n; i += 1) {
    totalGen += genBus[i];
    totalLoad += loadBus[i];
  }
  if (totalLoad <= 1e-6) return null;
  const loadScale = totalGen > 1e-6 ? totalGen / totalLoad : 1.0;

  const scaledLoad = new Float64Array(n);
  const p = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    scaledLoad[i] = loadBus[i] * loadScale;
    p[i] = genBus[i] - scaledLoad[i];
  }

  const adj = Array.from({ length: n }, () => []);
  const diag = new Float64Array(n);
  for (const e of edges) {
    const u = Number(e.u);
    const v = Number(e.v);
    const bVal = Number(e.b || 0);
    if (u === v || bVal <= 0 || u < 0 || u >= n || v < 0 || v >= n) continue;
    adj[u].push([v, bVal]);
    adj[v].push([u, bVal]);
    diag[u] += bVal;
    diag[v] += bVal;
  }

  const refBuses = new Set([slackBus]);
  const visited = new Uint8Array(n);
  const bfs = (start) => {
    const stack = [start];
    visited[start] = 1;
    while (stack.length) {
      const cur = stack.pop();
      for (const [nb] of adj[cur]) {
        if (!visited[nb]) {
          visited[nb] = 1;
          stack.push(nb);
        }
      }
    }
  };
  bfs(slackBus);
  for (let i = 0; i < n; i += 1) {
    if (!visited[i]) {
      refBuses.add(i);
      if (diag[i] > 0) bfs(i);
      else visited[i] = 1;
    }
  }

  const free = new Uint8Array(n);
  const invDiag = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    if (!refBuses.has(i) && diag[i] > 0) {
      free[i] = 1;
      invDiag[i] = 1.0 / diag[i];
    }
  }

  const theta = new Float64Array(n);
  const r = new Float64Array(n);
  let normBSq = 0;
  for (let i = 0; i < n; i += 1) {
    if (free[i]) {
      r[i] = p[i];
      normBSq += p[i] * p[i];
    }
  }
  const normB = Math.sqrt(normBSq);
  if (normB > 1e-9) {
    const z = new Float64Array(n);
    const d = new Float64Array(n);
    const ad = new Float64Array(n);
    let rz = 0;
    for (let i = 0; i < n; i += 1) {
      if (free[i]) {
        z[i] = r[i] * invDiag[i];
        d[i] = z[i];
        rz += r[i] * z[i];
      }
    }
    const tol = 1e-6 * Math.max(1.0, normB);
    const maxIter = Math.max(400, n * 5);
    for (let it = 0; it < maxIter; it += 1) {
      if (rz <= 1e-24) break;
      let dad = 0;
      for (let i = 0; i < n; i += 1) {
        if (!free[i]) continue;
        let acc = diag[i] * d[i];
        const nbs = adj[i];
        for (let k = 0; k < nbs.length; k += 1) {
          const nb = nbs[k][0];
          if (free[nb]) acc -= nbs[k][1] * d[nb];
        }
        ad[i] = acc;
        dad += d[i] * acc;
      }
      if (dad <= 1e-24) break;
      const alpha = rz / dad;
      let resSq = 0;
      for (let i = 0; i < n; i += 1) {
        if (free[i]) {
          theta[i] += alpha * d[i];
          r[i] -= alpha * ad[i];
          resSq += r[i] * r[i];
        }
      }
      if (Math.sqrt(resSq) <= tol) break;
      let rzNew = 0;
      for (let i = 0; i < n; i += 1) {
        if (free[i]) {
          z[i] = r[i] * invDiag[i];
          rzNew += r[i] * z[i];
        }
      }
      const beta = rzNew / rz;
      for (let i = 0; i < n; i += 1) {
        if (free[i]) d[i] = z[i] + beta * d[i];
      }
      rz = rzNew;
    }
  }

  const corridorFlows = {};
  const flopAgg = new Map();
  const pinchCandidates = [];
  for (const e of edges) {
    if (e.virtual) continue;
    const u = Number(e.u);
    const v = Number(e.v);
    const flowMw = toNum(Number(e.b || 0) * (theta[u] - theta[v]), 1);
    corridorFlows[String(e.id)] = flowMw;

    const bu = buses[u];
    const bv = buses[v];
    const midLon = toNum((Number(bu[0]) + Number(bv[0])) * 0.5, 4);
    const midLat = toNum((Number(bu[1]) + Number(bv[1])) * 0.5, 4);
    const capMw = Number(e.cap_mw || 0);
    const kv = Number(e.kv || 0);
    const absMw = Math.abs(flowMw);
    if (capMw > 0 && e.u_site !== e.v_site && kv >= 275 && absMw >= 100) {
      pinchCandidates.push({
        edge_id: Number(e.id),
        name: String(e.name || `Corridor ${e.id}`),
        u_site: e.u_site || "",
        v_site: e.v_site || "",
        kv,
        circuits: Number(e.circuits || 1),
        flow_mw: flowMw,
        cap_mw: Math.round(capMw),
        load_pct: toNum((100 * absMw) / capMw, 1),
        hvdc: Boolean(e.hvdc),
        flop_pair: String(e.flop_pair || ""),
        lat: midLat,
        lon: midLon,
      });
    }
    if (e.inter_flop && e.flop_pair) {
      const parts = String(e.flop_pair).replace(/,/g, "–").split("–").map((s) => s.trim()).filter(Boolean);
      if (parts.length === 2 && parts[0] !== parts[1]) {
        const [fa, fb] = parts;
        const canon = fa < fb ? `${fa}–${fb}` : `${fb}–${fa}`;
        const dirMw = fa < fb ? flowMw : -flowMw;
        const f1 = fa < fb ? fa : fb;
        const f2 = fa < fb ? fb : fa;
        const cur = flopAgg.get(canon);
        if (!cur) {
          flopAgg.set(canon, { f1, f2, mw: dirMw, circuits: Number(e.circuits || 1), latSum: midLat, lonSum: midLon, cnt: 1 });
        } else {
          cur.mw += dirMw;
          cur.circuits += Number(e.circuits || 1);
          cur.latSum += midLat;
          cur.lonSum += midLon;
          cur.cnt += 1;
        }
      }
    }
  }

  pinchCandidates.sort((a, b) => b.load_pct - a.load_pct || Math.abs(b.flow_mw) - Math.abs(a.flow_mw));
  const flopTransfers = [];
  for (const agg of flopAgg.values()) {
    const net = toNum(agg.mw, 1);
    if (Math.abs(net) < 15) continue;
    const fromF = net >= 0 ? agg.f1 : agg.f2;
    const toF = net >= 0 ? agg.f2 : agg.f1;
    flopTransfers.push({
      pair: `${fromF} → ${toF}`,
      from_flop: fromF,
      to_flop: toF,
      mw: toNum(Math.abs(net), 1),
      circuits: agg.circuits,
      lat: toNum(agg.latSum / agg.cnt, 4),
      lon: toNum(agg.lonSum / agg.cnt, 4),
    });
  }
  flopTransfers.sort((a, b) => b.mw - a.mw);

  let maxAbsTheta = 0;
  for (let i = 0; i < n; i += 1) maxAbsTheta = Math.max(maxAbsTheta, Math.abs(theta[i]));
  const degScale = maxAbsTheta > 1e-6 ? 35.0 / maxAbsTheta : 0;
  const etysSiteFlows = {};
  for (const [siteId, bList] of Object.entries(siteBuses)) {
    if (!Array.isArray(bList) || !bList.length) continue;
    let sGen = 0;
    let sLoad = 0;
    let sNet = 0;
    let primI = bList[0];
    let bestKv = -1;
    for (const idx of bList) {
      if (idx < 0 || idx >= n) continue;
      sGen += genBus[idx];
      sLoad += scaledLoad[idx];
      sNet += p[idx];
      const kv = Number(buses[idx]?.[3] || 0);
      if (kv > bestKv) {
        bestKv = kv;
        primI = idx;
      }
    }
    etysSiteFlows[siteId] = [
      toNum(sGen, 1),
      toNum(sLoad, 1),
      toNum(sNet, 1),
      toNum(theta[primI] * degScale, 1),
    ];
  }
  return {
    corridor_flows: corridorFlows,
    etys_site_flows: etysSiteFlows,
    flop_transfers: flopTransfers.slice(0, 16),
    pinch_points: pinchCandidates.slice(0, 15),
  };
}

function computeModelValidationJs(
  fuelMix,
  stations,
  interconnectors,
  flowModel,
  corridorFlows,
  boundaries,
  gspDemand
) {
  const genRows = fuelMix?.generation || [];
  const fuelinstByFuel = new Map();
  let solarMw = 0;
  for (const row of genRows) {
    const ft = String(row?.fuel_type || "").toUpperCase();
    const mw = Number(row?.mw || 0);
    if (!ft) continue;
    if (ft === "SOLAR") {
      solarMw += mw;
    } else {
      fuelinstByFuel.set(ft, (fuelinstByFuel.get(ft) || 0) + mw);
    }
  }

  const mappedByFuel = new Map();
  let totalMappedMw = 0;
  for (const st of stations || []) {
    const mw = Number(st?.mw || 0);
    totalMappedMw += mw;
    let ft = String(st?.fuel || "OTHER").toUpperCase();
    if (ft === "BESS" || ft === "BATTERY") ft = "OTHER";
    mappedByFuel.set(ft, (mappedByFuel.get(ft) || 0) + mw);
  }

  const checkFuels = ["WIND", "CCGT", "NUCLEAR", "BIOMASS", "NPSHYD", "PS", "OCGT", "OTHER"];
  const byFuel = [];
  for (const ft of checkFuels) {
    const fMw = fuelinstByFuel.get(ft) || 0;
    const mMw = mappedByFuel.get(ft) || 0;
    if (Math.abs(fMw) < 5 && Math.abs(mMw) < 5) continue;
    const pct = Math.abs(fMw) >= 5 ? toNum((100 * mMw) / fMw, 1) : null;
    byFuel.push({
      fuel: ft,
      mapped_mw: toNum(mMw, 1),
      fuelinst_mw: toNum(fMw, 1),
      pct,
    });
  }

  let txFuelinstMw = 0;
  for (const v of fuelinstByFuel.values()) txFuelinstMw += v;
  const coveragePct = txFuelinstMw > 10 ? toNum((100 * totalMappedMw) / txFuelinstMw, 1) : null;

  const netIcMw = (interconnectors || []).reduce((s, ic) => s + Number(ic?.mw || 0), 0);
  const totalGspMw = Object.values(gspDemand || {}).reduce(
    (s, v) => s + (Number(v) > 0 ? Number(v) : 0),
    0
  );
  const loadScale = totalGspMw > 10 ? toNum((totalMappedMw + netIcMw) / totalGspMw, 3) : 1.0;

  const boundaryChecks = [];
  let overloadedCount = 0;
  let maxLoadPct = 0;
  const buses = flowModel?.buses || [];
  const edges = flowModel?.edges || [];
  const busCount = buses.length;
  if (busCount && edges.length && corridorFlows) {
    const cutDefs = [
      ["B2", "North Scotland", 56.85],
      ["B6", "Scotland–England", 55.12],
      ["B7a", "North–Midlands", 53.55],
    ];
    const cutTotals = { B2: 0, B6: 0, B7a: 0 };
    for (const e of edges) {
      if (e.virtual) continue;
      const fl = Number(corridorFlows[String(e.id)] || 0);
      const capMw = Number(e.cap_mw || 0);
      const kv = Number(e.kv || 0);
      if (capMw > 0 && kv >= 275 && e.u_site !== e.v_site) {
        const lp = (100 * Math.abs(fl)) / capMw;
        if (lp > maxLoadPct) maxLoadPct = lp;
        if (lp > 100) overloadedCount += 1;
      }
      const u = Number(e.u);
      const v = Number(e.v);
      if (u < 0 || u >= busCount || v < 0 || v >= busCount) continue;
      const latU = Number(buses[u][1]);
      const latV = Number(buses[v][1]);
      for (const [cid, , cutLat] of cutDefs) {
        if ((latU > cutLat) !== (latV > cutLat)) {
          cutTotals[cid] += latU > cutLat ? fl : -fl;
        }
      }
    }
    for (const [cid, cname] of cutDefs) {
      const bRec = boundaries?.[cid];
      if (!bRec || bRec.flow_mw == null) continue;
      const nesoMw = Number(bRec.flow_mw);
      const dcMw = toNum(cutTotals[cid], 1);
      boundaryChecks.push({
        id: cid,
        name: cname,
        dc_mw: dcMw,
        neso_mw: toNum(nesoMw, 1),
        diff_mw: toNum(dcMw - nesoMw, 1),
      });
    }
  }

  return {
    mapped_gen_mw: toNum(totalMappedMw, 1),
    fuelinst_tx_mw: toNum(txFuelinstMw, 1),
    embedded_solar_mw: toNum(solarMw, 1),
    coverage_pct: coveragePct,
    load_scale: loadScale,
    bus_count: busCount,
    overloaded_corridors: overloadedCount,
    max_load_pct: toNum(maxLoadPct, 1),
    by_fuel: byFuel,
    boundaries: boundaryChecks,
  };
}

/**
 * Fetch fresh live GB grid telemetry directly from CORS-open official APIs
 * and merge it cleanly onto `baseLiveData`. Never throws on partial failures.
 */
export async function fetchBrowserLiveOverlay(
  baseLiveData,
  staticStationsRegistry,
  { gspsData = null, flowModelData = null } = {}
) {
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

  const embeddedSql =
    `SELECT "SETTLEMENT_DATE","SETTLEMENT_PERIOD","EMBEDDED_WIND_FORECAST",` +
    `"EMBEDDED_WIND_CAPACITY","EMBEDDED_SOLAR_FORECAST","EMBEDDED_SOLAR_CAPACITY" ` +
    `FROM "${NESO_EMBEDDED_RESOURCE_ID}" ` +
    `WHERE "SETTLEMENT_DATE" >= '${settlementDate}' ` +
    `ORDER BY "SETTLEMENT_DATE" ASC, "SETTLEMENT_PERIOD" ASC LIMIT 96`;

  const urls = {
    outturn: `${ELEXON_BASE}/generation/outturn/current`,
    fuelinst: `${ELEXON_BASE}/datasets/FUELINST/stream?publishDateTimeFrom=${encodeURIComponent(frm20m)}&publishDateTimeTo=${encodeURIComponent(toIso)}`,
    freq: `${ELEXON_BASE}/system/frequency?from=${encodeURIComponent(frm65m)}&to=${encodeURIComponent(toIso)}`,
    lolpdrm: `${ELEXON_BASE}/datasets/LOLPDRM?publishDateTimeFrom=${encodeURIComponent(frm6h)}&publishDateTimeTo=${encodeURIComponent(toIso)}`,
    warnings: `${ELEXON_BASE}/system/warnings`,
    prices: `${ELEXON_BASE}/balancing/settlement/system-prices/${encodeURIComponent(settlementDate)}`,
    carbon: CARBON_REGIONAL_URL,
    boundaries: `${NESO_CKAN_BASE}/datastore_search_sql?sql=${encodeURIComponent(boundarySql)}`,
    embedded: `${NESO_CKAN_BASE}/datastore_search_sql?sql=${encodeURIComponent(embeddedSql)}`,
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

  // Yesterday fallback whenever today's system price hasn't published yet (covers SP 1–3).
  let priceData = res.prices ? parseSystemPrices(res.prices, settlementDate) : null;
  if (!priceData) {
    try {
      const yDate = new Date(Date.parse(`${settlementDate}T12:00:00Z`) - 24 * 3600 * 1000)
        .toISOString()
        .slice(0, 10);
      const prevPriceRaw = await fetchJsonTimed(
        `${ELEXON_BASE}/balancing/settlement/system-prices/${encodeURIComponent(yDate)}`,
        6000
      );
      priceData = parseSystemPrices(prevPriceRaw, yDate);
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
  // Prefer measured PV_Live from the original CI snapshot only while that snapshot is <45m old
  // (never compare against the browser-mutated updated_utc, which would freeze PV_Live forever).
  const snapshotUpdatedUtc = baseLiveData.meta?.snapshot_updated_utc || baseLiveData.updated_utc;
  const pvSourceUtc = baseLiveData.system?.pvlive_updated_utc || snapshotUpdatedUtc;
  const pvAgeMs = Date.now() - (parseIsoMs(pvSourceUtc) ?? 0);
  const preferBasePv =
    baseLiveData.system?.pvlive_solar_mw != null && pvAgeMs < 45 * 60 * 1000;
  const liveSolarMw = preferBasePv
    ? baseLiveData.system.pvlive_solar_mw
    : embeddedData?.embedded_solar_mw ?? baseLiveData.system?.embedded_solar_mw ?? null;
  const solarLabel = preferBasePv
    ? "Solar (PV_Live)"
    : embeddedData?.embedded_solar_mw != null
      ? "Solar (NESO est.)"
      : baseLiveData.system?.pvlive_solar_mw != null
        ? "Solar (PV_Live)"
        : "Solar (NESO est.)";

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
  let liveBmuOut = null;
  // Require both PN and current-SP BOALF to succeed so a BOALF timeout never wipes curtailment.
  if (res.pn && res.boalfCurr !== null && staticStationsRegistry) {
    const pnRecs = extractRecords(res.pn);
    const boalfRecs = [
      ...extractRecords(res.boalfCurr),
      ...extractRecords(res.boalfPrev),
    ];
    const computed = computeLiveStations(
      pnRecs,
      boalfRecs,
      staticStationsRegistry,
      baseLiveData.stations,
      nowMs
    );
    if (computed && computed.stations.length) {
      stations = computed.stations;
      liveBmuOut = computed.bmuOut;
      updatedAny = true;
      refreshedFeeds.push("elexon_bmus");
    }
  }

  if (!updatedAny) return null;

  // Recompute integrated GB network state (DSO balances -> GSP demand -> 688-bus DC power flow)
  // so Supergrid flows, pinch points, and regional balances match live station/interconnector outputs.
  let nextDnoCarbon = carbonParsed ? carbonParsed.dnoCarbon : baseLiveData.dno_carbon;
  if (liveBmuOut && nextDnoCarbon) {
    nextDnoCarbon = enrichDsoRegionsJs(
      nextDnoCarbon,
      liveBmuOut,
      staticStationsRegistry?.bmu_to_gsp || {},
      stations,
      Number(fuelMix?.summary?.total_supply_mw || 0),
      liveSolarMw,
      !preferBasePv && embeddedData?.embedded_solar_mw != null
    );
  }
  let nextGspDemand = baseLiveData.gsp_demand;
  if (liveBmuOut && gspsData && nextDnoCarbon) {
    const alloc = allocateGspDemandJs(gspsData, nextDnoCarbon);
    if (alloc) nextGspDemand = alloc;
  }
  let nextCorridorFlows = baseLiveData.corridor_flows;
  let nextEtysSiteFlows = baseLiveData.etys_site_flows;
  let nextFlopTransfers = baseLiveData.flop_transfers;
  let nextPinchPoints = baseLiveData.pinch_points;
  if (flowModelData && (liveBmuOut || res.outturn) && stations?.length && nextGspDemand) {
    const dcRes = solveDcPowerFlowJs(
      flowModelData,
      stations,
      fuelMix?.interconnectors || [],
      nextGspDemand
    );
    if (dcRes) {
      nextCorridorFlows = dcRes.corridor_flows;
      nextEtysSiteFlows = dcRes.etys_site_flows;
      nextFlopTransfers = dcRes.flop_transfers;
      nextPinchPoints = dcRes.pinch_points;
      refreshedFeeds.push("dc_power_flow");
    }
  }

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
  if (res.outturn && fuelMix?.summary?.total_supply_mw != null) {
    nextSystem.gb_demand_mw = fuelMix.summary.total_supply_mw;
  }

  // Only clear stale flags for sections that actually refreshed; preserve unrefreshed stale flags.
  const refreshedSet = new Set(refreshedFeeds);
  const clearedSections = new Set();
  if (refreshedSet.has("elexon_fuel")) clearedSections.add("fuel_mix");
  if (refreshedSet.has("elexon_freq")) clearedSections.add("frequency");
  if (refreshedSet.has("elexon_drm")) clearedSections.add("derated_margin");
  if (refreshedSet.has("elexon_price")) clearedSections.add("imbalance_price");
  if (refreshedSet.has("elexon_warnings")) clearedSections.add("warnings");
  if (refreshedSet.has("neso_embedded")) clearedSections.add("embedded");
  if (refreshedSet.has("neso_boundaries")) clearedSections.add("boundaries");
  if (refreshedSet.has("carbon_intensity")) clearedSections.add("dno_carbon");
  if (refreshedSet.has("elexon_bmus")) clearedSections.add("stations");
  if (refreshedSet.has("dc_power_flow")) {
    clearedSections.add("gsp_demand");
    clearedSections.add("corridor_flows");
  }
  const remainingStale = (baseLiveData.meta?.stale_sections || []).filter(
    (s) => !clearedSections.has(s)
  );
  const coreUpdated = refreshedSet.has("elexon_fuel") || refreshedSet.has("elexon_bmus");

  const nextBoundaries = boundariesParsed
    ? { ...(baseLiveData.boundaries || {}), ...boundariesParsed }
    : baseLiveData.boundaries;
  const computedVal = computeModelValidationJs(
    fuelMix,
    stations,
    fuelMix?.interconnectors || [],
    flowModelData,
    nextCorridorFlows,
    nextBoundaries,
    nextGspDemand
  );
  // Preserve CI boundary/bus validation metrics if flowModelData hasn't finished loading yet
  const prevVal = baseLiveData.validation || {};
  const nextValidation = flowModelData
    ? computedVal
    : {
        ...computedVal,
        bus_count: prevVal.bus_count ?? computedVal.bus_count,
        overloaded_corridors: prevVal.overloaded_corridors ?? computedVal.overloaded_corridors,
        max_load_pct: prevVal.max_load_pct ?? computedVal.max_load_pct,
        boundaries: Array.isArray(prevVal.boundaries) && prevVal.boundaries.length
          ? prevVal.boundaries
          : computedVal.boundaries,
      };

  return {
    ...baseLiveData,
    updated_utc: coreUpdated ? toIso : baseLiveData.updated_utc,
    settlement_date: coreUpdated ? settlementDate : baseLiveData.settlement_date,
    settlement_period: coreUpdated ? settlementPeriod : baseLiveData.settlement_period,
    system: nextSystem,
    fuel_mix: fuelMix,
    boundaries: nextBoundaries,
    dno_carbon: nextDnoCarbon,
    gsp_demand: nextGspDemand,
    corridor_flows: nextCorridorFlows,
    etys_site_flows: nextEtysSiteFlows,
    flop_transfers: nextFlopTransfers,
    pinch_points: nextPinchPoints,
    validation: nextValidation,
    stations,
    meta: {
      ...(baseLiveData.meta || {}),
      snapshot_updated_utc: snapshotUpdatedUtc,
      browser_live: true,
      browser_refreshed_feeds: refreshedFeeds,
      stale_sections: remainingStale,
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
  const kept = historyData.points
    .filter((p) => {
      const ms = parseIsoMs(p?.t);
      return ms !== null && ms >= cutoff;
    })
    .sort((a, b) => (parseIsoMs(a.t) || 0) - (parseIsoMs(b.t) || 0));

  // Only replace the trailing point if the last committed point is < 4 min old;
  // never delete older points so 2-min refreshes accumulate smoothly without gaps.
  const lastMs = kept.length ? parseIsoMs(kept[kept.length - 1].t) : null;
  if (lastMs !== null && Math.abs(nowMs - lastMs) < 4 * 60 * 1000) {
    kept[kept.length - 1] = pt;
  } else {
    kept.push(pt);
    kept.sort((a, b) => (parseIsoMs(a.t) || 0) - (parseIsoMs(b.t) || 0));
  }
  return {
    ...historyData,
    updated_utc: liveSnapshot.updated_utc,
    points: kept,
  };
}

/**
 * Keep Europe live state (GB zone, GB frequency, IE-SEM balance, and all *-GB borders)
 * synchronized with the browser-refreshed GB live snapshot.
 */
export function syncLiveIrelandFlow(europeLiveData, liveSnapshot) {
  if (!europeLiveData?.zones || !liveSnapshot?.fuel_mix?.interconnectors) {
    return europeLiveData;
  }
  const icToCc = {
    INTFR: "fr",
    INTIFA2: "fr",
    INTELEC: "fr",
    INTNED: "nl",
    INTNEM: "be",
    INTNSL: "no",
    INTVKL: "dk",
    INTIRL: "ie",
    INTEW: "ie",
    INTGRNL: "ie",
  };
  const gbIcByCc = {};
  for (const row of liveSnapshot.fuel_mix.interconnectors) {
    const cc = icToCc[String(row.fuel_type || "").toUpperCase()];
    if (cc) {
      gbIcByCc[cc] = toNum((gbIcByCc[cc] || 0) + Number(row.mw || 0), 1);
    }
  }

  const nextZones = { ...europeLiveData.zones };
  if (nextZones["IE-SEM"] && gbIcByCc.ie != null) {
    nextZones["IE-SEM"] = {
      ...nextZones["IE-SEM"],
      net_balance_mw: gbIcByCc.ie,
    };
  }
  if (nextZones.GB) {
    const sum = liveSnapshot.fuel_mix.summary || {};
    const sys = liveSnapshot.system || {};
    const gbp = sys.imbalance_price_gbp_mwh;
    nextZones.GB = {
      ...nextZones.GB,
      generation_mw: sum.total_generation_mw ?? nextZones.GB.generation_mw,
      load_mw: sys.gb_demand_mw ?? sum.total_supply_mw ?? nextZones.GB.load_mw,
      net_balance_mw: sum.net_interconnector_mw != null ? toNum(-sum.net_interconnector_mw, 1) : nextZones.GB.net_balance_mw,
      renewable_pct: sum.renewable_pct ?? nextZones.GB.renewable_pct,
      low_carbon_pct: sum.low_carbon_pct ?? nextZones.GB.low_carbon_pct,
      carbon_gco2_kwh: sys.national_carbon_gco2_kwh ?? nextZones.GB.carbon_gco2_kwh,
      price_gbp_mwh: gbp != null ? toNum(gbp, 2) : nextZones.GB.price_gbp_mwh,
      price_eur_mwh: gbp != null ? toNum(Number(gbp) * 1.18, 2) : nextZones.GB.price_eur_mwh,
      timestamp_utc: liveSnapshot.updated_utc || nextZones.GB.timestamp_utc,
    };
  }

  const nextBorders = { ...(europeLiveData.borders || {}) };
  for (const [cc, mw] of Object.entries(gbIcByCc)) {
    const up = cc.toUpperCase();
    if (`${up}-GB` in nextBorders) nextBorders[`${up}-GB`] = mw;
    if (`GB-${up}` in nextBorders) nextBorders[`GB-${up}`] = toNum(-mw, 1);
  }

  const nextFreqs = { ...(europeLiveData.frequencies || {}) };
  const gbHz = liveSnapshot.system?.frequency_hz;
  if (gbHz != null && nextFreqs.GB) {
    nextFreqs.GB = { ...nextFreqs.GB, hz: toNum(gbHz, 3) };
  }

  return {
    ...europeLiveData,
    frequencies: nextFreqs,
    zones: nextZones,
    borders: nextBorders,
  };
}
