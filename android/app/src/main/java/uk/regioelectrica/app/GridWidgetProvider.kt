package uk.regioelectrica.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.widget.RemoteViews
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.roundToInt

class GridWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray,
    ) {
        schedulePeriodicUpdates(context)
        val telemetry = GridTelemetryStore.loadTelemetry(context)
        val theme = GridTelemetryStore.getTheme(context)
        for (appWidgetId in appWidgetIds) {
            appWidgetManager.updateAppWidget(appWidgetId, buildRemoteViews(context, theme, telemetry))
        }
        // Trigger an immediate background fetch if no telemetry yet or older than 5 minutes
        val isStale = telemetry == null || try {
            Instant.now().epochSecond - Instant.parse(telemetry.updatedUtc).epochSecond > 300
        } catch (_: Exception) {
            true
        }
        if (isStale) {
            enqueueImmediateRefresh(context)
        }
    }

    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        schedulePeriodicUpdates(context)
        enqueueImmediateRefresh(context)
    }

    override fun onDisabled(context: Context) {
        super.onDisabled(context)
        WorkManager.getInstance(context.applicationContext).cancelUniqueWork(PERIODIC_WORK_NAME)
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        when (intent.action) {
            ACTION_WIDGET_REFRESH -> {
                enqueueImmediateRefresh(context)
            }
            ACTION_THEME_UPDATED -> {
                updateAllWidgets(context)
            }
        }
    }

    companion object {
        const val ACTION_WIDGET_REFRESH = "uk.regioelectrica.app.ACTION_WIDGET_REFRESH"
        const val ACTION_THEME_UPDATED = "uk.regioelectrica.app.ACTION_THEME_UPDATED"
        private const val PERIODIC_WORK_NAME = "regio_grid_widget_periodic"
        private const val IMMEDIATE_WORK_NAME = "regio_grid_widget_immediate"
        private val LONDON_TZ = ZoneId.of("Europe/London")
        private val TIME_FMT = DateTimeFormatter.ofPattern("HH:mm", Locale.UK)

        private val SHORT_FUEL_NAMES = mapOf(
            "WIND" to "Wind",
            "SOLAR" to "Solar",
            "CCGT" to "Gas",
            "OCGT" to "OCGT",
            "NUCLEAR" to "Nuc",
            "BIOMASS" to "Bio",
            "NPSHYD" to "Hydro",
            "PS" to "PS",
            "OTHER" to "Other",
        )

        fun schedulePeriodicUpdates(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val req = PeriodicWorkRequestBuilder<GridWidgetWorker>(15, TimeUnit.MINUTES)
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context.applicationContext).enqueueUniquePeriodicWork(
                PERIODIC_WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                req,
            )
        }

        fun enqueueImmediateRefresh(context: Context) {
            val req = OneTimeWorkRequestBuilder<GridWidgetWorker>().build()
            WorkManager.getInstance(context.applicationContext).enqueueUniqueWork(
                IMMEDIATE_WORK_NAME,
                ExistingWorkPolicy.REPLACE,
                req,
            )
        }

        fun updateAllWidgets(context: Context) {
            val appContext = context.applicationContext
            val manager = AppWidgetManager.getInstance(appContext)
            val component = ComponentName(appContext, GridWidgetProvider::class.java)
            val ids = manager.getAppWidgetIds(component)
            if (ids.isEmpty()) return
            val theme = GridTelemetryStore.getTheme(appContext)
            val telemetry = GridTelemetryStore.loadTelemetry(appContext)
            val views = buildRemoteViews(appContext, theme, telemetry)
            for (id in ids) {
                manager.updateAppWidget(id, views)
            }
        }

        private fun buildRemoteViews(
            context: Context,
            theme: String,
            telemetry: GridTelemetry?,
        ): RemoteViews {
            val layoutRes = when (theme) {
                "lcars" -> R.layout.widget_grid_lcars
                "standard" -> R.layout.widget_grid_standard
                else -> R.layout.widget_grid_ftl
            }
            val views = RemoteViews(context.packageName, layoutRes)

            // Tap anywhere on widget to launch the full standalone app
            val openIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            }
            val openPending = PendingIntent.getActivity(
                context,
                100,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            views.setOnClickPendingIntent(R.id.widget_root, openPending)

            // Tap refresh button to pull fresh telemetry directly from Elexon / NESO
            val refreshIntent = Intent(context, GridWidgetProvider::class.java).apply {
                action = ACTION_WIDGET_REFRESH
            }
            val refreshPending = PendingIntent.getBroadcast(
                context,
                101,
                refreshIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            views.setOnClickPendingIntent(R.id.widget_refresh_btn, refreshPending)

            if (telemetry == null) {
                views.setTextViewText(R.id.widget_updated, "SYNCING…")
                views.setImageViewBitmap(
                    R.id.widget_fuel_bar,
                    renderFuelBarBitmap(emptyList(), theme),
                )
                return views
            }

            // Formatted timestamp in Europe/London
            val timeLabel = try {
                val local = Instant.parse(telemetry.updatedUtc).atZone(LONDON_TZ)
                TIME_FMT.format(local)
            } catch (_: Exception) {
                "LIVE"
            }
            views.setTextViewText(R.id.widget_updated, timeLabel)

            // Supply GW
            val gw = telemetry.totalSupplyMw / 1000.0
            views.setTextViewText(
                R.id.widget_supply_gw,
                if (gw > 0.1) String.format(Locale.UK, "%.1f GW", gw) else "— GW",
            )

            // Grid Frequency Hz + colour thresholds (matches web app)
            val hz = telemetry.frequencyHz
            if (hz != null) {
                views.setTextViewText(R.id.widget_freq_hz, String.format(Locale.UK, "%.2f", hz))
                val dev = abs(hz - 50.0)
                val freqColor = when {
                    dev >= 0.15 -> Color.parseColor("#EF4444")
                    dev >= 0.08 -> Color.parseColor("#F59E0B")
                    theme == "lcars" -> Color.parseColor("#F2A65A")
                    theme == "ftl" -> Color.parseColor("#58F258")
                    else -> Color.parseColor("#34D399")
                }
                views.setTextColor(R.id.widget_freq_hz, freqColor)
            } else {
                views.setTextViewText(R.id.widget_freq_hz, "— Hz")
            }

            // Carbon Intensity gCO2/kWh
            val carbon = telemetry.carbonGco2Kwh
            if (carbon != null) {
                views.setTextViewText(R.id.widget_carbon, "${carbon.roundToInt()} g")
                val cColor = when {
                    carbon <= 100 -> if (theme == "ftl") Color.parseColor("#58F258") else Color.parseColor("#22C55E")
                    carbon <= 200 -> Color.parseColor("#38BDF8")
                    carbon <= 280 -> Color.parseColor("#F59E0B")
                    else -> Color.parseColor("#EF4444")
                }
                views.setTextColor(R.id.widget_carbon, cColor)
            } else {
                views.setTextViewText(R.id.widget_carbon, "— g")
            }

            // Imbalance Price £/MWh
            val price = telemetry.imbalancePriceGbpMwh
            if (price != null) {
                val sign = if (price < 0) "−" else ""
                views.setTextViewText(R.id.widget_price, "${sign}£${abs(price).roundToInt()}")
            } else {
                views.setTextViewText(R.id.widget_price, "£—")
            }

            // Renewables %
            val ren = telemetry.renewablePct
            val renText = if (ren != null) {
                val prefix = if (theme == "standard") "Ren" else "REN"
                "$prefix ${ren.roundToInt()}%"
            } else {
                if (theme == "standard") "Ren —%" else "REN —%"
            }
            views.setTextViewText(R.id.widget_renew_pct, renText)

            // Top-3 fuel mix legend + net IC tag
            val totalGen = telemetry.generation.sumOf { it.mw }.coerceAtLeast(1.0)
            val topLegend = telemetry.generation.take(3).joinToString(" · ") { slice ->
                val pct = ((slice.mw / totalGen) * 100.0).roundToInt()
                val name = SHORT_FUEL_NAMES[slice.fuelType] ?: slice.fuelType
                val label = if (theme == "standard") name else name.uppercase(Locale.UK)
                "$label $pct%"
            }
            val icMw = telemetry.netInterconnectorMw
            val icTag = if (abs(icMw) >= 50.0) {
                val arrow = if (icMw > 0) "+" else "−"
                " · IC ${arrow}${String.format(Locale.UK, "%.1f", abs(icMw) / 1000.0)}GW"
            } else {
                ""
            }
            views.setTextViewText(
                R.id.widget_fuel_legend,
                if (topLegend.isNotEmpty()) "$topLegend$icTag" else "GB ELECTRICITY GRID",
            )

            // High-DPI theme-styled fuel mix bar bitmap
            views.setImageViewBitmap(
                R.id.widget_fuel_bar,
                renderFuelBarBitmap(telemetry.generation, theme),
            )
            return views
        }

        private val FUEL_COLOR_FALLBACKS = mapOf(
            "WIND" to "#22c55e",
            "SOLAR" to "#facc15",
            "NUCLEAR" to "#a855f7",
            "BIOMASS" to "#84cc16",
            "NPSHYD" to "#06b6d4",
            "PS" to "#3b82f6",
            "BESS" to "#14b8a6",
            "CCGT" to "#f97316",
            "OCGT" to "#ef4444",
            "COAL" to "#64748b",
            "OIL" to "#78716c",
            "OTHER" to "#94a3b8",
        )

        private fun renderFuelBarBitmap(slices: List<FuelSlice>, theme: String): Bitmap {
            val w = 640
            val h = 28
            val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bmp)
            val paint = Paint(Paint.ANTI_ALIAS_FLAG)

            // Track background
            val radius = when (theme) {
                "ftl" -> 2f
                "lcars" -> h / 2f
                else -> 8f
            }
            paint.color = when (theme) {
                "ftl" -> Color.parseColor("#0A131E")
                "lcars" -> Color.parseColor("#1B2133")
                else -> Color.parseColor("#1E293B")
            }
            val fullRect = RectF(0f, 0f, w.toFloat(), h.toFloat())
            canvas.drawRoundRect(fullRect, radius, radius, paint)

            val total = slices.sumOf { it.mw }
            if (total > 0.5) {
                // Clip to rounded track
                val clipPath = android.graphics.Path().apply {
                    addRoundRect(fullRect, radius, radius, android.graphics.Path.Direction.CW)
                }
                canvas.save()
                canvas.clipPath(clipPath)

                var x = 0f
                for (slice in slices) {
                    val segW = ((slice.mw / total) * w).toFloat()
                    if (segW < 1f) continue
                    val hex = if (slice.colorHex.equals("#94a3b8", ignoreCase = true) && slice.fuelType != "OTHER") {
                        FUEL_COLOR_FALLBACKS[slice.fuelType] ?: slice.colorHex
                    } else {
                        slice.colorHex
                    }
                    paint.color = try {
                        Color.parseColor(hex)
                    } catch (_: Exception) {
                        Color.parseColor("#94A3B8")
                    }
                    canvas.drawRect(x, 0f, x + segW + 0.5f, h.toFloat(), paint)
                    x += segW
                }

                // Signature FTL segmented reactor cell dividers
                if (theme == "ftl") {
                    paint.color = Color.parseColor("#EB09111A")
                    var gx = 18f
                    while (gx < w) {
                        canvas.drawRect(gx, 0f, gx + 4f, h.toFloat(), paint)
                        gx += 22f
                    }
                }
                canvas.restore()
            }

            // Subtle crisp border for FTL
            if (theme == "ftl") {
                paint.style = Paint.Style.STROKE
                paint.strokeWidth = 2f
                paint.color = Color.parseColor("#496A89")
                canvas.drawRect(1f, 1f, w - 1f, h - 1f, paint)
            }
            return bmp
        }
    }
}
