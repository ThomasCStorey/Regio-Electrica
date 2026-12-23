package uk.regioelectrica.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.roundToLong

/**
 * 100% standalone native Android live European electricity telemetry client.
 *
 * Runs over Android's native HttpURLConnection (unaffected by WebView CORS restrictions)
 * so the Europe view works completely standalone without relying on GitHub Pages.
 *
 * Keyless open-data sources:
 *  - Fraunhofer ISE Energy-Charts (CC BY 4.0): /price, /public_power, /cbpf
 *  - netzfrequenz.info: Continental Europe synchronous frequency (Hz)
 *  - Statnett: Nordic synchronous frequency (Hz)
 *  - EirGrid Smart Grid Dashboard: All-Island Ireland frequency (best-effort)
 *  - Local cached GB live.json: GB zone, GB frequency, and exact GB<->EU interconnector flows
 */
object EuropeApiClient {

    private const val EC_BASE = "https://api.energy-charts.info"
    private const val NETZFREQ_URL = "https://www.netzfrequenz.info/json/act.json"
    private const val STATNETT_FREQ_URL = "https://driftsdata.statnett.no/restapi/Frequency/BySecond"
    private const val CACHE_FILENAME = "europe_live_cache.json"
    private const val USER_AGENT = "RegioElectrica/1.0 (Android; +https://github.com)"

    private val CBPF_NAME_TO_CC = mapOf(
        "Austria" to "at",
        "Belgium" to "be",
        "Bulgaria" to "bg",
        "Croatia" to "hr",
        "Czech Republic" to "cz",
        "Czechia" to "cz",
        "Denmark" to "dk",
        "Estonia" to "ee",
        "Finland" to "fi",
        "France" to "fr",
        "Germany" to "de",
        "Greece" to "gr",
        "Hungary" to "hu",
        "Ireland" to "ie",
        "Italy" to "it",
        "Latvia" to "lv",
        "Lithuania" to "lt",
        "Luxembourg" to "de",
        "Malta" to "mt",
        "Montenegro" to "me",
        "Netherlands" to "nl",
        "Norway" to "no",
        "Poland" to "pl",
        "Portugal" to "pt",
        "Romania" to "ro",
        "Serbia" to "rs",
        "Slovakia" to "sk",
        "Slovenia" to "si",
        "Spain" to "es",
        "Sweden" to "se",
        "Switzerland" to "ch",
        "United Kingdom" to "gb",
        "Great Britain" to "gb",
    )

    private val CORE_COUNTRIES = listOf(
        "de", "fr", "es", "it", "pl", "nl", "be", "no", "se", "dk", "ch", "at", "fi", "pt", "ie"
    )
    private val EXTRA_COUNTRIES = listOf(
        "cz", "hu", "ro", "bg", "gr", "sk", "si", "hr", "rs", "lt", "lv", "ee", "cy"
    )
    private val CORE_CBPF_HUBS = listOf("de", "fr", "no", "se", "nl", "ch", "it", "es", "pl", "at")
    private val EXTRA_CBPF_HUBS = listOf("be", "dk", "fi", "cz", "hu", "ro", "bg", "lt", "ee", "si", "hr", "pt")

    private val CORE_PRICE_BZNS = setOf(
        "DE-LU", "FR", "ES", "PT", "NL", "BE", "AT", "CH", "PL", "DK1", "DK2",
        "NO1", "NO2", "SE3", "SE4", "FI", "IT-North", "IT-South", "CZ"
    )

    private val EC_NON_GEN_NAMES = setOf(
        "load",
        "residual load",
        "cross border electricity trading",
        "renewable share of load",
        "renewable share of generation",
        "hydro pumped storage consumption",
    )

    private val CARBON_FACTORS = mapOf(
        "NUCLEAR" to 12.0,
        "WIND" to 11.0,
        "SOLAR" to 45.0,
        "HYDRO" to 24.0,
        "GEOTHERMAL" to 38.0,
        "BIOMASS" to 230.0,
        "GAS" to 490.0,
        "OIL" to 650.0,
        "COAL" to 820.0,
        "LIGNITE" to 1050.0,
        "STORAGE" to 150.0,
        "OTHER" to 350.0,
    )

    private val RENEWABLE_BUCKETS = setOf("WIND", "SOLAR", "HYDRO", "GEOTHERMAL", "BIOMASS")
    private val LOW_CARBON_BUCKETS = RENEWABLE_BUCKETS + "NUCLEAR"

    private data class ZoneMeta(
        val zoneId: String,
        val countryCode: String,
        val name: String,
        val syncArea: String,
    )

    private data class BorderMeta(
        val id: String,
        val fromCc: String,
        val toCc: String,
    )

    private val inFlight = AtomicBoolean(false)

    fun loadCachedEuropeJson(context: Context): String? {
        return try {
            val f = File(context.filesDir, CACHE_FILENAME)
            if (f.exists() && f.length() > 100) f.readText(Charsets.UTF_8) else null
        } catch (_: Exception) {
            null
        }
    }

