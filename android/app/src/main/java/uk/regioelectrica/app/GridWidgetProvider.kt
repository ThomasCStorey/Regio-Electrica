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
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import java.time.Duration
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
            val opts = appWidgetManager.getAppWidgetOptions(appWidgetId)
            appWidgetManager.updateAppWidget(
                appWidgetId,
                buildRemoteViews(context, theme, telemetry, opts),
            )
        }
        val isStale = telemetry == null || try {
            Instant.now().epochSecond - Instant.parse(telemetry.updatedUtc).epochSecond > 300
        } catch (_: Exception) {
            true
        }
        if (isStale) {
            enqueueImmediateRefresh(context)
        }
    }

    override fun onAppWidgetOptionsChanged(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: Bundle,
    ) {
        super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions)
        val telemetry = GridTelemetryStore.loadTelemetry(context)
        val theme = GridTelemetryStore.getTheme(context)
        appWidgetManager.updateAppWidget(
            appWidgetId,
            buildRemoteViews(context, theme, telemetry, newOptions),
        )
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
            ACTION_WIDGET_REFRESH -> enqueueImmediateRefresh(context)
            ACTION_THEME_UPDATED -> updateAllWidgets(context)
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
            for (id in ids) {
                val opts = manager.getAppWidgetOptions(id)
                manager.updateAppWidget(id, buildRemoteViews(appContext, theme, telemetry, opts))
            }
        }

        private fun buildRemoteViews(
            context: Context,
            theme: String,
            telemetry: GridTelemetry?,
            options: Bundle?,
        ): RemoteViews {
            val layoutRes = when (theme) {
                "lcars" -> R.layout.widget_grid_lcars
                "standard" -> R.layout.widget_grid_standard
                else -> R.layout.widget_grid_ftl
            }
            val views = RemoteViews(context.packageName, layoutRes)

            val minHeightDp = options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0) ?: 0
            val maxHeightDp = options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0) ?: 0
            val minWidthDp = options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 300) ?: 300
            val maxWidthDp = options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 0) ?: 0

            // Prefer exact portrait SizeF reported by Android 12+ launchers when available
            var exactWdp = 0f
            var exactHdp = 0f
            if (options != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                @Suppress("DEPRECATION")
                val sizes = options.getParcelableArrayList<SizeF>(AppWidgetManager.OPTION_APPWIDGET_SIZES)
                if (!sizes.isNullOrEmpty()) {
                    // Pick portrait size (tallest entry)
                    val portrait = sizes.maxByOrNull { it.height } ?: sizes.first()
                    exactWdp = portrait.width
                    exactHdp = portrait.height
                }
            }
            val widgetWdp = when {
                exactWdp > 100f -> exactWdp
                minWidthDp > 0 -> minWidthDp.toFloat()
                maxWidthDp > 0 -> maxWidthDp.toFloat()
                else -> 320f
            }
            val effectiveHeightDp = when {
                exactHdp > 60f -> exactHdp.roundToInt()
                maxHeightDp > 0 -> maxHeightDp
                else -> minHeightDp
            }
            val showNetworkMap = effectiveHeightDp == 0 || effectiveHeightDp >= 195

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

            // Expanded 4x3..4x5 Live Supergrid + Telemetry Wing (high-DPI retina 10-frame animation)
            if (showNetworkMap) {
                views.setViewVisibility(R.id.widget_network_container, View.VISIBLE)
                views.setViewVisibility(R.id.widget_boundary_strip, View.GONE)
                val horizPadDp = if (theme == "lcars") 40f else 28f
                val chromeDp = if (theme == "lcars") 186f else 190f
                val innerWdp = (widgetWdp - horizPadDp).coerceIn(220f, 480f)
                val innerHdp = ((effectiveHeightDp.takeIf { it > 0 } ?: 380).toFloat() - chromeDp).coerceIn(72f, 440f)
                val aspect = innerWdp / innerHdp

                // Size dynamically for crisp retina text while staying well within Android's AppWidget bitmap budget
                val dm = context.resources.displayMetrics
                val maxBudgetBytes = (dm.widthPixels.toLong() * dm.heightPixels.toLong() * 3L).coerceIn(5_500_000L, 10_500_000L)
                val frameCount = GridNetworkRenderer.ANIM_FRAME_COUNT
                val maxPixelsPerFrame = (maxBudgetBytes / (frameCount * 2L)).toDouble()
                val desiredW = (innerWdp * dm.density * 0.86f).roundToInt().coerceIn(580, 820)
                var mapW = desiredW
                var mapH = (mapW / aspect).roundToInt().coerceIn(190, 680)
                if (mapW.toDouble() * mapH.toDouble() > maxPixelsPerFrame) {
                    val shrink = kotlin.math.sqrt(maxPixelsPerFrame / (mapW.toDouble() * mapH.toDouble()))
                    mapW = (mapW * shrink).roundToInt().coerceAtLeast(480)
                    mapH = (mapH * shrink).roundToInt().coerceAtLeast(180)
                }

                val frames = GridNetworkRenderer.renderNetworkAnimationFrames(
                    context = context,
                    telemetry = telemetry,
                    theme = theme,
                    widthPx = mapW,
                    heightPx = mapH,
                    frameCount = frameCount,
                )
                val frameViewIds = intArrayOf(
                    R.id.widget_network_frame_0,
                    R.id.widget_network_frame_1,
                    R.id.widget_network_frame_2,
                    R.id.widget_network_frame_3,
                    R.id.widget_network_frame_4,
                    R.id.widget_network_frame_5,
                    R.id.widget_network_frame_6,
                    R.id.widget_network_frame_7,
                    R.id.widget_network_frame_8,
                    R.id.widget_network_frame_9,
                )
                for (i in frameViewIds.indices) {
                    val bmp = frames.getOrElse(i) { frames.last() }
                    views.setImageViewBitmap(frameViewIds[i], bmp)
                }
            } else {
                views.setViewVisibility(R.id.widget_network_container, View.GONE)
            }

            if (telemetry == null) {
                views.setTextViewText(R.id.widget_updated, "SYNCING…")
                views.setTextViewText(R.id.widget_boundary_strip, "CONNECTING TO ELEXON & NESO…")
                views.setImageViewBitmap(
                    R.id.widget_freq_trace,
                    renderFrequencyTraceBitmap(emptyList(), null, theme),
                )
                views.setImageViewBitmap(
                    R.id.widget_fuel_bar,
                    renderFuelBarBitmap(emptyList(), theme),
                )
                return views
            }

            // Formatted timestamp + DST-safe Settlement Period in Europe/London
            val parsedInstant = try {
                Instant.parse(telemetry.updatedUtc)
            } catch (_: Exception) {
                Instant.now()
            }
            val timeLabel = try {
                TIME_FMT.format(parsedInstant.atZone(LONDON_TZ))
            } catch (_: Exception) {
                "LIVE"
            }
            val spNum = computeLondonSettlementPeriod(parsedInstant)
            views.setTextViewText(R.id.widget_updated, timeLabel)

            // Supply GW + De-rated Reserve Margin (avoids repeating Generation GW shown in Telemetry Wing)
            val gw = telemetry.totalSupplyMw / 1000.0
            views.setTextViewText(
                R.id.widget_supply_gw,
                if (gw > 0.1) String.format(Locale.UK, "%.1f GW", gw) else "— GW",
            )
            val drmMw = telemetry.deratedMarginMw
            val genGw = (telemetry.totalGenerationMw.takeIf { it > 0.1 }
                ?: telemetry.generation.sumOf { it.mw }) / 1000.0
            if (drmMw != null) {
                val drmGw = drmMw / 1000.0
                val drmPrefix = if (theme == "standard") "Margin" else "DRM"
                views.setTextViewText(
                    R.id.widget_supply_sub,
                    String.format(Locale.UK, "%s %.1f GW", drmPrefix, drmGw),
                )
                val drmColor = when {
                    drmMw < 1500.0 -> Color.parseColor("#EF4444")
                    drmMw < 3000.0 -> Color.parseColor("#F59E0B")
                    theme == "lcars" -> Color.parseColor("#B5B5FF")
                    theme == "ftl" -> Color.parseColor("#8FA9C2")
                    else -> Color.parseColor("#94A3B8")
                }
                views.setTextColor(R.id.widget_supply_sub, drmColor)
            } else if (!showNetworkMap) {
                val genPrefix = if (theme == "standard") "Gen" else "GEN"
                views.setTextViewText(
                    R.id.widget_supply_sub,
                    if (genGw > 0.1) String.format(Locale.UK, "%s %.1f GW", genPrefix, genGw) else "$genPrefix — GW",
                )
            } else {
                val icMw = telemetry.netInterconnectorMw
                val arrow = if (icMw >= 0) "+" else "−"
                val icLbl = if (theme == "standard") "Net IC" else "IC"
                views.setTextViewText(
                    R.id.widget_supply_sub,
                    String.format(Locale.UK, "%s %s%.1f GW", icLbl, arrow, abs(icMw) / 1000.0),
                )
            }

            // Grid Frequency Hz + live signed deviation from 50.00 Hz
            val hz = telemetry.frequencyHz
            if (hz != null) {
                views.setTextViewText(R.id.widget_freq_hz, String.format(Locale.UK, "%.2f Hz", hz))
                val signedDev = hz - 50.0
                val dev = abs(signedDev)
                val freqColor = when {
                    dev >= 0.15 -> Color.parseColor("#EF4444")
                    dev >= 0.08 -> Color.parseColor("#F59E0B")
                    theme == "lcars" -> Color.parseColor("#F2A65A")
                    theme == "ftl" -> Color.parseColor("#58F258")
                    else -> Color.parseColor("#34D399")
                }
                views.setTextColor(R.id.widget_freq_hz, freqColor)
                val devSign = if (signedDev >= 0.0) "+" else "−"
                views.setTextViewText(
                    R.id.widget_freq_sub,
                    String.format(Locale.UK, "%s%.2f Hz", devSign, dev),
                )
                views.setTextColor(R.id.widget_freq_sub, freqColor)
            } else {
                views.setTextViewText(R.id.widget_freq_hz, "— Hz")
                views.setTextViewText(R.id.widget_freq_sub, "50.00 NOM")
            }

            // Carbon Intensity gCO2/kWh + NESO index rating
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
                val rawIdx = telemetry.carbonIndex?.trim()?.lowercase(Locale.UK) ?: when {
                    carbon <= 60 -> "very low"
                    carbon <= 120 -> "low"
                    carbon <= 210 -> "moderate"
                    carbon <= 300 -> "high"
                    else -> "very high"
                }
                val shortIdx = when (rawIdx) {
                    "very low" -> "V.LOW"
                    "moderate" -> "MOD"
                    "very high" -> "V.HIGH"
                    else -> rawIdx.uppercase(Locale.UK)
                }
                val formattedIdx = if (theme == "standard") {
                    shortIdx.lowercase(Locale.UK).replaceFirstChar { it.uppercase() }
                } else {
                    shortIdx
                }
                views.setTextViewText(R.id.widget_carbon_sub, "$formattedIdx · g/kWh")
            } else {
                views.setTextViewText(R.id.widget_carbon, "— g")
                views.setTextViewText(R.id.widget_carbon_sub, "gCO₂/kWh")
            }

            // Imbalance Price £/MWh + live Europe/London Settlement Period
            val price = telemetry.imbalancePriceGbpMwh
            if (price != null) {
                val sign = if (price < 0) "−" else ""
                views.setTextViewText(R.id.widget_price, "${sign}£${abs(price).roundToInt()}")
            } else {
                views.setTextViewText(R.id.widget_price, "£—")
            }
            views.setTextViewText(R.id.widget_price_sub, "SP$spNum · £/MWh")

            // Clean Power % (Renewables + Nuclear together!)
            val clean = telemetry.lowCarbonPct ?: telemetry.renewablePct
            val cleanText = if (clean != null) {
                val prefix = if (theme == "standard") "Clean" else "CLEAN"
                "$prefix ${clean.roundToInt()}%"
            } else {
                if (theme == "standard") "Clean —%" else "CLEAN —%"
            }
            views.setTextViewText(R.id.widget_renew_pct, cleanText)

            // Bottom legend: avoid duplicating the Telemetry Wing's Top-3 fuels & Net IC in expanded mode;
            // instead display the Clean/Nuclear/Fossil macro split (+ active Pumped Storage) right under the bar.
            val totalGen = telemetry.generation.sumOf { it.mw }.coerceAtLeast(1.0)
            val bottomLegend = if (showNetworkMap) {
                val renMw = telemetry.generation
                    .filter { it.fuelType in setOf("WIND", "SOLAR", "NPSHYD", "BIOMASS") }
                    .sumOf { it.mw }
                val nucMw = telemetry.generation
                    .filter { it.fuelType == "NUCLEAR" }
                    .sumOf { it.mw }
                val fosMw = telemetry.generation
                    .filter { it.fuelType in setOf("CCGT", "OCGT", "COAL", "OIL") }
                    .sumOf { it.mw }
                val renPct = ((renMw / totalGen) * 100.0).roundToInt()
                val nucPct = ((nucMw / totalGen) * 100.0).roundToInt()
                val fosPct = ((fosMw / totalGen) * 100.0).roundToInt()
                if (theme == "standard") {
                    "Renew $renPct% · Nuclear $nucPct% · Fossil $fosPct%"
                } else {
                    "REN $renPct% · NUC $nucPct% · FOS $fosPct%"
                }
            } else {
                val topLegend = telemetry.generation.take(3).joinToString(" · ") { slice ->
                    val pct = ((slice.mw / totalGen) * 100.0).roundToInt()
                    val name = SHORT_FUEL_NAMES[slice.fuelType] ?: slice.fuelType
                    val label = if (theme == "standard") name else name.uppercase(Locale.UK)
                    "$label $pct%"
                }
                val icMw = telemetry.netInterconnectorMw
                val icTag = if (abs(icMw) >= 50.0) {
                    val dirWord = if (icMw > 0) "IMP" else "EXP"
                    val arrow = if (icMw > 0) "+" else "−"
                    " · IC ${arrow}${String.format(Locale.UK, "%.1f", abs(icMw) / 1000.0)} GW $dirWord"
                } else {
                    ""
                }
                if (topLegend.isNotEmpty()) "$topLegend$icTag" else "GB ELECTRICITY GRID"
            }
            views.setTextViewText(R.id.widget_fuel_legend, bottomLegend)

            // Live Boundary Constraint + Low-Carbon strip (shown in 4x3..4x5 mode)
            val parts = mutableListOf<String>()
            for (bid in listOf("B6", "B7a", "B4", "B2")) {
                val b = telemetry.boundaries[bid] ?: continue
                val txt = if (b.isOverLimit) "$bid OVER" else "$bid ${b.utilPct?.roundToInt() ?: 0}%"
                parts.add(txt)
                if (parts.size >= 3) break
            }
            val lowC = telemetry.lowCarbonPct
            if (lowC != null) {
                parts.add("ZERO-C ${lowC.roundToInt()}%")
            }
            views.setTextViewText(
                R.id.widget_boundary_strip,
                if (parts.isNotEmpty()) parts.joinToString("  ·  ") else "LIVE GB SUPERGRID TELEMETRY",
            )

            // 60-minute historic frequency sparkline bitmap
            val showFreqTrace = effectiveHeightDp == 0 || effectiveHeightDp >= 145
            if (showFreqTrace) {
                views.setViewVisibility(R.id.widget_freq_trace, View.VISIBLE)
                views.setImageViewBitmap(
                    R.id.widget_freq_trace,
                    renderFrequencyTraceBitmap(telemetry.frequencyTrace, telemetry.frequencyHz, theme),
                )
            } else {
                views.setViewVisibility(R.id.widget_freq_trace, View.GONE)
            }

            // High-DPI theme-styled fuel mix bar bitmap
            views.setImageViewBitmap(
                R.id.widget_fuel_bar,
                renderFuelBarBitmap(telemetry.generation, theme),
            )
            return views
        }

        private fun renderFrequencyTraceBitmap(
            trace: List<Double>,
            currentHz: Double?,
            theme: String,
        ): Bitmap {
            val w = 960
            val h = 90
            val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bmp)
            val paint = Paint(Paint.ANTI_ALIAS_FLAG)
            val isMono = theme == "ftl"
            val isLcars = theme == "lcars"

            // Background & border come natively from @drawable/widget_card_* on the ImageView
            // so corner radii, stroke width, and tint match the KPI cards pixel-for-pixel.
            val dividerCol = when (theme) {
                "lcars" -> Color.parseColor("#448FA8E8")
                "standard" -> Color.parseColor("#2E405B")
                else -> Color.parseColor("#496A89")
            }
            val mutedCol = when (theme) {
                "lcars" -> Color.parseColor("#8FA8E8")
                "standard" -> Color.parseColor("#94A3B8")
                else -> Color.parseColor("#7FA3C2")
            }
            val textCol = when (theme) {
                "lcars" -> Color.parseColor("#FFF4E6")
                else -> Color.parseColor("#E2F0FF")
            }

            val series = when {
                trace.size >= 2 -> trace
                currentHz != null -> listOf(currentHz, currentHz)
                else -> emptyList()
            }

            val titlePaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
                textSize = 21f
                typeface = if (isMono) Typeface.MONOSPACE else Typeface.DEFAULT_BOLD
                isFakeBoldText = true
                color = mutedCol
            }
            val rangePaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
                textSize = 21f
                typeface = if (isMono) Typeface.MONOSPACE else Typeface.DEFAULT_BOLD
                isFakeBoldText = true
                color = textCol
            }
            val tickPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
                textSize = 18f
                typeface = if (isMono) Typeface.MONOSPACE else Typeface.DEFAULT
                color = mutedCol
                textAlign = Paint.Align.RIGHT
            }

            val titleText = when {
                isLcars -> "FREQ // 60M"
                isMono -> "FREQ 60M"
                else -> "Freq 60m"
            }
            canvas.drawText(titleText, 20f, 34f, titlePaint)

            if (series.isEmpty()) {
                rangePaint.color = mutedCol
                canvas.drawText("Syncing trace…", 20f, 68f, rangePaint)
                return bmp
            }

            val minV = series.min()
            val maxV = series.max()
            val latest = series.last()
            val dev = abs(latest - 50.0)
            val lineCol = when {
                dev >= 0.15 -> Color.parseColor("#F43F5E")
                dev >= 0.08 -> Color.parseColor("#F59E0B")
                isLcars -> Color.parseColor("#F2A65A")
                isMono -> Color.parseColor("#58F258")
                else -> Color.parseColor("#34D399")
            }

            rangePaint.color = lineCol
            canvas.drawText(
                String.format(Locale.UK, "%.2f–%.2f Hz", minV, maxV),
                20f,
                68f,
                rangePaint,
            )

            // Plot bounds (right of text column, left of y-axis scale ticks)
            val plotL = 262f
            val plotR = w - 74f
            val plotT = 13f
            val plotB = h - 13f
            val plotW = plotR - plotL
            val plotH = plotB - plotT

            val yMin = kotlin.math.min(49.88, minV - 0.025)
            val yMax = kotlin.math.max(50.12, maxV + 0.025)
            val span = (yMax - yMin).coerceAtLeast(0.16)
            fun yFor(hz: Double): Float {
                val norm = ((yMax - hz) / span).toFloat().coerceIn(0f, 1f)
                return plotT + norm * plotH
            }

            // Subtle vertical divider between text column & chart
            paint.style = Paint.Style.STROKE
            paint.strokeWidth = 1.6f
            paint.color = dividerCol
            canvas.drawLine(246f, 14f, 246f, h - 14f, paint)

            // Subtle ±0.10 Hz guide lines + dashed 50.00 Hz nominal centerline
            val y50 = yFor(50.0)
            val yHi = yFor(50.1)
            val yLo = yFor(49.9)
            paint.strokeWidth = 1.4f
            paint.color = Color.argb(55, 148, 163, 184)
            canvas.drawLine(plotL, yHi, plotR, yHi, paint)
            canvas.drawLine(plotL, yLo, plotR, yLo, paint)

            paint.strokeWidth = 2.0f
            paint.color = Color.argb(135, 148, 163, 184)
            paint.pathEffect = DashPathEffect(floatArrayOf(8f, 6f), 0f)
            canvas.drawLine(plotL, y50, plotR, y50, paint)
            paint.pathEffect = null

            // Right-side scale ticks (50.1 / 50.0 / 49.9)
            canvas.drawText("50.1", w - 14f, (yHi + 6f).coerceIn(22f, h - 10f), tickPaint)
            canvas.drawText("50.0", w - 14f, (y50 + 6f).coerceIn(22f, h - 10f), tickPaint)
            canvas.drawText("49.9", w - 14f, (yLo + 6f).coerceIn(22f, h - 10f), tickPaint)

            // Waveform polyline + subtle shaded band relative to 50.00 Hz nominal
            val linePath = Path()
            val fillPath = Path()
            val stepX = plotW / (series.size - 1).coerceAtLeast(1).toFloat()
            var lastX = plotL
            var lastY = y50
            for (i in series.indices) {
                val px = plotL + i * stepX
                val py = yFor(series[i])
                if (i == 0) {
                    linePath.moveTo(px, py)
                    fillPath.moveTo(px, y50)
                    fillPath.lineTo(px, py)
                } else {
                    linePath.lineTo(px, py)
                    fillPath.lineTo(px, py)
                }
                lastX = px
                lastY = py
            }
            fillPath.lineTo(lastX, y50)
            fillPath.close()

            paint.style = Paint.Style.FILL
            paint.color = Color.argb(48, Color.red(lineCol), Color.green(lineCol), Color.blue(lineCol))
            canvas.drawPath(fillPath, paint)

            // Soft glow + crisp main trace
            paint.style = Paint.Style.STROKE
            paint.strokeCap = Paint.Cap.ROUND
            paint.strokeJoin = Paint.Join.ROUND
            paint.strokeWidth = 6.5f
            paint.color = Color.argb(65, Color.red(lineCol), Color.green(lineCol), Color.blue(lineCol))
            canvas.drawPath(linePath, paint)

            paint.strokeWidth = 3.2f
            paint.color = lineCol
            canvas.drawPath(linePath, paint)

            // Live current-value dot at right endpoint
            paint.style = Paint.Style.FILL
            paint.color = lineCol
            canvas.drawCircle(lastX, lastY, 6.2f, paint)
            paint.color = Color.WHITE
            canvas.drawCircle(lastX, lastY, 2.8f, paint)

            return bmp
        }

        private fun computeLondonSettlementPeriod(instant: Instant): Int {
            val zdt = instant.atZone(LONDON_TZ)
            val startOfDay = zdt.toLocalDate().atStartOfDay(LONDON_TZ).toInstant()
            val minutes = Duration.between(startOfDay, instant).toMinutes().coerceAtLeast(0L)
            return (minutes / 30L).toInt() + 1
        }

        private fun renderFuelBarBitmap(slices: List<FuelSlice>, theme: String): Bitmap {
            val w = 960
            val h = 36
            val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bmp)
            val paint = Paint(Paint.ANTI_ALIAS_FLAG)

            val radius = when (theme) {
                "ftl" -> 3f
                "lcars" -> h / 2f
                else -> 10f
            }
            paint.color = when (theme) {
                "ftl" -> Color.parseColor("#0A131E")
                "lcars" -> Color.parseColor("#1B2133")
                else -> Color.parseColor("#1E293B")
            }
            val fullRect = RectF(0f, 0f, w.toFloat(), h.toFloat())
            canvas.drawRoundRect(fullRect, radius, radius, paint)

            // Group Clean / Zero-Carbon sources together (Renewables + Nuclear) on the left of the bar
            val cleanOrder = mapOf(
                "WIND" to 0,
                "SOLAR" to 1,
                "NPSHYD" to 2,
                "BIOMASS" to 3,
                "NUCLEAR" to 4,
                "BESS" to 5,
                "PS" to 6,
                "OTHER" to 7,
                "CCGT" to 8,
                "OCGT" to 9,
                "OIL" to 10,
                "COAL" to 11,
            )
            val orderedSlices = slices.sortedWith(
                compareBy<FuelSlice> { cleanOrder[it.fuelType.uppercase(Locale.UK)] ?: 7 }
                    .thenByDescending { it.mw }
            )
            val total = orderedSlices.sumOf { it.mw }
            if (total > 0.5) {
                val clipPath = android.graphics.Path().apply {
                    addRoundRect(fullRect, radius, radius, android.graphics.Path.Direction.CW)
                }
                canvas.save()
                canvas.clipPath(clipPath)

                var x = 0f
                for (slice in orderedSlices) {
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
                        Color.parseColor("#94a3b8")
                    }
                    canvas.drawRect(x, 0f, x + segW + 0.5f, h.toFloat(), paint)
                    x += segW
                }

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
