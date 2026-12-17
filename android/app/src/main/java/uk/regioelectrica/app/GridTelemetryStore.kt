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
    val generation: List<FuelSlice>,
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
        val arr = JSONArray()
        for (slice in generation) {
            val s = JSONObject()
            s.put("fuel_type", slice.fuelType)
            s.put("mw", slice.mw)
            s.put("color", slice.colorHex)
            arr.put(s)
        }
        obj.put("generation", arr)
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
                    generation = slices.sortedByDescending { it.mw },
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