    private fun saveCachedEuropeJson(context: Context, json: String) {
        try {
            val target = File(context.filesDir, CACHE_FILENAME)
            val tmp = File(context.filesDir, "$CACHE_FILENAME.tmp")
            tmp.writeText(json, Charsets.UTF_8)
            if (!tmp.renameTo(target)) {
                target.writeText(json, Charsets.UTF_8)
                tmp.delete()
            }
        } catch (_: Exception) {
            // ignore disk cache errors
        }
    }

    fun fetchLive(
        context: Context,
        onUpdate: (String) -> Unit,
    ) {
        if (!inFlight.compareAndSet(false, true)) return
        try {
            val appCtx = context.applicationContext
            val zonesMeta = loadZoneMeta(appCtx)
            val bordersMeta = loadBorderMeta(appCtx)
            if (zonesMeta.isEmpty()) return

            val prevJsonStr = loadCachedEuropeJson(appCtx)
            val prevEu = try {
                if (prevJsonStr != null) JSONObject(prevJsonStr) else JSONObject()
            } catch (_: Exception) {
                JSONObject()
            }
            val gbLive = try {
                val gbStr = GridTelemetryStore.loadCachedLiveJson(appCtx)
                if (!gbStr.isNullOrBlank()) JSONObject(gbStr) else null
            } catch (_: Exception) {
                null
            }

            val nowInstant = Instant.now()
            val nowTs = nowInstant.epochSecond

            // Seed mutable state from cached snapshot so partial refreshes never blank Europe
            val frequencies = JSONObject()
            prevEu.optJSONObject("frequencies")?.let { pf ->
                for (k in pf.keys()) frequencies.put(k, pf.optJSONObject(k))
            }
            val countries = HashMap<String, JSONObject>()
            prevEu.optJSONObject("countries")?.let { pc ->
                for (k in pc.keys()) pc.optJSONObject(k)?.let { countries[k] = it }
            }
            val prices = HashMap<String, JSONObject>()
            prevEu.optJSONObject("zones")?.let { pz ->
                for (zid in pz.keys()) {
                    val zObj = pz.optJSONObject(zid) ?: continue
                    if (!zObj.isNull("price_eur_mwh")) {
                        prices[zid] = JSONObject().apply {
                            put("eur_mwh", zObj.optDouble("price_eur_mwh"))
                            if (!zObj.isNull("price_gbp_mwh")) put("gbp_mwh", zObj.optDouble("price_gbp_mwh"))
                            put("timestamp_utc", zObj.optString("price_utc", ""))
                            put("is_imbalance_price", zObj.optBoolean("is_imbalance_price", false))
                        }
                    }
                }
            }
            val prevBorders = HashMap<String, Double>()
            prevEu.optJSONObject("borders")?.let { pb ->
                for (bid in pb.keys()) {
                    val v = pb.optDouble(bid, Double.NaN)
                    if (!v.isNaN()) prevBorders[bid] = v
                }
            }
            val cbpfByCc = HashMap<String, Map<String, Double>>()

            // 1. Live synchronous grid frequencies (fast parallel)
            val liveFreqs = fetchSyncFrequencies(gbLive)
            for (k in liveFreqs.keys()) {
                frequencies.put(k, liveFreqs.getJSONObject(k))
            }

            // Always fold fresh GB data from local live.json immediately
            foldGbData(gbLive, countries, prices)

            // Rate-limit guard for Energy-Charts across polite worker pool
            val consecutiveErrors = AtomicInteger(0)
            val circuitOpen = AtomicBoolean(false)
            val deadlineMs = System.currentTimeMillis() + 55_000L

            fun safeEcGet(path: String): JSONObject? {
                if (circuitOpen.get() || System.currentTimeMillis() >= deadlineMs) {
                    circuitOpen.set(true)
                    return null
                }
                try {
                    Thread.sleep(110L)
                } catch (_: InterruptedException) {
                    return null
                }
                val resp = httpGetWithCode("$EC_BASE$path", timeoutMs = 10_000)
                if (resp == null) {
                    if (consecutiveErrors.incrementAndGet() >= 7) circuitOpen.set(true)
                    return null
                }
                val (code, body) = resp
                if (code == 200 && body != null) {
                    consecutiveErrors.set(0)
                    return try {
                        JSONObject(body)
                    } catch (_: Exception) {
                        null
                    }
                }
                if (code == 429 || code >= 500) {
                    if (consecutiveErrors.incrementAndGet() >= 6) circuitOpen.set(true)
                }
                return null
            }

            val allPriceBzns = zonesMeta.keys.filter { it !in setOf("GB", "IE-SEM", "CY", "MT") }
            val coreBzns = allPriceBzns.filter { it in CORE_PRICE_BZNS }
            val extraBzns = allPriceBzns.filter { it !in CORE_PRICE_BZNS }

            val pool = Executors.newFixedThreadPool(3)
            try {
                // --- PASS 1: Fast core Western/Central/Nordic Europe (~4–7s) ---
                val p1Prices = coreBzns.map { bzn ->
                    pool.submit(Callable {
                        val enc = URLEncoder.encode(bzn, "UTF-8")
                        val raw = safeEcGet("/price?bzn=$enc")
                        bzn to (raw?.let { parseEcPrice(it, nowTs) })
                    })
                }
                val p1Power = CORE_COUNTRIES.map { cc ->
                    pool.submit(Callable {
                        val raw = safeEcGet("/public_power?country=$cc")
                        cc to (raw?.let { parseEcPublicPower(it, nowTs) })
                    })
                }
                val p1Cbpf = CORE_CBPF_HUBS.map { cc ->
                    pool.submit(Callable {
                        val raw = safeEcGet("/cbpf?country=$cc")
                        cc to (raw?.let { parseEcCbpf(cc, it, nowTs) } ?: emptyMap())
                    })
                }

                for (f in p1Prices) {
                    val (bzn, parsed) = try { f.get() } catch (_: Exception) { continue }
                    if (parsed != null) prices[bzn] = parsed
                }
                for (f in p1Power) {
                    val (cc, parsed) = try { f.get() } catch (_: Exception) { continue }
                    if (parsed != null) countries[cc] = parsed
                }
                for (f in p1Cbpf) {
                    val (cc, map) = try { f.get() } catch (_: Exception) { continue }
                    if (map.isNotEmpty()) cbpfByCc[cc] = map
                }

                // Emit immediate Pass-1 snapshot so the Europe map & panel light up fast!
                val snap1 = assemblePayload(
                    nowInstant, frequencies, zonesMeta, bordersMeta, countries, prices, cbpfByCc, prevBorders, gbLive
                )
                saveCachedEuropeJson(appCtx, snap1)
                onUpdate(snap1)

                // --- PASS 2: Remaining European bidding zones, countries, and borders ---
                if (!circuitOpen.get() && System.currentTimeMillis() < deadlineMs - 5_000L) {
                    val p2Prices = extraBzns.map { bzn ->
                        pool.submit(Callable {
                            val enc = URLEncoder.encode(bzn, "UTF-8")
                            val raw = safeEcGet("/price?bzn=$enc")
                            bzn to (raw?.let { parseEcPrice(it, nowTs) })
                        })
                    }
                    val p2Power = EXTRA_COUNTRIES.map { cc ->
                        pool.submit(Callable {
                            val raw = safeEcGet("/public_power?country=$cc")
                            cc to (raw?.let { parseEcPublicPower(it, nowTs) })
                        })
                    }
                    val p2Cbpf = EXTRA_CBPF_HUBS.map { cc ->
                        pool.submit(Callable {
                            val raw = safeEcGet("/cbpf?country=$cc")
                            cc to (raw?.let { parseEcCbpf(cc, it, nowTs) } ?: emptyMap())
                        })
                    }

                    var anyNew = false
                    for (f in p2Prices) {
                        val (bzn, parsed) = try { f.get() } catch (_: Exception) { continue }
                        if (parsed != null) {
                            prices[bzn] = parsed
                            anyNew = true
                        }
                    }
                    for (f in p2Power) {
                        val (cc, parsed) = try { f.get() } catch (_: Exception) { continue }
                        if (parsed != null) {
                            countries[cc] = parsed
                            anyNew = true
                        }
                    }
                    for (f in p2Cbpf) {
                        val (cc, map) = try { f.get() } catch (_: Exception) { continue }
                        if (map.isNotEmpty()) {
                            cbpfByCc[cc] = map
                            anyNew = true
                        }
                    }

                    if (anyNew) {
                        val snap2 = assemblePayload(
                            Instant.now(), frequencies, zonesMeta, bordersMeta, countries, prices, cbpfByCc, prevBorders, gbLive
                        )
                        saveCachedEuropeJson(appCtx, snap2)
                        onUpdate(snap2)
                    }
                }
            } finally {
                pool.shutdownNow()
            }
        } catch (_: Exception) {
            // Keep cached snapshot on unexpected errors
        } finally {
            inFlight.set(false)
        }
    }

