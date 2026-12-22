package uk.regioelectrica.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

data class FuelSlice(
    val fuelType: String,
    val mw: Double,
    val colorHex: String,
)

data class InterconnectorFlow(
    val fuelType: String,
    val mw: Double,
)

data class BoundaryState(
    val id: String,
    val flowMw: Double?,
    val limitMw: Double?,
    val utilPct: Double?,
    val isOverLimit: Boolean,
)

data class StationPin(
    val name: String,
    val fuel: String,
    val mw: Double,
    val lat: Double,
    val lon: Double,
    val curtailedMw: Double = 0.0,
)

data class GridTelemetry(
    val updatedUtc: String,
    val totalSupplyMw: Double,
    val totalGenerationMw: Double,
    val netInterconnectorMw: Double,
    val renewablePct: Double?,
    val lowCarbonPct: Double?,
    val frequencyHz: Double?,
    val carbonGco2Kwh: Double?,
    val carbonIndex: String,
    val imbalancePriceGbpMwh: Double?,
    val deratedMarginMw: Double? = null,
    val pumpedStorageMw: Double? = null,
    val frequencyTrace: List<Double> = emptyList(),
    val generation: List<FuelSlice>,
    val interconnectors: List<InterconnectorFlow> = emptyList(),
    val boundaries: Map<String, BoundaryState> = emptyMap(),
    val topStations: List<StationPin> = emptyList(),
) {
    fun toJson(): JSONObject {
        val obj = JSONObject()
        obj.put("updated_utc", updatedUtc)
        obj.put("total_supply_mw", totalSupplyMw)
        obj.put("total_generation_mw", totalGenerationMw)
        obj.put("net_interconnector_mw", netInterconnectorMw)
        if (renewablePct != null) obj.put("renewable_pct", renewablePct)
        if (lowCarbonPct != null) obj.put("low_carbon_pct", lowCarbonPct)
        if (frequencyHz != null) obj.put("frequency_hz", frequencyHz)
        if (carbonGco2Kwh != null) obj.put("carbon_gco2_kwh", carbonGco2Kwh)
        obj.put("carbon_index", carbonIndex)
        if (imbalancePriceGbpMwh != null) obj.put("imbalance_price_gbp_mwh", imbalancePriceGbpMwh)
        if (deratedMarginMw != null) obj.put("derated_margin_mw", deratedMarginMw)
        if (pumpedStorageMw != null) obj.put("pumped_storage_mw", pumpedStorageMw)

        val freqArr = JSONArray()
        for (hz in frequencyTrace) {
            freqArr.put(hz)
        }
        obj.put("frequency_trace", freqArr)

        val genArr = JSONArray()
        for (slice in generation) {
            genArr.put(
                JSONObject().apply {
                    put("fuel_type", slice.fuelType)
                    put("mw", slice.mw)
                    put("color", slice.colorHex)
                }
            )
        }
        obj.put("generation", genArr)

        val icArr = JSONArray()
        for (ic in interconnectors) {
            icArr.put(
                JSONObject().apply {
                    put("fuel_type", ic.fuelType)
                    put("mw", ic.mw)
                }
            )
        }
        obj.put("interconnectors", icArr)

        val bndObj = JSONObject()
        for ((bid, b) in boundaries) {
            bndObj.put(
                bid,
                JSONObject().apply {
                    if (b.flowMw != null) put("flow_mw", b.flowMw)
                    if (b.limitMw != null) put("limit_mw", b.limitMw)
                    if (b.utilPct != null) put("util_pct", b.utilPct)
                    put("over", b.isOverLimit)
                }
            )
        }
        obj.put("boundaries", bndObj)

        val stArr = JSONArray()
        for (st in topStations) {
            stArr.put(
                JSONObject().apply {
                    put("name", st.name)
                    put("fuel", st.fuel)
                    put("mw", st.mw)
                    put("lat", st.lat)
                    put("lon", st.lon)
                    put("curt", st.curtailedMw)
                }
            )
        }
        obj.put("top_stations", stArr)
        return obj
    }

    companion object {
        fun fromJson(raw: String): GridTelemetry? {
            return try {
                val obj = JSONObject(raw)
                val genArr = obj.optJSONArray("generation")
                val slices = mutableListOf<FuelSlice>()
                if (genArr != null) {
                    for (i in 0 until genArr.length()) {
                        val s = genArr.optJSONObject(i) ?: continue
                        val mw = s.optDouble("mw", 0.0)
                        if (mw > 0.5) {
                            slices.add(
                                FuelSlice(
                                    fuelType = s.optString("fuel_type", "OTHER"),
                                    mw = mw,
                                    colorHex = s.optString("color", "#94a3b8"),
                                )
                            )
                        }
                    }
                }

                val icArr = obj.optJSONArray("interconnectors")
                val ics = mutableListOf<InterconnectorFlow>()
                if (icArr != null) {
                    for (i in 0 until icArr.length()) {
                        val ic = icArr.optJSONObject(i) ?: continue
                        val ft = ic.optString("fuel_type", "")
                        if (ft.isNotEmpty()) {
                            ics.add(InterconnectorFlow(ft, ic.optDouble("mw", 0.0)))
                        }
                    }
                }

                val bndObj = obj.optJSONObject("boundaries")
                val bounds = mutableMapOf<String, BoundaryState>()
                if (bndObj != null) {
                    val keys = bndObj.keys()
                    while (keys.hasNext()) {
                        val k = keys.next()
                        val b = bndObj.optJSONObject(k) ?: continue
                        bounds[k] = BoundaryState(
                            id = k,
                            flowMw = if (b.has("flow_mw") && !b.isNull("flow_mw")) b.optDouble("flow_mw") else null,
                            limitMw = if (b.has("limit_mw") && !b.isNull("limit_mw")) b.optDouble("limit_mw") else null,
                            utilPct = if (b.has("util_pct") && !b.isNull("util_pct")) b.optDouble("util_pct") else null,
                            isOverLimit = b.optBoolean("over", false),
                        )
                    }
                }

                val stArr = obj.optJSONArray("top_stations")
                val pins = mutableListOf<StationPin>()
                if (stArr != null) {
                    for (i in 0 until stArr.length()) {
                        val s = stArr.optJSONObject(i) ?: continue
                        val lat = s.optDouble("lat", Double.NaN)
                        val lon = s.optDouble("lon", Double.NaN)
                        if (lat.isNaN() || lon.isNaN()) continue
                        pins.add(
                            StationPin(
                                name = s.optString("name", ""),
                                fuel = s.optString("fuel", "OTHER"),
                                mw = s.optDouble("mw", 0.0),
                                lat = lat,
                                lon = lon,
                                curtailedMw = s.optDouble("curt", 0.0),
                            )
                        )
                    }
                }

                val freqTraceArr = obj.optJSONArray("frequency_trace")
                val freqTrace = mutableListOf<Double>()
                if (freqTraceArr != null) {
                    for (i in 0 until freqTraceArr.length()) {
                        val hz = freqTraceArr.optDouble(i, Double.NaN)
                        if (!hz.isNaN() && hz in 48.0..52.0) {
                            freqTrace.add(hz)
                        }
                    }
                }

                GridTelemetry(
                    updatedUtc = obj.optString("updated_utc", ""),
                    totalSupplyMw = obj.optDouble("total_supply_mw", 0.0),
                    totalGenerationMw = obj.optDouble("total_generation_mw", 0.0),
                    netInterconnectorMw = obj.optDouble("net_interconnector_mw", 0.0),
                    renewablePct = if (obj.has("renewable_pct") && !obj.isNull("renewable_pct")) obj.optDouble("renewable_pct") else null,
                    lowCarbonPct = if (obj.has("low_carbon_pct") && !obj.isNull("low_carbon_pct")) obj.optDouble("low_carbon_pct") else null,
                    frequencyHz = if (obj.has("frequency_hz") && !obj.isNull("frequency_hz")) obj.optDouble("frequency_hz") else null,
                    carbonGco2Kwh = if (obj.has("carbon_gco2_kwh") && !obj.isNull("carbon_gco2_kwh")) obj.optDouble("carbon_gco2_kwh") else null,
                    carbonIndex = obj.optString("carbon_index", ""),
                    imbalancePriceGbpMwh = if (obj.has("imbalance_price_gbp_mwh") && !obj.isNull("imbalance_price_gbp_mwh")) obj.optDouble("imbalance_price_gbp_mwh") else null,
                    deratedMarginMw = if (obj.has("derated_margin_mw") && !obj.isNull("derated_margin_mw")) obj.optDouble("derated_margin_mw") else null,
                    pumpedStorageMw = if (obj.has("pumped_storage_mw") && !obj.isNull("pumped_storage_mw")) obj.optDouble("pumped_storage_mw") else null,
                    frequencyTrace = freqTrace,
                    generation = slices.sortedByDescending { it.mw },
                    interconnectors = ics,
                    boundaries = bounds,
                    topStations = pins,
                )
            } catch (_: Exception) {
                null
            }
        }
    }
}

