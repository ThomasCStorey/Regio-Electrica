package uk.regioelectrica.app

import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import kotlin.math.abs

/**
 * Standalone keyless GB live telemetry client for the Android Home Screen Widget.
 * Talks directly to official Elexon BMRS, NESO, and Carbon Intensity APIs
 * (zero dependency on GitHub Pages).
 */
object GridApiClient {
    private const val ELEXON_BASE = "https://data.elexon.co.uk/bmrs/api/v1"
    private const val CARBON_URL = "https://api.carbonintensity.org.uk/intensity"
    private const val NESO_CKAN_BASE = "https://api.neso.energy/api/3/action"
    private const val NESO_EMBEDDED_RESOURCE_ID = "db6c038f-98af-4570-ab60-24d71ebd0ae5"
    private const val NESO_CONSTRAINTS_RESOURCE_ID = "38a18ec1-9e40-465d-93fb-301e80fd1352"
    private val LONDON_TZ = ZoneId.of("Europe/London")
    private val LOCAL_TS_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss")

    private val NESO_BOUNDARY_GROUPS = mapOf(
        "SCOTEX" to "B6",
        "SSHARN" to "B4",
        "FLOWSTH" to "B7a",
        "SEIMP" to "EC5",
        "SHETL" to "B2",
    )

    private val FUEL_COLORS = mapOf(
        "WIND" to "#22c55e",
        "SOLAR" to "#facc15",
        "NUCLEAR" to "#a855f7",
        "BIOMASS" to "#84cc16",
        "NPSHYD" to "#06b6d4",
        "PS" to "#3b82f6",
        "CCGT" to "#f97316",
        "OCGT" to "#ef4444",
        "COAL" to "#64748b",
        "OIL" to "#78716c",
        "OTHER" to "#94a3b8",
    )

    private val RENEWABLE_FUELS = setOf("WIND", "SOLAR", "NPSHYD", "BIOMASS")
    private val LOW_CARBON_FUELS = setOf("WIND", "SOLAR", "NPSHYD", "BIOMASS", "NUCLEAR")