    private fun loadZoneMeta(context: Context): LinkedHashMap<String, ZoneMeta> {
        val out = LinkedHashMap<String, ZoneMeta>()
        try {
            val txt = context.assets.open("www/static/europe_zones.geojson").bufferedReader().use { it.readText() }
            val feats = JSONObject(txt).optJSONArray("features") ?: return out
            for (i in 0 until feats.length()) {
                val p = feats.optJSONObject(i)?.optJSONObject("properties") ?: continue
                val zid = p.optString("zone_id", "").trim()
                if (zid.isEmpty()) continue
                out[zid] = ZoneMeta(
                    zoneId = zid,
                    countryCode = p.optString("country_code", "").trim().lowercase(Locale.UK),
                    name = p.optString("name", zid),
                    syncArea = p.optString("sync_area", "Continental Europe"),
                )
            }
        } catch (_: Exception) {
            // ignore
        }
        return out
    }

    private fun loadBorderMeta(context: Context): List<BorderMeta> {
        val out = ArrayList<BorderMeta>()
        try {
            val txt = context.assets.open("www/static/europe_borders.geojson").bufferedReader().use { it.readText() }
            val feats = JSONObject(txt).optJSONArray("features") ?: return out
            for (i in 0 until feats.length()) {
                val p = feats.optJSONObject(i)?.optJSONObject("properties") ?: continue
                val id = p.optString("id", "").trim()
                val fromCc = p.optString("from_cc", "").trim().lowercase(Locale.UK)
                val toCc = p.optString("to_cc", "").trim().lowercase(Locale.UK)
                if (id.isNotEmpty() && fromCc.isNotEmpty() && toCc.isNotEmpty()) {
                    out.add(BorderMeta(id, fromCc, toCc))
                }
            }
        } catch (_: Exception) {
            // ignore
        }
        return out
    }