object GridTelemetryStore {
    private const val PREFS_NAME = "regio_electrica_prefs"
    private const val KEY_THEME = "app_theme"
    private const val KEY_TELEMETRY_JSON = "latest_telemetry_json"
    private const val CACHED_LIVE_FILE = "cached_live.json"

    val VALID_THEMES = setOf("standard", "ftl", "lcars")
    const val DEFAULT_THEME = "ftl"

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun getTheme(context: Context): String {
        val raw = prefs(context).getString(KEY_THEME, DEFAULT_THEME) ?: DEFAULT_THEME
        return if (raw in VALID_THEMES) raw else DEFAULT_THEME
    }

    fun setTheme(context: Context, theme: String): Boolean {
        val clean = if (theme in VALID_THEMES) theme else DEFAULT_THEME
        val prev = getTheme(context)
        prefs(context).edit().putString(KEY_THEME, clean).apply()
        return prev != clean
    }

    fun saveTelemetry(context: Context, telemetry: GridTelemetry) {
        prefs(context).edit()
            .putString(KEY_TELEMETRY_JSON, telemetry.toJson().toString())
            .apply()
    }

    fun saveTelemetryJson(context: Context, rawJson: String): GridTelemetry? {
        val parsed = GridTelemetry.fromJson(rawJson) ?: return null
        saveTelemetry(context, parsed)
        return parsed
    }

    fun loadTelemetry(context: Context): GridTelemetry? {
        val raw = prefs(context).getString(KEY_TELEMETRY_JSON, null) ?: return null
        return GridTelemetry.fromJson(raw)
    }

    fun saveCachedLiveJson(context: Context, rawJson: String) {
        try {
            val file = File(context.applicationContext.filesDir, CACHED_LIVE_FILE)
            val tmp = File(context.applicationContext.filesDir, "$CACHED_LIVE_FILE.tmp")
            tmp.writeText(rawJson, Charsets.UTF_8)
            tmp.renameTo(file)
        } catch (_: Exception) {
            // Best-effort offline cache
        }
    }

    fun loadCachedLiveJson(context: Context): String? {
        return try {
            val file = File(context.applicationContext.filesDir, CACHED_LIVE_FILE)
            if (file.exists() && file.length() > 10L) file.readText(Charsets.UTF_8) else null
        } catch (_: Exception) {
            null
        }
    }
}