    private fun httpGet(urlStr: String, timeoutMs: Int = 9000): String? {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                connectTimeout = timeoutMs
                readTimeout = timeoutMs
                requestMethod = "GET"
                setRequestProperty("Accept", "application/json")
                setRequestProperty("User-Agent", "RegioElectrica-Android/1.0")
            }
            if (conn.responseCode !in 200..299) return null
            BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).use { it.readText() }
        } catch (_: Exception) {
            null
        } finally {
            conn?.disconnect()
        }
    }

    private fun currentSettlement(nowUtc: Instant): Triple<String, Int, String> {
        val local = nowUtc.atZone(LONDON_TZ)
        val dateStr = local.toLocalDate().format(DateTimeFormatter.ISO_LOCAL_DATE)
        val midnightUtc = local.toLocalDate().atStartOfDay(LONDON_TZ).toInstant()
        val minsSinceMidnight = ChronoUnit.MINUTES.between(midnightUtc, nowUtc).toInt()
        val sp = ((minsSinceMidnight / 30) + 1).coerceIn(1, 50)
        val spStartUtc = midnightUtc.plus(((sp - 1) * 30).toLong(), ChronoUnit.MINUTES)
        val localTs = LOCAL_TS_FMT.format(spStartUtc.atZone(LONDON_TZ))
        return Triple(dateStr, sp, localTs)
    }

    private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

    fun fetchLiveTelemetry(previous: GridTelemetry? = null): GridTelemetry? {
        val nowUtc = Instant.now()
        val (settlementDate, settlementPeriod, localSpTs) = currentSettlement(nowUtc)
        val toIso = nowUtc.truncatedTo(ChronoUnit.SECONDS).toString()
        val frm20m = nowUtc.minus(20, ChronoUnit.MINUTES).truncatedTo(ChronoUnit.SECONDS).toString()
        val frm60m = nowUtc.minus(60, ChronoUnit.MINUTES).truncatedTo(ChronoUnit.SECONDS).toString()
        val frm6h = nowUtc.minus(6, ChronoUnit.HOURS).truncatedTo(ChronoUnit.SECONDS).toString()

        // 1. Elexon outturn/current + signed FUELINST/stream
        val outturnRaw = httpGet("$ELEXON_BASE/generation/outturn/current")
        val fuelinstRaw = httpGet(
            "$ELEXON_BASE/datasets/FUELINST/stream?publishDateTimeFrom=${enc(frm20m)}&publishDateTimeTo=${enc(toIso)}"
        )

        // 2. Elexon frequency (60-min history) + system price + LOLPDRM
        val freqRaw = httpGet(
            "$ELEXON_BASE/system/frequency?from=${enc(frm60m)}&to=${enc(toIso)}"
        )
        val priceRaw = httpGet(
            "$ELEXON_BASE/balancing/settlement/system-prices/${enc(settlementDate)}"
        )
        val drmRaw = httpGet(
            "$ELEXON_BASE/datasets/LOLPDRM?publishDateTimeFrom=${enc(frm6h)}&publishDateTimeTo=${enc(toIso)}"
        )

        // 3. Carbon Intensity API (national)
        val carbonRaw = httpGet(CARBON_URL)

        // 4. NESO embedded solar forecast + constraint boundaries (B2, B4, B6, B7a, EC5)
        val embeddedSql =
            """SELECT "SETTLEMENT_DATE","SETTLEMENT_PERIOD","EMBEDDED_SOLAR_FORECAST" """ +
                """FROM "$NESO_EMBEDDED_RESOURCE_ID" """ +
                """WHERE "SETTLEMENT_DATE" >= '$settlementDate' """ +
                """ORDER BY "SETTLEMENT_DATE" ASC, "SETTLEMENT_PERIOD" ASC LIMIT 96"""
        val embeddedRaw = httpGet("$NESO_CKAN_BASE/datastore_search_sql?sql=${enc(embeddedSql)}")

        val groupsSql = NESO_BOUNDARY_GROUPS.keys.joinToString(",") { "'$it'" }
        val boundSql =
            """SELECT "Constraint Group","Limit_MW","Flow_MW" FROM "$NESO_CONSTRAINTS_RESOURCE_ID" """ +
                """WHERE "Date_ Time GMT_BST" = '$localSpTs' AND "Constraint Group" IN ($groupsSql)"""
        val boundRaw = httpGet("$NESO_CKAN_BASE/datastore_search_sql?sql=${enc(boundSql)}")

        // Parse signed FUELINST overrides (preserves negative interconnector exports & PS pumping)
        val signedOverrides = mutableMapOf<String, Pair<String, Double>>()
        if (fuelinstRaw != null) {
            try {
                val arr = parseJsonArrayFlexible(fuelinstRaw)
                for (i in 0 until arr.length()) {
                    val rec = arr.optJSONObject(i) ?: continue
                    val ft = rec.optString("fuelType", "").uppercase()
                    val ts = rec.optString("startTime", rec.optString("publishTime", ""))
                    if (ft.isEmpty() || !rec.has("generation")) continue
                    val mw = rec.optDouble("generation", Double.NaN)
                    if (mw.isNaN()) continue
                    val prev = signedOverrides[ft]
                    if (prev == null || ts >= prev.first) {
                        signedOverrides[ft] = ts to mw
                    }
                }
            } catch (_: Exception) {
                // ignore
            }
        }

        // Parse NESO embedded solar
        var embeddedSolarMw: Double? = null
        if (embeddedRaw != null) {
            try {
                val records = JSONObject(embeddedRaw).optJSONObject("result")?.optJSONArray("records")
                if (records != null && records.length() > 0) {
                    var best: JSONObject? = null
                    var bestKey = ""
                    val targetKey = "$settlementDate|${settlementPeriod.toString().padStart(2, '0')}"
                    for (i in 0 until records.length()) {
                        val r = records.optJSONObject(i) ?: continue
                        val d = r.optString("SETTLEMENT_DATE", "").take(10)
                        val sp = r.optInt("SETTLEMENT_PERIOD", -1)
                        if (d.isEmpty() || sp < 0) continue
                        val k = "$d|${sp.toString().padStart(2, '0')}"
                        if (d == settlementDate && sp == settlementPeriod) {
                            best = r
                            break
                        }
                        if (k <= targetKey && k > bestKey) {
                            bestKey = k
                            best = r
                        }
                    }
                    val chosen = best ?: records.optJSONObject(records.length() - 1)
                    if (chosen != null && chosen.has("EMBEDDED_SOLAR_FORECAST") && !chosen.isNull("EMBEDDED_SOLAR_FORECAST")) {
                        val v = chosen.optDouble("EMBEDDED_SOLAR_FORECAST", Double.NaN)
                        if (!v.isNaN() && v >= 0.0) embeddedSolarMw = v
                    }
                }
            } catch (_: Exception) {
                // ignore
            }
        }

        // Parse NESO boundaries
        val boundaries = (previous?.boundaries ?: emptyMap()).toMutableMap()
        if (boundRaw != null) {
            try {
                val records = JSONObject(boundRaw).optJSONObject("result")?.optJSONArray("records")
                if (records != null) {
                    for (i in 0 until records.length()) {
                        val r = records.optJSONObject(i) ?: continue
                        val grp = r.optString("Constraint Group", "").trim()
                        val bid = NESO_BOUNDARY_GROUPS[grp] ?: continue
                        val fl = r.optDouble("Flow_MW", Double.NaN)
                        val lim = r.optDouble("Limit_MW", Double.NaN)
                        if (fl.isNaN() || lim.isNaN() || lim <= 0.0) continue
                        val rawPct = (abs(fl) / lim) * 100.0
                        boundaries[bid] = BoundaryState(
                            id = bid,
                            flowMw = fl,
                            limitMw = lim,
                            utilPct = rawPct.coerceAtMost(100.0),
                            isOverLimit = abs(fl) > lim + 0.5,
                        )
                    }
                }
            } catch (_: Exception) {
                // ignore
            }
        }

        // Parse fuel mix + individual interconnectors
        val genSlices = mutableListOf<FuelSlice>()
        val icFlows = mutableListOf<InterconnectorFlow>()
        var totalGenMw = 0.0
        var netIcMw = 0.0
        var renewMw = 0.0
        var lowCarbonMw = 0.0
        var pumpedStorageMw: Double? = signedOverrides["PS"]?.second
        var parsedOutturn = false

        if (outturnRaw != null) {
            try {
                val arr = parseJsonArrayFlexible(outturnRaw)
                val dataArr = if (arr.length() > 0 && arr.optJSONObject(0)?.has("data") == true) {
                    arr.optJSONObject(arr.length() - 1)?.optJSONArray("data")
                } else {
                    arr
                }
                if (dataArr != null && dataArr.length() > 0) {
                    parsedOutturn = true
                    for (i in 0 until dataArr.length()) {
                        val row = dataArr.optJSONObject(i) ?: continue
                        val ft = row.optString("fuelType", "").uppercase()
                        if (ft.isEmpty()) continue
                        val rawMw = when {
                            row.has("currentUsage") && !row.isNull("currentUsage") ->
                                row.optDouble("currentUsage", 0.0)
                            row.has("generation") && !row.isNull("generation") ->
                                row.optDouble("generation", 0.0)
                            else -> 0.0
                        }
                        val mw = signedOverrides[ft]?.second ?: rawMw
                        if (ft == "PS" && pumpedStorageMw == null) {
                            pumpedStorageMw = mw
                        }
                        if (ft.startsWith("INT")) {
                            netIcMw += mw
                            icFlows.add(InterconnectorFlow(ft, mw))
                        } else {
                            if (mw > 0.5) {
                                totalGenMw += mw
                                if (ft in RENEWABLE_FUELS) renewMw += mw
                                if (ft in LOW_CARBON_FUELS) lowCarbonMw += mw
                                genSlices.add(
                                    FuelSlice(
                                        fuelType = ft,
                                        mw = mw,
                                        colorHex = FUEL_COLORS[ft] ?: "#94a3b8",
                                    )
                                )
                            }
                        }
                    }
                    if (embeddedSolarMw != null && embeddedSolarMw > 0.5) {
                        totalGenMw += embeddedSolarMw
                        renewMw += embeddedSolarMw
                        lowCarbonMw += embeddedSolarMw
                        genSlices.add(
                            FuelSlice(
                                fuelType = "SOLAR",
                                mw = embeddedSolarMw,
                                colorHex = FUEL_COLORS["SOLAR"] ?: "#facc15",
                            )
                        )
                    }
                }
            } catch (_: Exception) {
                // ignore
            }
        }

        // Parse frequency (latest reading + 60-minute chronological trace downsampled to ~60 pts)
        var freqHz: Double? = previous?.frequencyHz
        var freqTrace: List<Double> = previous?.frequencyTrace ?: emptyList()
        if (freqRaw != null) {
            try {
                val arr = parseJsonArrayFlexible(freqRaw)
                val pts = ArrayList<Pair<String, Double>>(arr.length())
                for (i in 0 until arr.length()) {
                    val r = arr.optJSONObject(i) ?: continue
                    val ts = r.optString("measurementTime", "")
                    val hz = r.optDouble("frequency", Double.NaN)
                    if (!hz.isNaN() && hz in 48.0..52.0 && ts.isNotEmpty()) {
                        pts.add(ts to hz)
                    }
                }
                if (pts.isNotEmpty()) {
                    pts.sortBy { it.first }
                    freqHz = pts.last().second
                    val targetPts = 60
                    freqTrace = if (pts.size <= targetPts) {
                        pts.map { it.second }
                    } else {
                        val step = (pts.size - 1).toDouble() / (targetPts - 1).toDouble()
                        (0 until targetPts).map { idx ->
                            val pos = (idx * step).toInt().coerceIn(0, pts.lastIndex)
                            pts[pos].second
                        }
                    }
                }
            } catch (_: Exception) {
                // ignore
            }
        }

        // Parse latest imbalance price
        var priceGbp: Double? = previous?.imbalancePriceGbpMwh
        if (priceRaw != null) {
            try {
                val arr = parseJsonArrayFlexible(priceRaw)
                var bestSp = -1
                for (i in 0 until arr.length()) {
                    val r = arr.optJSONObject(i) ?: continue
                    val sp = r.optInt("settlementPeriod", -1)
                    val p = r.optDouble("systemSellPrice", r.optDouble("systemBuyPrice", Double.NaN))
                    if (!p.isNaN() && sp >= bestSp) {
                        bestSp = sp
                        priceGbp = p
                    }
                }
            } catch (_: Exception) {
                // ignore
            }
        }

        // Parse NESO/Elexon De-rated Reserve Margin (LOLPDRM)
        var deratedMarginMw: Double? = previous?.deratedMarginMw
        if (drmRaw != null) {
            try {
                val arr = parseJsonArrayFlexible(drmRaw)
                var bestTargetKey = "9999-99-99|99"
                var bestPub = ""
                var chosenDrm: Double? = null
                var fallbackPub = ""
                var fallbackDrm: Double? = null
                val targetKey = "$settlementDate|${settlementPeriod.toString().padStart(2, '0')}"
                for (i in 0 until arr.length()) {
                    val r = arr.optJSONObject(i) ?: continue
                    if (!r.has("deratedMargin") || r.isNull("deratedMargin")) continue
                    val drm = r.optDouble("deratedMargin", Double.NaN)
                    if (drm.isNaN()) continue
                    val sd = r.optString("settlementDate", "").take(10)
                    val sp = r.optInt("settlementPeriod", -1)
                    val pub = r.optString("publishTime", "")
                    if (pub >= fallbackPub) {
                        fallbackPub = pub
                        fallbackDrm = drm
                    }
                    if (sd.isNotEmpty() && sp > 0) {
                        val k = "$sd|${sp.toString().padStart(2, '0')}"
                        if (k >= targetKey) {
                            if (k < bestTargetKey || (k == bestTargetKey && pub >= bestPub)) {
                                bestTargetKey = k
                                bestPub = pub
                                chosenDrm = drm
                            }
                        }
                    }
                }
                if (chosenDrm != null) {
                    deratedMarginMw = chosenDrm
                } else if (fallbackDrm != null) {
                    deratedMarginMw = fallbackDrm
                }
            } catch (_: Exception) {
                // ignore
            }
        }

        // Parse national carbon intensity
        var carbonVal: Double? = previous?.carbonGco2Kwh
        var carbonIdx: String = previous?.carbonIndex ?: ""
        if (carbonRaw != null) {
            try {
                val dataArr = JSONObject(carbonRaw).optJSONArray("data")
                val entry = if (dataArr != null && dataArr.length() > 0) dataArr.optJSONObject(0) else null
                val inten = entry?.optJSONObject("intensity")
                if (inten != null) {
                    val actual = if (!inten.isNull("actual")) inten.optDouble("actual", Double.NaN) else Double.NaN
                    val forecast = if (!inten.isNull("forecast")) inten.optDouble("forecast", Double.NaN) else Double.NaN
                    val chosen = if (!actual.isNaN()) actual else forecast
                    if (!chosen.isNaN()) carbonVal = chosen
                    val idx = inten.optString("index", "")
                    if (idx.isNotEmpty()) carbonIdx = idx
                }
            } catch (_: Exception) {
                // ignore
            }
        }

        if (!parsedOutturn && freqHz == null && carbonVal == null) {
            return null
        }

        val finalSupplyMw = if (parsedOutturn) totalGenMw + netIcMw else (previous?.totalSupplyMw ?: 0.0)
        val finalGenMw = if (parsedOutturn) totalGenMw else (previous?.totalGenerationMw ?: 0.0)
        val finalNetIc = if (parsedOutturn) netIcMw else (previous?.netInterconnectorMw ?: 0.0)
        val finalSlices = if (parsedOutturn) genSlices.sortedByDescending { it.mw } else (previous?.generation ?: emptyList())
        val finalIcs = if (parsedOutturn) icFlows else (previous?.interconnectors ?: emptyList())
        val denom = if (finalGenMw > 10.0) finalGenMw else 1.0
        val finalRenewPct = if (parsedOutturn) (renewMw / denom) * 100.0 else previous?.renewablePct
        val finalLowCarbonPct = if (parsedOutturn) (lowCarbonMw / denom) * 100.0 else previous?.lowCarbonPct

        return GridTelemetry(
            updatedUtc = toIso,
            totalSupplyMw = finalSupplyMw,
            totalGenerationMw = finalGenMw,
            netInterconnectorMw = finalNetIc,
            renewablePct = finalRenewPct,
            lowCarbonPct = finalLowCarbonPct,
            frequencyHz = freqHz,
            carbonGco2Kwh = carbonVal,
            carbonIndex = carbonIdx,
            imbalancePriceGbpMwh = priceGbp,
            deratedMarginMw = deratedMarginMw,
            pumpedStorageMw = pumpedStorageMw ?: previous?.pumpedStorageMw,
            frequencyTrace = freqTrace,
            generation = finalSlices,
            interconnectors = finalIcs,
            boundaries = boundaries,
            topStations = previous?.topStations ?: emptyList(),
        )
    }

    private fun parseJsonArrayFlexible(raw: String): JSONArray {
        val trimmed = raw.trim()
        if (trimmed.startsWith("[")) return JSONArray(trimmed)
        val obj = JSONObject(trimmed)
        return obj.optJSONArray("data") ?: JSONArray()
    }
}