    private fun fetchSyncFrequencies(gbLive: JSONObject?): JSONObject {
        val freqs = JSONObject()
        val pool = Executors.newFixedThreadPool(3)
        try {
            val fCe = pool.submit(Callable {
                val res = httpGetWithCode(NETZFREQ_URL, timeoutMs = 6000)
                val body = res?.second?.trim() ?: return@Callable null
                val hz = body.toDoubleOrNull()
                if (hz != null && hz in 48.0..52.0) round3(hz) else null
            })
            val fNo = pool.submit(Callable {
                val res = httpGetWithCode(STATNETT_FREQ_URL, timeoutMs = 6000)
                val body = res?.second ?: return@Callable null
                val meas = JSONObject(body).optJSONArray("Measurements") ?: return@Callable null
                if (meas.length() == 0) return@Callable null
                val hz = meas.optDouble(meas.length() - 1, Double.NaN)
                if (!hz.isNaN() && hz in 48.0..52.0) round3(hz) else null
            })
            val fIe = pool.submit(Callable {
                try {
                    val dublin = ZonedDateTime.now(ZoneId.of("Europe/Dublin"))
                    val months = arrayOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
                    val today = String.format(Locale.UK, "%02d-%s-%d", dublin.dayOfMonth, months[dublin.monthValue - 1], dublin.year)
                    val ieUrl = "https://www.smartgriddashboard.com/DashboardService.svc/data?area=frequency&region=ROI&datefrom=$today+00%3A00&dateto=$today+23%3A59"
                    val res = httpGetWithCode(ieUrl, timeoutMs = 5000, referer = "https://www.smartgriddashboard.com/")
                    val body = res?.second ?: return@Callable null
                    val rows = JSONObject(body).optJSONArray("Rows") ?: return@Callable null
                    for (i in rows.length() - 1 downTo 0) {
                        val v = rows.optJSONObject(i)?.optDouble("Value", Double.NaN) ?: Double.NaN
                        if (!v.isNaN() && v in 48.0..52.0) return@Callable round3(v)
                    }
                    null
                } catch (_: Exception) {
                    null
                }
            })

            try { fCe.get() } catch (_: Exception) { null }?.let { hz ->
                freqs.put("CE", JSONObject().apply {
                    put("name", "Continental Europe")
                    put("short", "Cont. EU")
                    put("hz", hz)
                    put("source", "netzfrequenz.info")
                })
            }
            try { fNo.get() } catch (_: Exception) { null }?.let { hz ->
                freqs.put("Nordic", JSONObject().apply {
                    put("name", "Nordic Grid")
                    put("short", "Nordic")
                    put("hz", hz)
                    put("source", "Statnett")
                })
            }
            try { fIe.get() } catch (_: Exception) { null }?.let { hz ->
                freqs.put("IE", JSONObject().apply {
                    put("name", "All-Island Ireland")
                    put("short", "Ireland")
                    put("hz", hz)
                    put("source", "EirGrid")
                })
            }
        } finally {
            pool.shutdownNow()
        }

        val gbHz = gbLive?.optJSONObject("system")?.optDouble("frequency_hz", Double.NaN) ?: Double.NaN
        if (!gbHz.isNaN() && gbHz in 48.0..52.0) {
            freqs.put("GB", JSONObject().apply {
                put("name", "Great Britain")
                put("short", "GB")
                put("hz", round3(gbHz))
                put("source", "Elexon BMRS")
            })
        }
        return freqs
    }

    private fun classifyEcFuel(rawName: String): String? {
        val low = rawName.trim().lowercase(Locale.UK)
        if (low.isEmpty() || low in EC_NON_GEN_NAMES) return null
        if ("consumption" in low || "share of" in low || low == "load" || "residual" in low) return null
        return when {
            "nuclear" in low -> "NUCLEAR"
            "wind" in low -> "WIND"
            "solar" in low -> "SOLAR"
            "pumped storage" in low -> "STORAGE"
            "hydro" in low || "marine" in low -> "HYDRO"
            "geothermal" in low -> "GEOTHERMAL"
            "biomass" in low -> "BIOMASS"
            "lignite" in low || "brown coal" in low || "peat" in low -> "LIGNITE"
            "coal" in low -> "COAL"
            "gas" in low -> "GAS"
            "oil" in low || "shale" in low -> "OIL"
            else -> "OTHER"
        }
    }

    private fun parseEcPrice(payload: JSONObject, nowTs: Long): JSONObject? {
        val tsArr = payload.optJSONArray("unix_seconds") ?: return null
        val prArr = payload.optJSONArray("price") ?: return null
        var bestIdx = -1
        for (i in 0 until minOf(tsArr.length(), prArr.length())) {
            if (prArr.isNull(i)) continue
            val t = tsArr.optLong(i, 0L)
            if (t <= nowTs) {
                bestIdx = i
            } else if (bestIdx < 0) {
                bestIdx = i
                break
            }
        }
        if (bestIdx < 0) return null
        val price = round2(prArr.optDouble(bestIdx, Double.NaN).takeIf { !it.isNaN() } ?: return null)
        val iso = DateTimeFormatter.ISO_INSTANT.format(Instant.ofEpochSecond(tsArr.optLong(bestIdx)))
        return JSONObject().apply {
            put("eur_mwh", price)
            put("timestamp_utc", iso)
            put("is_imbalance_price", false)
        }
    }

    private fun parseEcPublicPower(payload: JSONObject, nowTs: Long): JSONObject? {
        val tsArr = payload.optJSONArray("unix_seconds") ?: return null
        val prodTypes = payload.optJSONArray("production_types") ?: return null
        if (tsArr.length() == 0 || prodTypes.length() == 0) return null

        var startIdx = 0
        for (i in 0 until tsArr.length()) {
            if (tsArr.optLong(i, 0L) <= nowTs) startIdx = i
        }
        var chosenIdx = -1
        for (idx in startIdx downTo maxOf(0, startIdx - 24)) {
            var genSum = 0.0
            for (p in 0 until prodTypes.length()) {
                val pt = prodTypes.optJSONObject(p) ?: continue
                if (classifyEcFuel(pt.optString("name", "")) == null) continue
                val arr = pt.optJSONArray("data") ?: continue
                if (idx < arr.length() && !arr.isNull(idx)) {
                    val v = arr.optDouble(idx, 0.0)
                    if (v > 0.0) genSum += v
                }
            }
            if (genSum > 10.0) {
                chosenIdx = idx
                break
            }
        }
        if (chosenIdx < 0) return null

        val buckets = HashMap<String, Double>()
        var loadMw: Double? = null
        var netTradeMw: Double? = null
        var pumpingMw = 0.0

        for (p in 0 until prodTypes.length()) {
            val pt = prodTypes.optJSONObject(p) ?: continue
            val rawName = pt.optString("name", "")
            val arr = pt.optJSONArray("data") ?: continue
            if (chosenIdx >= arr.length() || arr.isNull(chosenIdx)) continue
            val v = arr.optDouble(chosenIdx, Double.NaN)
            if (v.isNaN()) continue
            val low = rawName.trim().lowercase(Locale.UK)
            when (low) {
                "load" -> loadMw = round1(v)
                "cross border electricity trading" -> netTradeMw = round1(v)
                "hydro pumped storage consumption" -> pumpingMw = round1(-abs(v))
                else -> {
                    val bucket = classifyEcFuel(rawName)
                    if (bucket != null && v > 0.0) {
                        buckets[bucket] = round1((buckets[bucket] ?: 0.0) + v)
                    }
                }
            }
        }

        val totalGen = round1(buckets.values.sum())
        if (totalGen <= 0.0) return null

        val renMw = round1(buckets.filterKeys { it in RENEWABLE_BUCKETS }.values.sum())
        val lcMw = round1(buckets.filterKeys { it in LOW_CARBON_BUCKETS }.values.sum())
        val co2Weighted = buckets.entries.sumOf { (k, v) -> v * (CARBON_FACTORS[k] ?: 350.0) }
        val carbonG = (co2Weighted / totalGen).roundToInt()

        val effNetTrade = netTradeMw ?: loadMw?.let { round1(it - totalGen) }
        val netBalance = when {
            effNetTrade != null -> round1(-effNetTrade)
            loadMw != null -> round1(totalGen - loadMw)
            else -> 0.0
        }
        val inferredLoad = loadMw ?: round1(maxOf(0.0, totalGen - netBalance))

        val fuelsArr = JSONArray()
        for ((k, v) in buckets.entries.sortedByDescending { it.value }) {
            if (v <= 0.5) continue
            fuelsArr.put(JSONObject().apply {
                put("fuel", k)
                put("mw", round1(v))
                put("pct", round1((v / totalGen) * 100.0))
            })
        }

        val iso = DateTimeFormatter.ISO_INSTANT.format(Instant.ofEpochSecond(tsArr.optLong(chosenIdx)))
        return JSONObject().apply {
            put("timestamp_utc", iso)
            put("generation_mw", totalGen)
            put("load_mw", inferredLoad)
            put("net_balance_mw", netBalance)
            put("pumping_mw", pumpingMw)
            put("renewable_mw", renMw)
            put("renewable_pct", round1((renMw / totalGen) * 100.0))
            put("low_carbon_mw", lcMw)
            put("low_carbon_pct", round1((lcMw / totalGen) * 100.0))
            put("carbon_gco2_kwh", carbonG)
            put("fuels", fuelsArr)
        }
    }

    private fun parseEcCbpf(countryCc: String, payload: JSONObject, nowTs: Long): Map<String, Double> {
        val tsArr = payload.optJSONArray("unix_seconds") ?: return emptyMap()
        val countriesArr = payload.optJSONArray("countries") ?: return emptyMap()
        if (tsArr.length() == 0 || countriesArr.length() == 0) return emptyMap()

        var startIdx = 0
        for (i in 0 until tsArr.length()) {
            if (tsArr.optLong(i, 0L) <= nowTs) startIdx = i
        }
        var bestIdx = startIdx
        var bestScore = -1
        for (idx in startIdx downTo maxOf(0, startIdx - 16)) {
            var nonzero = 0
            for (c in 0 until countriesArr.length()) {
                val cObj = countriesArr.optJSONObject(c) ?: continue
                if (cObj.optString("name", "").equals("sum", ignoreCase = true)) continue
                val arr = cObj.optJSONArray("data") ?: continue
                if (idx < arr.length() && !arr.isNull(idx) && abs(arr.optDouble(idx, 0.0)) > 0.002) {
                    nonzero++
                }
            }
            if (nonzero > bestScore) {
                bestScore = nonzero
                bestIdx = idx
            }
            if (nonzero >= maxOf(1, countriesArr.length() - 2)) break
        }

        val out = HashMap<String, Double>()
        for (c in 0 until countriesArr.length()) {
            val cObj = countriesArr.optJSONObject(c) ?: continue
            val name = cObj.optString("name", "").trim()
            if (name.equals("sum", ignoreCase = true)) continue
            val nbCc = CBPF_NAME_TO_CC[name] ?: continue
            if (nbCc == countryCc) continue
            val arr = cObj.optJSONArray("data") ?: continue
            if (bestIdx < arr.length() && !arr.isNull(bestIdx)) {
                val mw = round1(arr.optDouble(bestIdx, 0.0) * 1000.0)
                out[nbCc] = round1((out[nbCc] ?: 0.0) + mw)
            }
        }
        return out
    }

    private fun foldGbData(
        gbLive: JSONObject?,
        countries: MutableMap<String, JSONObject>,
        prices: MutableMap<String, JSONObject>,
    ) {
        if (gbLive == null) return
        val fm = gbLive.optJSONObject("fuel_mix") ?: return
        val summary = fm.optJSONObject("summary") ?: JSONObject()
        val sys = gbLive.optJSONObject("system") ?: JSONObject()
        val genRows = fm.optJSONArray("generation") ?: JSONArray()

        val buckets = HashMap<String, Double>()
        var pumpingMw = 0.0
        for (i in 0 until genRows.length()) {
            val row = genRows.optJSONObject(i) ?: continue
            val ft = row.optString("fuel_type", "").uppercase(Locale.UK)
            val mw = row.optDouble("mw", 0.0)
            if (mw < 0.0) {
                if (ft in setOf("PS", "BESS", "BATTERY")) pumpingMw += abs(mw)
                continue
            }
            if (mw == 0.0) continue
            val b = when (ft) {
                "CCGT", "OCGT" -> "GAS"
                "NPSHYD" -> "HYDRO"
                "PS", "BESS", "BATTERY" -> "STORAGE"
                "WIND", "SOLAR", "NUCLEAR", "BIOMASS", "COAL", "OIL" -> ft
                else -> "OTHER"
            }
            buckets[b] = round1((buckets[b] ?: 0.0) + mw)
        }
        val totalGen = round1(buckets.values.sum()).takeIf { it > 0.0 } ?: 1.0
        val fuelsArr = JSONArray()
        for ((k, v) in buckets.entries.sortedByDescending { it.value }) {
            fuelsArr.put(JSONObject().apply {
                put("fuel", k)
                put("mw", round1(v))
                put("pct", round1((v / totalGen) * 100.0))
            })
        }
        val netIc = summary.optDouble("net_interconnector_mw", 0.0)
        val genTotal = summary.optDouble("total_generation_mw", totalGen)
        val loadTotal = sys.optDouble("gb_demand_mw", summary.optDouble("total_supply_mw", totalGen))
        val carbonVal = sys.optDouble("national_carbon_gco2_kwh", Double.NaN)

        countries["gb"] = JSONObject().apply {
            put("timestamp_utc", gbLive.optString("updated_utc", ""))
            put("generation_mw", round1(genTotal))
            put("load_mw", round1(loadTotal))
            put("net_balance_mw", round1(-netIc))
            put("pumping_mw", round1(pumpingMw))
            put("renewable_mw", round1(summary.optDouble("renewable_mw", 0.0)))
            put("renewable_pct", summary.optDouble("renewable_pct", 0.0))
            put("low_carbon_mw", round1(summary.optDouble("low_carbon_mw", 0.0)))
            put("low_carbon_pct", summary.optDouble("low_carbon_pct", 0.0))
            if (!carbonVal.isNaN()) put("carbon_gco2_kwh", carbonVal.roundToInt()) else put("carbon_gco2_kwh", JSONObject.NULL)
            put("fuels", fuelsArr)
        }

        val gbPriceGbp = sys.optDouble("imbalance_price_gbp_mwh", Double.NaN)
        if (!gbPriceGbp.isNaN()) {
            prices["GB"] = JSONObject().apply {
                put("eur_mwh", round2(gbPriceGbp * 1.18))
                put("gbp_mwh", round2(gbPriceGbp))
                put("timestamp_utc", gbLive.optString("updated_utc", ""))
                put("is_imbalance_price", true)
            }
        }
    }

    private fun assemblePayload(
        nowInstant: Instant,
        frequencies: JSONObject,
        zonesMeta: Map<String, ZoneMeta>,
        bordersMeta: List<BorderMeta>,
        countries: MutableMap<String, JSONObject>,
        prices: Map<String, JSONObject>,
        cbpfByCc: Map<String, Map<String, Double>>,
        prevBorders: Map<String, Double>,
        gbLive: JSONObject?,
    ): String {
        val gbIcByCc = HashMap<String, Double>()
        val icToCc = mapOf(
            "INTFR" to "fr", "INTIFA2" to "fr", "INTELEC" to "fr",
            "INTNED" to "nl", "INTNEM" to "be", "INTNSL" to "no",
            "INTVKL" to "dk", "INTIRL" to "ie", "INTEW" to "ie", "INTGRNL" to "ie",
        )
        val ics = gbLive?.optJSONObject("fuel_mix")?.optJSONArray("interconnectors")
        if (ics != null) {
            for (i in 0 until ics.length()) {
                val ic = ics.optJSONObject(i) ?: continue
                val cc = icToCc[ic.optString("fuel_type", "").uppercase(Locale.UK)] ?: continue
                gbIcByCc[cc] = round1((gbIcByCc[cc] ?: 0.0) + ic.optDouble("mw", 0.0))
            }
        }

        val zonesOut = JSONObject()
        for ((zid, meta) in zonesMeta) {
            val cData = countries[meta.countryCode]
            val pData = prices[zid]
            zonesOut.put(zid, JSONObject().apply {
                put("zone_id", zid)
                put("country_code", meta.countryCode)
                put("name", meta.name)
                put("sync_area", meta.syncArea)
                put("price_eur_mwh", if (pData != null && !pData.isNull("eur_mwh")) pData.optDouble("eur_mwh") else JSONObject.NULL)
                put("price_gbp_mwh", if (pData != null && !pData.isNull("gbp_mwh")) pData.optDouble("gbp_mwh") else JSONObject.NULL)
                put("price_utc", if (pData != null && !pData.isNull("timestamp_utc")) pData.optString("timestamp_utc", "") else JSONObject.NULL)
                put("is_imbalance_price", pData?.optBoolean("is_imbalance_price", false) ?: false)
                put("carbon_gco2_kwh", if (cData != null && !cData.isNull("carbon_gco2_kwh")) cData.optInt("carbon_gco2_kwh") else JSONObject.NULL)
                put("generation_mw", if (cData != null && !cData.isNull("generation_mw")) cData.optDouble("generation_mw") else JSONObject.NULL)
                put("load_mw", if (cData != null && !cData.isNull("load_mw")) cData.optDouble("load_mw") else JSONObject.NULL)
                put("net_balance_mw", if (cData != null && !cData.isNull("net_balance_mw")) cData.optDouble("net_balance_mw") else JSONObject.NULL)
                put("renewable_pct", if (cData != null && !cData.isNull("renewable_pct")) cData.optDouble("renewable_pct") else JSONObject.NULL)
                put("low_carbon_pct", if (cData != null && !cData.isNull("low_carbon_pct")) cData.optDouble("low_carbon_pct") else JSONObject.NULL)
                put("fuels", cData?.optJSONArray("fuels") ?: JSONArray())
                put("timestamp_utc", if (cData != null && !cData.isNull("timestamp_utc")) cData.optString("timestamp_utc", "") else JSONObject.NULL)
            })
        }

        // Ireland net balance fallback from live Elexon GB<->IE interconnectors
        val ieZone = zonesOut.optJSONObject("IE-SEM")
        val gbIe = gbIcByCc["ie"]
        if (ieZone != null && gbIe != null) {
            val ieBal = ieZone.optDouble("net_balance_mw", Double.NaN)
            if (ieBal.isNaN() || abs(ieBal) < 1.0) {
                ieZone.put("net_balance_mw", round1(gbIe))
                countries["ie"]?.put("net_balance_mw", round1(gbIe))
            }
        }
        // Malta coupled to IT-Sicily
        val mtZone = zonesOut.optJSONObject("MT")
        val sicZone = zonesOut.optJSONObject("IT-Sicily")
        if (mtZone != null && sicZone != null && mtZone.isNull("price_eur_mwh") && !sicZone.isNull("price_eur_mwh")) {
            mtZone.put("price_eur_mwh", sicZone.optDouble("price_eur_mwh"))
            mtZone.put("price_utc", sicZone.opt("price_utc"))
        }

        // Directed cross-border physical flows
        val bordersOut = JSONObject()
        var activeBorders = 0
        for (b in bordersMeta) {
            var flow: Double? = null
            if (b.toCc == "gb" && b.fromCc in gbIcByCc) {
                flow = gbIcByCc[b.fromCc]
            } else if (b.fromCc == "gb" && b.toCc in gbIcByCc) {
                flow = -(gbIcByCc[b.toCc] ?: 0.0)
            } else {
                val cands = ArrayList<Double>(2)
                cbpfByCc[b.toCc]?.get(b.fromCc)?.let { cands.add(it) }
                cbpfByCc[b.fromCc]?.get(b.toCc)?.let { cands.add(-it) }
                val nonzero = cands.filter { abs(it) >= 5.0 }
                flow = when {
                    nonzero.isNotEmpty() -> round1(nonzero.average())
                    cands.isNotEmpty() -> round1(cands[0])
                    else -> null
                }
            }
            val finalFlow = flow ?: prevBorders[b.id]
            if (finalFlow != null) {
                bordersOut.put(b.id, round1(finalFlow))
                if (abs(finalFlow) >= 5.0) activeBorders++
            }
        }
        if (!bordersOut.has("ES-PT")) {
            val ptBal = countries["pt"]?.optDouble("net_balance_mw", Double.NaN) ?: Double.NaN
            if (!ptBal.isNaN() && abs(ptBal) >= 5.0) {
                bordersOut.put("ES-PT", round1(-ptBal))
                activeBorders++
            }
        }

        // Continental summary
        var totalGen = 0.0
        var totalLoad = 0.0
        var totalRen = 0.0
        var totalLc = 0.0
        var co2Num = 0.0
        var co2Den = 0.0
        val euFuelTotals = HashMap<String, Double>()
        val countriesOut = JSONObject()

        for ((cc, cObj) in countries) {
            countriesOut.put(cc, cObj)
            val g = cObj.optDouble("generation_mw", 0.0)
            totalGen += g
            totalLoad += cObj.optDouble("load_mw", 0.0)
            totalRen += cObj.optDouble("renewable_mw", 0.0)
            totalLc += cObj.optDouble("low_carbon_mw", 0.0)
            if (!cObj.isNull("carbon_gco2_kwh")) {
                co2Num += g * cObj.optDouble("carbon_gco2_kwh", 0.0)
                co2Den += g
            }
            val fArr = cObj.optJSONArray("fuels")
            if (fArr != null) {
                for (i in 0 until fArr.length()) {
                    val f = fArr.optJSONObject(i) ?: continue
                    val fk = f.optString("fuel", "")
                    val fmw = f.optDouble("mw", 0.0)
                    if (fk.isNotEmpty() && fmw > 0.0) {
                        euFuelTotals[fk] = round1((euFuelTotals[fk] ?: 0.0) + fmw)
                    }
                }
            }
        }

        val genDenom = if (totalGen > 0.0) totalGen else 1.0
        val euMixArr = JSONArray()
        for ((fk, fmw) in euFuelTotals.entries.sortedByDescending { it.value }) {
            if (fmw <= 1.0) continue
            euMixArr.put(JSONObject().apply {
                put("fuel", fk)
                put("mw", round1(fmw))
                put("pct", round1((fmw / genDenom) * 100.0))
            })
        }

        val validPrices = ArrayList<Pair<String, Double>>()
        for (zid in zonesOut.keys()) {
            if (zid == "GB") continue
            val zObj = zonesOut.optJSONObject(zid) ?: continue
            if (!zObj.isNull("price_eur_mwh")) {
                validPrices.add(zid to zObj.optDouble("price_eur_mwh"))
            }
        }
        val avgPrice = if (validPrices.isNotEmpty()) round1(validPrices.map { it.second }.average()) else null
        val minP = validPrices.minByOrNull { it.second }
        val maxP = validPrices.maxByOrNull { it.second }
        val euCarbon = if (co2Den > 0.0) (co2Num / co2Den).roundToInt() else null

        val summaryObj = JSONObject().apply {
            put("total_generation_mw", round1(totalGen))
            put("total_load_mw", round1(totalLoad))
            put("renewable_mw", round1(totalRen))
            put("renewable_pct", round1((totalRen / genDenom) * 100.0))
            put("low_carbon_mw", round1(totalLc))
            put("low_carbon_pct", round1((totalLc / genDenom) * 100.0))
            put("carbon_gco2_kwh", euCarbon ?: JSONObject.NULL)
            put("avg_price_eur_mwh", avgPrice ?: JSONObject.NULL)
            put("min_price", minP?.let { JSONObject().apply { put("zone", it.first); put("eur_mwh", it.second) } } ?: JSONObject.NULL)
            put("max_price", maxP?.let { JSONObject().apply { put("zone", it.first); put("eur_mwh", it.second) } } ?: JSONObject.NULL)
            put("countries_reporting", countries.size)
            put("zones_with_price", validPrices.size + if ("GB" in prices) 1 else 0)
            put("active_borders", activeBorders)
        }

        return JSONObject().apply {
            put("updated_utc", DateTimeFormatter.ISO_INSTANT.format(nowInstant))
            put("source_mode", "android_native_energy_charts")
            put("frequencies", frequencies)
            put("summary", summaryObj)
            put("generation_mix", euMixArr)
            put("countries", countriesOut)
            put("zones", zonesOut)
            put("borders", bordersOut)
        }.toString()
    }

    private fun httpGetWithCode(
        urlStr: String,
        timeoutMs: Int = 10_000,
        referer: String? = null,
    ): Pair<Int, String?>? {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                connectTimeout = timeoutMs
                readTimeout = timeoutMs
                requestMethod = "GET"
                setRequestProperty("Accept", "application/json")
                setRequestProperty("User-Agent", USER_AGENT)
                if (referer != null) setRequestProperty("Referer", referer)
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val body = stream?.bufferedReader()?.use { it.readText() }
            code to body
        } catch (_: Exception) {
            null
        } finally {
            conn?.disconnect()
        }
    }

    private fun round1(v: Double): Double = (v * 10.0).roundToLong() / 10.0
    private fun round2(v: Double): Double = (v * 100.0).roundToLong() / 100.0
    private fun round3(v: Double): Double = (v * 1000.0).roundToLong() / 1000.0
}
