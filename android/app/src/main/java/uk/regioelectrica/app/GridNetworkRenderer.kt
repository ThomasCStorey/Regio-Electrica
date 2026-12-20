package uk.regioelectrica.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.util.Locale
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Renders a crisp, multi-frame subtly animated GB Supergrid + Tactical Telemetry Wing
 * for the 4x3..4x5 Android Home Screen Widget directly from the APK's bundled static
 * GeoJSON files (grid_lines.geojson + boundaries.geojson).
 *
 * Layout makes full use of horizontal space beside tall/narrow Great Britain:
 *   - Left pane (~54%): Full-height GB Supergrid map (400 kV, 275 kV, HVDC, interconnectors,
 *     constraint boundaries, active stations, plus subtle animated flow pulses & halos).
 *   - Right pane (~46%): Dedicated live telemetry wing (Generation Mix bars, Interconnector
 *     grid, Constraint utilization meters, and Top Active Plants on tall 4x4/4x5 sizes).
 */
object GridNetworkRenderer {

    const val ANIM_FRAME_COUNT = 10

    private data class LinePoly(
        val layer: String,
        val icCode: String?,
        val coords: FloatArray, // interleaved [lon0, lat0, lon1, lat1, ...]
        val startsNearGb: Boolean,
    )

    private data class BoundaryPoly(
        val id: String,
        val tier: String,
        val labelLon: Float,
        val labelLat: Float,
        val coords: FloatArray,
    )

    private data class StaticGeom(
        val dnoPolys: List<FloatArray>,
        val gridLines: List<LinePoly>,
        val boundaries: List<BoundaryPoly>,
    )

    private data class IcFlowPath(
        val path: Path,
        val mw: Double,
        val color: Int,
        val startsNearGb: Boolean,
    )

    private data class BoundaryDraw(
        val id: String,
        val path: Path,
        val color: Int,
        val isOver: Boolean,
        val isPrimary: Boolean,
    )

    private data class CurtailedPin(
        val x: Float,
        val y: Float,
        val baseR: Float,
    )

    @Volatile
    private var cachedGeom: StaticGeom? = null

    private val FUEL_COLORS = mapOf(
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

    private val FUEL_LABELS = mapOf(
        "WIND" to "WIND",
        "SOLAR" to "SOLAR",
        "CCGT" to "GAS",
        "OCGT" to "OCGT",
        "NUCLEAR" to "NUCL",
        "BIOMASS" to "BIO",
        "NPSHYD" to "HYDRO",
        "PS" to "PUMP",
        "BESS" to "BESS",
        "OTHER" to "OTHER",
    )

    private val IC_SHORT_LABELS = mapOf(
        "INTNSL" to "NSL",
        "INTVKL" to "VKL",
        "INTFR" to "IFA",
        "INTIFA2" to "IFA2",
        "INTELEC" to "ELEC",
        "INTNED" to "NED",
        "INTNEM" to "NEMO",
        "INTIRL" to "MOYL",
        "INTEW" to "EW",
        "INTGRNL" to "GRNL",
    )

    private fun readAssetText(context: Context, path: String): String? {
        return try {
            context.applicationContext.assets.open(path).use { stream ->
                BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun extractFloatRing(arr: JSONArray, stride: Int = 1): FloatArray {
        val count = arr.length()
        if (count < 2) return FloatArray(0)
        val out = ArrayList<Float>((count / stride + 2) * 2)
        var i = 0
        while (i < count) {
            val pt = arr.optJSONArray(i)
            if (pt != null && pt.length() >= 2) {
                out.add(pt.optDouble(0).toFloat())
                out.add(pt.optDouble(1).toFloat())
            }
            i += stride
        }
        if ((count - 1) % stride != 0) {
            val last = arr.optJSONArray(count - 1)
            if (last != null && last.length() >= 2) {
                out.add(last.optDouble(0).toFloat())
                out.add(last.optDouble(1).toFloat())
            }
        }
        val res = FloatArray(out.size)
        for (k in out.indices) res[k] = out[k]
        return res
    }

    private fun isStartCloserToGb(coords: FloatArray): Boolean {
        if (coords.size < 4) return true
        val gbLon = -1.8f
        val gbLat = 53.5f
        val d0 = (coords[0] - gbLon) * (coords[0] - gbLon) + (coords[1] - gbLat) * (coords[1] - gbLat)
        val n = coords.size
        val d1 = (coords[n - 2] - gbLon) * (coords[n - 2] - gbLon) + (coords[n - 1] - gbLat) * (coords[n - 1] - gbLat)
        return d0 <= d1
    }

    private fun getStaticGeom(context: Context): StaticGeom {
        cachedGeom?.let { return it }
        synchronized(this) {
            cachedGeom?.let { return it }

            val dnoPolys = mutableListOf<FloatArray>()
            val boundaries = mutableListOf<BoundaryPoly>()
            val gridLines = mutableListOf<LinePoly>()

            val bText = readAssetText(context, "www/static/boundaries.geojson")
            if (bText != null) {
                try {
                    val feats = JSONObject(bText).optJSONArray("features")
                    if (feats != null) {
                        for (i in 0 until feats.length()) {
                            val f = feats.optJSONObject(i) ?: continue
                            val props = f.optJSONObject("properties") ?: continue
                            val kind = props.optString("kind", "")
                            val geom = f.optJSONObject("geometry") ?: continue
                            val gType = geom.optString("type", "")
                            val coords = geom.optJSONArray("coordinates") ?: continue

                            if (kind == "dno_region") {
                                if (gType == "Polygon" && coords.length() > 0) {
                                    val ring = coords.optJSONArray(0)
                                    if (ring != null) dnoPolys.add(extractFloatRing(ring, 2))
                                } else if (gType == "MultiPolygon") {
                                    for (p in 0 until coords.length()) {
                                        val poly = coords.optJSONArray(p)
                                        val ring = poly?.optJSONArray(0)
                                        if (ring != null && ring.length() >= 6) {
                                            dnoPolys.add(extractFloatRing(ring, 2))
                                        }
                                    }
                                }
                            } else if (kind == "constraint_boundary") {
                                val bid = props.optString("id", "")
                                if (bid !in setOf("B2", "B4", "B6", "B7a", "B9", "EC5")) continue
                                val tier = props.optString("tier", "secondary")
                                val lp = props.optJSONArray("label_point")
                                val lLon = lp?.optDouble(0, Double.NaN)?.toFloat() ?: Float.NaN
                                val lLat = lp?.optDouble(1, Double.NaN)?.toFloat() ?: Float.NaN
                                if (gType == "LineString") {
                                    boundaries.add(
                                        BoundaryPoly(bid, tier, lLon, lLat, extractFloatRing(coords, 1))
                                    )
                                }
                            }
                        }
                    }
                } catch (_: Exception) {
                    // ignore
                }
            }

            val gText = readAssetText(context, "www/static/grid_lines.geojson")
            if (gText != null) {
                try {
                    val feats = JSONObject(gText).optJSONArray("features")
                    if (feats != null) {
                        for (i in 0 until feats.length()) {
                            val f = feats.optJSONObject(i) ?: continue
                            val props = f.optJSONObject("properties") ?: continue
                            val layer = props.optString("layer", "")
                            if (layer == "construction") continue
                            val hvdcKind = props.optString("hvdc_kind", "")
                            val icCode = if (hvdcKind == "interconnector") {
                                props.optString("interconnector_code", "").ifEmpty { null }
                            } else {
                                null
                            }
                            val geom = f.optJSONObject("geometry") ?: continue
                            val gType = geom.optString("type", "")
                            val coords = geom.optJSONArray("coordinates") ?: continue
                            val effLayer = when {
                                icCode != null -> "interconnector"
                                hvdcKind == "subsea_ac" -> "subsea_ac"
                                else -> layer
                            }
                            if (gType == "LineString") {
                                val ring = extractFloatRing(coords, 1)
                                gridLines.add(LinePoly(effLayer, icCode, ring, isStartCloserToGb(ring)))
                            } else if (gType == "MultiLineString") {
                                for (k in 0 until coords.length()) {
                                    val sub = coords.optJSONArray(k) ?: continue
                                    val ring = extractFloatRing(sub, 1)
                                    gridLines.add(LinePoly(effLayer, icCode, ring, isStartCloserToGb(ring)))
                                }
                            }
                        }
                    }
                } catch (_: Exception) {
                    // ignore
                }
            }

            val built = StaticGeom(dnoPolys, gridLines, boundaries)
            cachedGeom = built
            return built
        }
    }

    /**
     * Renders [frameCount] lightweight RGB_565 animation frames for the widget's ViewFlipper.
     * The static GB map and right-hand telemetry wing are rasterized ONCE onto a base bitmap,
     * and each frame clones that base and draws only subtle moving power-flow pulses,
     * breathing curtailment halos, over-limit boundary glows, and a live telemetry beacon.
     */
    fun renderNetworkAnimationFrames(
        context: Context,
        telemetry: GridTelemetry?,
        theme: String,
        widthPx: Int = 760,
        heightPx: Int = 580,
        frameCount: Int = ANIM_FRAME_COUNT,
    ): List<Bitmap> {
        val physW = widthPx.coerceIn(360, 860)
        val physH = heightPx.coerceIn(160, 740)
        // Logical coordinate space stays ~520..560 wide while rasterizing at native high-DPI sharpness
        val aspect = physW.toFloat() / physH.toFloat()
        val logicalW = if (aspect >= 1.85f) 560f else 520f
        val dpiScale = physW.toFloat() / logicalW
        val w = logicalW.roundToInt()
        val h = (physH.toFloat() / dpiScale).roundToInt().coerceAtLeast(135)
        val count = frameCount.coerceIn(1, ANIM_FRAME_COUNT)
        val geom = getStaticGeom(context)

        // Outer widget background so rounded corners blend cleanly in RGB_565
        val outerBgColor = when (theme) {
            "ftl" -> Color.parseColor("#0D1825")
            "lcars" -> Color.parseColor("#05060A")
            else -> Color.parseColor("#0E1624")
        }
        val bgColor = when (theme) {
            "ftl" -> Color.parseColor("#08101A")
            "lcars" -> Color.parseColor("#05060B")
            else -> Color.parseColor("#0A101C")
        }
        val gridLineCol = when (theme) {
            "ftl" -> Color.parseColor("#142538")
            "lcars" -> Color.parseColor("#161926")
            else -> Color.parseColor("#151F30")
        }
        val landFillCol = when (theme) {
            "ftl" -> Color.parseColor("#112031")
            "lcars" -> Color.parseColor("#121523")
            else -> Color.parseColor("#141F32")
        }
        val landStrokeCol = when (theme) {
            "ftl" -> Color.parseColor("#2B4866")
            "lcars" -> Color.parseColor("#44372B")
            else -> Color.parseColor("#2A3B55")
        }
        val kv400Col = when (theme) {
            "lcars" -> Color.parseColor("#8FA8E8")
            else -> Color.parseColor("#38BDF8")
        }
        val kv400PulseCol = when (theme) {
            "lcars" -> Color.parseColor("#E8F0FF")
            else -> Color.parseColor("#BAE6FD")
        }
        val kv275Col = when (theme) {
            "lcars" -> Color.parseColor("#C792EA")
            else -> Color.parseColor("#818CF8")
        }
        val hvdcCol = when (theme) {
            "lcars" -> Color.parseColor("#F2A65A")
            else -> Color.parseColor("#C084FC")
        }
        val borderCol = when (theme) {
            "ftl" -> Color.parseColor("#496A89")
            "lcars" -> Color.parseColor("#88F2A65A")
            else -> Color.parseColor("#2E405B")
        }
        val dividerCol = when (theme) {
            "ftl" -> Color.parseColor("#28415A")
            "lcars" -> Color.parseColor("#55F2A65A")
            else -> Color.parseColor("#24334B")
        }
        val headerCol = when (theme) {
            "ftl" -> Color.parseColor("#88ACC9")
            "lcars" -> Color.parseColor("#F2A65A")
            else -> Color.parseColor("#94A3B8")
        }
        val primaryTextCol = when (theme) {
            "ftl" -> Color.parseColor("#E6F2FF")
            "lcars" -> Color.parseColor("#FFF4E6")
            else -> Color.parseColor("#F1F5F9")
        }
        val barTrackCol = when (theme) {
            "ftl" -> Color.parseColor("#122132")
            "lcars" -> Color.parseColor("#191D2D")
            else -> Color.parseColor("#1A2438")
        }
        val accentLiveCol = when (theme) {
            "ftl" -> Color.parseColor("#58F258")
            "lcars" -> Color.parseColor("#F2A65A")
            else -> Color.parseColor("#34D399")
        }

        val baseBmp = Bitmap.createBitmap(physW, physH, Bitmap.Config.RGB_565)
        val canvas = Canvas(baseBmp)
        canvas.scale(dpiScale, dpiScale)
        canvas.drawColor(outerBgColor)

        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG)
        val radius = when (theme) {
            "ftl" -> 6f
            "lcars" -> 14f
            else -> 12f
        }
        val frameRect = RectF(1f, 1f, w - 1f, h - 1f)
        val frameClip = Path().apply { addRoundRect(frameRect, radius, radius, Path.Direction.CW) }

        // Adaptive horizontal layout:
        // - wideBannerMode (4x3, aspect >= 1.95): 3-column [GB Map 28% | Generation 36% | ICs & Constraints 36%]
        // - splitMode (4x4 / 4x5, aspect >= 0.84): 2-column [GB Map 51% | Full Telemetry Wing 49%]
        val wideBannerMode = w >= 460 && aspect >= 1.95f
        val splitMode = !wideBannerMode && w >= 400 && aspect >= 0.84f
        val mapPaneW = when {
            wideBannerMode -> (w * 0.28f)
            splitMode -> (w * 0.51f)
            else -> w.toFloat()
        }

        canvas.save()
        canvas.clipPath(frameClip)

        // 1. Dark scope background + subtle grid in map pane
        paint.style = Paint.Style.FILL
        paint.color = bgColor
        canvas.drawRect(0f, 0f, w.toFloat(), h.toFloat(), paint)

        paint.style = Paint.Style.STROKE
        paint.strokeWidth = 1f
        paint.color = gridLineCol
        val step = 36f
        var gx = step
        while (gx < mapPaneW) {
            canvas.drawLine(gx, 0f, gx, h.toFloat(), paint)
            gx += step
        }
        var gy = step
        while (gy < h) {
            canvas.drawLine(0f, gy, mapPaneW, gy, paint)
            gy += step
        }

        // Aspect-preserving projection tightly framing Great Britain in the left map pane
        val lonMin = -6.7f
        val lonMax = 2.4f
        val latMin = 49.75f
        val latMax = 59.35f
        val cosLat = cos(Math.toRadians(54.5)).toFloat()
        val worldW = (lonMax - lonMin) * cosLat
        val worldH = (latMax - latMin)
        val padX = 10f
        val padTop = 22f
        val padBottom = 10f
        val scale = min((mapPaneW - padX * 2f) / worldW, (h - padTop - padBottom) / worldH)
        val drawW = worldW * scale
        val drawH = worldH * scale
        val offX = (mapPaneW - drawW) * 0.5f + 4f
        val offY = padTop + ((h - padTop - padBottom) - drawH) * 0.5f

        fun projX(lon: Float): Float = offX + (lon - lonMin) * cosLat * scale
        fun projY(lat: Float): Float = offY + (latMax - lat) * scale

        // Clip map drawing cleanly to the left map pane
        val mapClip = RectF(0f, 0f, mapPaneW - 1f, h.toFloat())
        canvas.save()
        canvas.clipRect(mapClip)

        // 2. GB Landmass Silhouette
        val landPath = Path()
        for (ring in geom.dnoPolys) {
            if (ring.size < 6) continue
            landPath.moveTo(projX(ring[0]), projY(ring[1]))
            var i = 2
            while (i + 1 < ring.size) {
                landPath.lineTo(projX(ring[i]), projY(ring[i + 1]))
                i += 2
            }
            landPath.close()
        }
        paint.style = Paint.Style.FILL
        paint.color = landFillCol
        canvas.drawPath(landPath, paint)
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = 1.2f
        paint.color = landStrokeCol
        canvas.drawPath(landPath, paint)

        // 3. Supergrid Backbone Paths (275 kV, 400 kV, Domestic HVDC)
        val path275 = Path()
        val path400 = Path()
        val pathHvdc = Path()
        for (line in geom.gridLines) {
            val c = line.coords
            if (c.size < 4) continue
            val target = when (line.layer) {
                "275kv" -> path275
                "400kv" -> path400
                "hvdc" -> pathHvdc
                else -> null
            } ?: continue
            target.moveTo(projX(c[0]), projY(c[1]))
            var i = 2
            while (i + 1 < c.size) {
                target.lineTo(projX(c[i]), projY(c[i + 1]))
                i += 2
            }
        }

        paint.style = Paint.Style.STROKE
        paint.strokeCap = Paint.Cap.ROUND
        paint.strokeJoin = Paint.Join.ROUND

        paint.color = kv275Col
        paint.alpha = 145
        paint.strokeWidth = 1.3f
        canvas.drawPath(path275, paint)

        // Soft 400 kV outer glow + crisp core
        paint.color = kv400Col
        paint.alpha = 55
        paint.strokeWidth = 4.6f
        canvas.drawPath(path400, paint)

        paint.color = kv400Col
        paint.alpha = 215
        paint.strokeWidth = 1.9f
        canvas.drawPath(path400, paint)

        // Domestic HVDC base track
        paint.color = hvdcCol
        paint.alpha = 125
        paint.strokeWidth = 2.0f
        canvas.drawPath(pathHvdc, paint)

        // 4. Live Cross-Border Interconnectors (base track; animated directional pulses drawn per frame)
        val icByCode = (telemetry?.interconnectors ?: emptyList()).associateBy { it.fuelType }
        val icFlowPaths = mutableListOf<IcFlowPath>()
        for (line in geom.gridLines) {
            if (line.layer != "interconnector" || line.icCode == null) continue
            val c = line.coords
            if (c.size < 4) continue
            val mw = icByCode[line.icCode]?.mw ?: 0.0
            val icColor = when {
                mw > 15.0 -> Color.parseColor("#38BDF8")
                mw < -15.0 -> Color.parseColor("#FB923C")
                else -> Color.parseColor("#475569")
            }
            val p = Path()
            p.moveTo(projX(c[0]), projY(c[1]))
            var i = 2
            while (i + 1 < c.size) {
                p.lineTo(projX(c[i]), projY(c[i + 1]))
                i += 2
            }
            paint.style = Paint.Style.STROKE
            paint.color = icColor
            paint.alpha = if (abs(mw) > 15.0) 145 else 90
            paint.strokeWidth = if (abs(mw) > 400.0) 2.6f else 1.8f
            canvas.drawPath(p, paint)

            if (abs(mw) > 15.0) {
                icFlowPaths.add(IcFlowPath(p, mw, icColor, line.startsNearGb))
            }
        }

        // 5. Thermal Constraint Boundaries on map
        val bMap = telemetry?.boundaries ?: emptyMap()
        val boundaryDraws = mutableListOf<BoundaryDraw>()
        for (b in geom.boundaries) {
            if (b.id !in setOf("B2", "B4", "B6", "B7a", "EC5")) continue
            val live = bMap[b.id]
            val util = live?.utilPct
            val isOver = live?.isOverLimit == true
            val bCol = when {
                isOver || (util != null && util >= 88.0) -> Color.parseColor("#F43F5E")
                util != null && util >= 65.0 -> Color.parseColor("#F59E0B")
                else -> Color.parseColor("#22C55E")
            }
            if (b.coords.size >= 4) {
                val bp = Path()
                bp.moveTo(projX(b.coords[0]), projY(b.coords[1]))
                var i = 2
                while (i + 1 < b.coords.size) {
                    bp.lineTo(projX(b.coords[i]), projY(b.coords[i + 1]))
                    i += 2
                }
                paint.style = Paint.Style.STROKE
                paint.color = bCol
                paint.alpha = if (b.id == "B6" || isOver) 210 else 135
                paint.strokeWidth = if (b.id == "B6" || isOver) 2.2f else 1.5f
                paint.pathEffect = DashPathEffect(floatArrayOf(6f, 5f), 0f)
                canvas.drawPath(bp, paint)
                paint.pathEffect = null

                if (isOver || (util != null && util >= 75.0)) {
                    boundaryDraws.add(BoundaryDraw(b.id, bp, bCol, isOver, b.id == "B6" || b.id == "B7a"))
                }
            }
        }

        // Compact map boundary pill ONLY for B6 / B7a if not overcrowded (kept tiny so map stays clean)
        val mapBadgePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            textSize = 11.5f
            typeface = if (theme == "ftl") Typeface.MONOSPACE else Typeface.DEFAULT_BOLD
            isFakeBoldText = true
            textAlign = Paint.Align.CENTER
        }
        val pillBgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
        val pillStrokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 1.2f
        }
        for (b in geom.boundaries) {
            if (b.id !in setOf("B6", "B7a")) continue
            val live = bMap[b.id] ?: continue
            if (b.labelLon.isNaN() || b.labelLat.isNaN()) continue
            val isOver = live.isOverLimit
            val util = live.utilPct
            val bCol = when {
                isOver || (util != null && util >= 88.0) -> Color.parseColor("#F43F5E")
                util != null && util >= 65.0 -> Color.parseColor("#F59E0B")
                else -> Color.parseColor("#22C55E")
            }
            val lx = projX(b.labelLon).coerceIn(32f, mapPaneW - 32f)
            val ly = projY(b.labelLat).coerceIn(26f, h - 16f)
            val tag = if (isOver) "${b.id}!" else b.id
            val tw = mapBadgePaint.measureText(tag) + 10f
            val th = 16f
            val r = RectF(lx - tw * 0.5f, ly - th * 0.5f, lx + tw * 0.5f, ly + th * 0.5f)
            pillBgPaint.color = Color.parseColor("#E008101A")
            pillStrokePaint.color = bCol
            val cr = if (theme == "ftl") 2f else 8f
            canvas.drawRoundRect(r, cr, cr, pillBgPaint)
            canvas.drawRoundRect(r, cr, cr, pillStrokePaint)
            mapBadgePaint.color = bCol
            canvas.drawText(tag, lx, ly + 4f, mapBadgePaint)
        }

        // 6. Active Power Stations (largest drawn first so smaller nearby generators stay visible;
        // curtailed stations also get breathing ring per frame)
        val curtailedPins = mutableListOf<CurtailedPin>()
        val pins = (telemetry?.topStations ?: emptyList()).sortedByDescending { abs(it.mw) }
        for (st in pins) {
            val sx = projX(st.lon.toFloat())
            val sy = projY(st.lat.toFloat())
            if (sx < 5f || sx > mapPaneW - 5f || sy < 5f || sy > h - 5f) continue
            val r = max(2.1f, min(7.0f, (1.65 + sqrt(abs(st.mw)) * 0.14).toFloat()))
            if (st.curtailedMw > 5.0) {
                curtailedPins.add(CurtailedPin(sx, sy, r))
            }
            val hex = FUEL_COLORS[st.fuel.uppercase()] ?: "#94a3b8"
            paint.style = Paint.Style.FILL
            paint.color = try {
                Color.parseColor(hex)
            } catch (_: Exception) {
                Color.parseColor("#94a3b8")
            }
            paint.alpha = 235
            canvas.drawCircle(sx, sy, r, paint)
            paint.style = Paint.Style.STROKE
            paint.strokeWidth = 1.1f
            paint.color = bgColor
            canvas.drawCircle(sx, sy, r, paint)
        }

        // Map title tag (left of live beacon)
        val titlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            textSize = if (wideBannerMode) 9.5f else 11f
            typeface = if (theme == "ftl") Typeface.MONOSPACE else Typeface.DEFAULT_BOLD
            isFakeBoldText = true
            textAlign = Paint.Align.LEFT
            color = headerCol
        }
        canvas.drawText(if (wideBannerMode) "GB GRID" else "GB SUPERGRID", 22f, 16.5f, titlePaint)

        // Subtle voltage key bottom-left
        if (!wideBannerMode) {
            val keyPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                textSize = 9.5f
                typeface = if (theme == "ftl") Typeface.MONOSPACE else Typeface.DEFAULT
                color = Color.parseColor("#8894A3B8")
                textAlign = Paint.Align.LEFT
            }
            canvas.drawText("400kV · 275kV · HVDC", 10f, h - 8f, keyPaint)
        }

        canvas.restore() // end mapClip

        // 7. RIGHT-HAND TACTICAL TELEMETRY WING (uses the spare horizontal space beside GB!)
        if (wideBannerMode) {
            val col2Left = mapPaneW + 10f
            val col2Right = mapPaneW + (w - mapPaneW) * 0.49f - 6f
            val col3Left = col2Right + 14f
            val col3Right = w - 10f

            paint.style = Paint.Style.STROKE
            paint.strokeWidth = 1.4f
            paint.color = dividerCol
            canvas.drawLine(mapPaneW, 7f, mapPaneW, h - 7f, paint)
            canvas.drawLine(col2Right + 7f, 7f, col2Right + 7f, h - 7f, paint)

            drawWideBannerTelemetry(
                canvas = canvas,
                telemetry = telemetry,
                theme = theme,
                col1Left = col2Left,
                col1Right = col2Right,
                col2Left = col3Left,
                col2Right = col3Right,
                top = 8f,
                bottom = h - 7f,
                headerCol = headerCol,
                primaryTextCol = primaryTextCol,
                barTrackCol = barTrackCol,
                dividerCol = dividerCol,
                accentLiveCol = accentLiveCol,
            )
        } else if (splitMode) {
            // Subtle vertical divider
            paint.style = Paint.Style.STROKE
            paint.strokeWidth = 1.5f
            paint.color = dividerCol
            canvas.drawLine(mapPaneW, 8f, mapPaneW, h - 8f, paint)

            drawTelemetryWing(
                canvas = canvas,
                telemetry = telemetry,
                theme = theme,
                left = mapPaneW + 10f,
                right = w - 10f,
                top = 10f,
                bottom = h - 8f,
                headerCol = headerCol,
                primaryTextCol = primaryTextCol,
                barTrackCol = barTrackCol,
                dividerCol = dividerCol,
                accentLiveCol = accentLiveCol,
            )
        }

        canvas.restore() // end frameClip

        // Crisp outer frame stroke
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = 1.6f
        paint.color = borderCol
        canvas.drawRoundRect(frameRect, radius, radius, paint)

        // 8. Generate [count] lightweight animated frames from the static base bitmap
        val frames = ArrayList<Bitmap>(count)
        val pulsePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
        }
        val haloPaint = Paint(Paint.ANTI_ALIAS_FLAG)

        for (f in 0 until count) {
            val frameBmp = if (f == count - 1) baseBmp else baseBmp.copy(Bitmap.Config.RGB_565, true)
            val fc = Canvas(frameBmp)
            fc.scale(dpiScale, dpiScale)
            val phase = f.toFloat() / count.toFloat() // 0.0 .. <1.0
            val breath = (0.5 + 0.5 * sin(phase * 2.0 * PI)).toFloat() // smooth 0..1 sine wave

            fc.save()
            fc.clipPath(frameClip)
            fc.clipRect(mapClip)

            // A. Subtle glowing power pulses flowing along 400 kV transmission spine
            val kv400Period = 36f
            pulsePaint.color = kv400PulseCol
            pulsePaint.alpha = 145
            pulsePaint.strokeWidth = 2.0f
            pulsePaint.pathEffect = DashPathEffect(floatArrayOf(5f, kv400Period - 5f), -phase * kv400Period)
            fc.drawPath(path400, pulsePaint)

            // B. Subtle pulses along domestic HVDC links (Western Link / Shetland)
            val hvdcPeriod = 28f
            pulsePaint.color = hvdcCol
            pulsePaint.alpha = 225
            pulsePaint.strokeWidth = 2.3f
            pulsePaint.pathEffect = DashPathEffect(floatArrayOf(6f, hvdcPeriod - 6f), -phase * hvdcPeriod)
            fc.drawPath(pathHvdc, pulsePaint)

            // C. Directionally accurate pulses on active cross-border Interconnectors
            val icPeriod = 24f
            for (ic in icFlowPaths) {
                // Export (mw < 0): GB -> abroad. Import (mw > 0): abroad -> GB.
                val flowForwardAlongPath = if (ic.startsNearGb) ic.mw < 0.0 else ic.mw > 0.0
                val dashPhase = if (flowForwardAlongPath) -phase * icPeriod else phase * icPeriod
                pulsePaint.color = ic.color
                pulsePaint.alpha = 245
                pulsePaint.strokeWidth = if (abs(ic.mw) > 450.0) 3.0f else 2.2f
                pulsePaint.pathEffect = DashPathEffect(floatArrayOf(6f, icPeriod - 6f), dashPhase)
                fc.drawPath(ic.path, pulsePaint)

                // Soft bright core spark inside the dash
                pulsePaint.color = Color.WHITE
                pulsePaint.alpha = 155
                pulsePaint.strokeWidth = 1.2f
                pulsePaint.pathEffect = DashPathEffect(floatArrayOf(3f, icPeriod - 3f), dashPhase)
                fc.drawPath(ic.path, pulsePaint)
            }
            pulsePaint.pathEffect = null

            // D. Subtle breathing glow on stressed / over-limit constraint boundaries
            for (bd in boundaryDraws) {
                pulsePaint.color = bd.color
                pulsePaint.alpha = (if (bd.isOver) (55 + 95 * breath) else (25 + 45 * breath)).roundToInt()
                pulsePaint.strokeWidth = if (bd.isOver) (4.5f + 2.0f * breath) else 3.2f
                fc.drawPath(bd.path, pulsePaint)
            }

            // E. Breathing crimson radar ring around curtailed wind farms
            for (pin in curtailedPins) {
                val ringR = pin.baseR + 3.5f + 3.5f * breath
                haloPaint.style = Paint.Style.FILL
                haloPaint.color = Color.parseColor("#F43F5E")
                haloPaint.alpha = (35 + 40 * (1f - breath)).roundToInt()
                fc.drawCircle(pin.x, pin.y, ringR, haloPaint)

                haloPaint.style = Paint.Style.STROKE
                haloPaint.strokeWidth = 1.4f
                haloPaint.alpha = (110 + 115 * (1f - breath)).roundToInt()
                fc.drawCircle(pin.x, pin.y, ringR, haloPaint)
            }

            // F. Subtle live pulsing status beacon top-left of map pane
            haloPaint.style = Paint.Style.FILL
            haloPaint.color = accentLiveCol
            haloPaint.alpha = (45 + 70 * breath).roundToInt()
            fc.drawCircle(13f, 13.5f, 4.5f + 2.0f * breath, haloPaint)
            haloPaint.alpha = (175 + 80 * breath).roundToInt()
            fc.drawCircle(13f, 13.5f, 3.0f, haloPaint)

            fc.restore()
            frames.add(frameBmp)
        }

        return frames
    }

    /** Backwards-compatible single-frame entry point. */
    fun renderNetworkBitmap(
        context: Context,
        telemetry: GridTelemetry?,
        theme: String,
        widthPx: Int = 520,
        heightPx: Int = 400,
    ): Bitmap {
        return renderNetworkAnimationFrames(context, telemetry, theme, widthPx, heightPx, frameCount = 1).first()
    }

    private fun drawTelemetryWing(
        canvas: Canvas,
        telemetry: GridTelemetry?,
        theme: String,
        left: Float,
        right: Float,
        top: Float,
        bottom: Float,
        headerCol: Int,
        primaryTextCol: Int,
        barTrackCol: Int,
        dividerCol: Int,
        accentLiveCol: Int,
    ) {
        val availH = bottom - top
        val paneW = right - left
        val isMono = theme == "ftl"
        val isLcars = theme == "lcars"

        val secPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
            textSize = 10.5f
            typeface = if (isMono) Typeface.MONOSPACE else Typeface.DEFAULT_BOLD
            isFakeBoldText = true
            color = headerCol
            textAlign = Paint.Align.LEFT
        }
        val secValPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
            textSize = 10.5f
            typeface = if (isMono) Typeface.MONOSPACE else Typeface.DEFAULT_BOLD
            isFakeBoldText = true
            color = primaryTextCol
            textAlign = Paint.Align.RIGHT
        }
        val labelPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
            textSize = 11f
            typeface = if (isMono) Typeface.MONOSPACE else Typeface.DEFAULT_BOLD
            isFakeBoldText = true
            color = primaryTextCol
            textAlign = Paint.Align.LEFT
        }
        val valPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
            textSize = 10.5f
            typeface = if (isMono) Typeface.MONOSPACE else Typeface.DEFAULT_BOLD
            isFakeBoldText = true
            color = primaryTextCol
            textAlign = Paint.Align.RIGHT
        }
        val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
        val linePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 1f
            color = dividerCol
        }

        if (telemetry == null) {
            labelPaint.color = headerCol
            canvas.drawText("AWAITING LIVE", left, top + 28f, labelPaint)
            canvas.drawText("BMRS / NESO SYNC…", left, top + 44f, labelPaint)
            return
        }

        var y = top + 10f
        val barCorner = if (isMono) 1.5f else if (isLcars) 4f else 3f
        val contentBottom = bottom - 18f
        // Proportional vertical pacing so Top 6 Generation + Top 6 Links + Constraints + Top 6 Output fit cleanly
        val s = (availH / 388f).coerceIn(0.80f, 1.10f)

        fun drawBar(bx: Float, by: Float, bw: Float, bh: Float, frac: Float, color: Int) {
            val track = RectF(bx, by, bx + bw, by + bh)
            fillPaint.color = barTrackCol
            canvas.drawRoundRect(track, barCorner, barCorner, fillPaint)
            val clamped = frac.coerceIn(0f, 1f)
            if (clamped > 0.01f) {
                val fillW = max(3f, bw * clamped)
                fillPaint.color = color
                canvas.drawRoundRect(RectF(bx, by, bx + fillW, by + bh), barCorner, barCorner, fillPaint)
                if (isMono && bw >= 48f) {
                    fillPaint.color = Color.parseColor("#CC08101A")
                    var tx = bx + 8f
                    while (tx < bx + fillW - 2f) {
                        canvas.drawRect(tx, by, tx + 1.8f, by + bh, fillPaint)
                        tx += 9f
                    }
                }
            }
        }

        val mutedPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            textSize = 9.2f
            typeface = if (isMono) Typeface.MONOSPACE else Typeface.DEFAULT
            color = headerCol
            textAlign = Paint.Align.RIGHT
        }

        // --- SECTION 1: GENERATION MIX (always Top 6 active fuels) ---
        val totalGenMw = telemetry.generation.sumOf { it.mw }.coerceAtLeast(1.0)
        secPaint.textSize = 10f
        secValPaint.textSize = 10f
        canvas.drawText("GENERATION", left, y, secPaint)
        secValPaint.color = accentLiveCol
        canvas.drawText(String.format(Locale.UK, "%.1f GW", totalGenMw / 1000.0), right, y, secValPaint)
        y += 4.5f * s
        canvas.drawLine(left, y, right, y, linePaint)
        y += 12f * s

        val topFuels = telemetry.generation.take(6)
        val maxFuelMw = topFuels.maxOfOrNull { it.mw }?.coerceAtLeast(1.0) ?: 1.0
        val fuelRowStep = 17.2f * s

        for (slice in topFuels) {
            if (y > contentBottom - 10f) break
            val name = FUEL_LABELS[slice.fuelType] ?: slice.fuelType.take(5)
            val hex = if (slice.colorHex.equals("#94a3b8", ignoreCase = true) && slice.fuelType != "OTHER") {
                FUEL_COLORS[slice.fuelType] ?: slice.colorHex
            } else {
                slice.colorHex
            }
            val fCol = try {
                Color.parseColor(hex)
            } catch (_: Exception) {
                Color.parseColor("#94a3b8")
            }

            fillPaint.color = fCol
            canvas.drawRect(left, y - 7f, left + 4.8f, y - 1f, fillPaint)
            labelPaint.textSize = 9.8f
            labelPaint.color = primaryTextCol
            canvas.drawText(name, left + 8.5f, y - 1f, labelPaint)

            val pct = ((slice.mw / totalGenMw) * 100.0).roundToInt()
            val gwStr = if (slice.mw >= 1000.0) {
                String.format(Locale.UK, "%.1f GW", slice.mw / 1000.0)
            } else {
                "${slice.mw.roundToInt()} MW"
            }
            valPaint.textSize = 9.5f
            valPaint.color = fCol
            canvas.drawText(gwStr, right, y - 1f, valPaint)
            canvas.drawText("$pct%", right - 49f, y - 1f, mutedPaint)

            drawBar(left, y + 2f, paneW, 4.4f, (slice.mw / maxFuelMw).toFloat(), fCol)
            y += fuelRowStep
        }

        // --- SECTION 2: INTERCONNECTORS (always Top 6 links in 3x2 grid) ---
        if (y + 42f <= contentBottom) {
            y += 4f * s
            canvas.drawText("INTERCONNECTORS", left, y, secPaint)
            val netIc = telemetry.netInterconnectorMw
            val netSign = if (netIc >= 0) "+" else "−"
            secValPaint.color = when {
                netIc > 20 -> Color.parseColor("#38BDF8")
                netIc < -20 -> Color.parseColor("#FB923C")
                else -> headerCol
            }
            canvas.drawText(
                String.format(Locale.UK, "%s%.1f GW", netSign, abs(netIc) / 1000.0),
                right,
                y,
                secValPaint,
            )
            y += 4.5f * s
            canvas.drawLine(left, y, right, y, linePaint)
            y += 11.5f * s

            val activeIcs = telemetry.interconnectors
                .filter { abs(it.mw) >= 10.0 }
                .sortedByDescending { abs(it.mw) }
                .take(6)

            if (activeIcs.isEmpty()) {
                labelPaint.color = headerCol
                canvas.drawText("All links near 0 MW", left, y, labelPaint)
                y += 13f * s
            } else {
                val colGap = 12f
                val colW = (paneW - colGap) * 0.5f
                val icRowH = 13.5f * s
                for (idx in activeIcs.indices) {
                    val col = idx % 2
                    val row = idx / 2
                    val ry = y + row * icRowH
                    if (ry > contentBottom - 6f) break
                    val cx = left + col * (colW + colGap)
                    val ic = activeIcs[idx]
                    val short = IC_SHORT_LABELS[ic.fuelType] ?: ic.fuelType.removePrefix("INT").take(4)
                    val icCol = if (ic.mw >= 0) Color.parseColor("#38BDF8") else Color.parseColor("#FB923C")
                    val sign = if (ic.mw >= 0) "+" else "−"
                    val valTxt = if (abs(ic.mw) >= 1000.0) {
                        String.format(Locale.UK, "%s%.1f GW", sign, abs(ic.mw) / 1000.0)
                    } else {
                        "${sign}${abs(ic.mw).roundToInt()} MW"
                    }
                    fillPaint.color = icCol
                    canvas.drawCircle(cx + 2.4f, ry - 3.4f, 2.2f, fillPaint)
                    labelPaint.textSize = 8.6f
                    labelPaint.color = primaryTextCol
                    canvas.drawText(short, cx + 7f, ry, labelPaint)
                    valPaint.textSize = 8.6f
                    valPaint.color = icCol
                    canvas.drawText(valTxt, cx + colW, ry, valPaint)
                }
                val numRows = (activeIcs.size + 1) / 2
                y += numRows * icRowH + 1f
            }
        }

        // --- SECTION 3: THERMAL CONSTRAINTS (Top 4 active NESO boundaries) ---
        val priorityBounds = listOf("B7a", "B6", "B9", "B5", "B7", "B4", "B2")
            .mapNotNull { id -> telemetry.boundaries[id]?.let { id to it } }
            .sortedByDescending { (_, b) -> (if (b.isOverLimit) 200.0 else 0.0) + (b.utilPct ?: 0.0) }
            .take(4)

        if (priorityBounds.isNotEmpty() && y + 38f <= contentBottom) {
            y += 4.5f * s
            canvas.drawText("CONSTRAINTS", left, y, secPaint)
            val overCount = telemetry.boundaries.values.count { it.isOverLimit }
            val peakUtil = telemetry.boundaries.values.mapNotNull { it.utilPct }.maxOrNull()
            val (cHeadTxt, cHeadCol) = when {
                overCount > 0 -> "$overCount OVER" to Color.parseColor("#F43F5E")
                peakUtil != null -> "PEAK ${peakUtil.roundToInt()}%" to when {
                    peakUtil >= 88.0 -> Color.parseColor("#F43F5E")
                    peakUtil >= 65.0 -> Color.parseColor("#F59E0B")
                    else -> accentLiveCol
                }
                else -> "NESO" to headerCol
            }
            secValPaint.color = cHeadCol
            canvas.drawText(cHeadTxt, right, y, secValPaint)
            y += 4.5f * s
            canvas.drawLine(left, y, right, y, linePaint)
            y += 11.5f * s

            val bRowH = 14f * s
            for ((bid, b) in priorityBounds) {
                if (y > contentBottom - 6f) break
                val util = (b.utilPct ?: 0.0).coerceIn(0.0, 100.0)
                val bCol = when {
                    b.isOverLimit || util >= 88.0 -> Color.parseColor("#F43F5E")
                    util >= 65.0 -> Color.parseColor("#F59E0B")
                    else -> Color.parseColor("#22C55E")
                }
                labelPaint.textSize = 9.5f
                labelPaint.color = primaryTextCol
                canvas.drawText(bid, left, y, labelPaint)

                val barLeft = left + 28f
                val barRight = right - 31f
                if (barRight > barLeft + 24f) {
                    drawBar(barLeft, y - 6.6f, barRight - barLeft, 5f, (util / 100.0).toFloat(), bCol)
                }

                valPaint.textSize = 9.5f
                valPaint.color = bCol
                val tag = if (b.isOverLimit) "MAX" else "${util.roundToInt()}%"
                canvas.drawText(tag, right, y, valPaint)
                y += bRowH
            }
        }

        // --- SECTION 4: TOP OUTPUT (always Top 6 live stations) ---
        val topPlants = telemetry.topStations.take(6)
        if (topPlants.isNotEmpty() && y + 34f <= contentBottom) {
            y += 4.5f * s
            canvas.drawText("TOP OUTPUT", left, y, secPaint)
            secValPaint.color = headerCol
            canvas.drawText("LIVE", right, y, secValPaint)
            y += 4.5f * s
            canvas.drawLine(left, y, right, y, linePaint)
            y += 11.5f * s

            val availPlantH = (contentBottom - y + 6f).coerceAtLeast(14f)
            val plantRowH = min(14.8f * s, availPlantH / max(1, topPlants.size))
            val maxPlantMw = topPlants.maxOfOrNull { it.mw }?.coerceAtLeast(1.0) ?: 1.0
            for (st in topPlants) {
                if (y > contentBottom - 1f) break
                val hex = FUEL_COLORS[st.fuel.uppercase()] ?: "#94a3b8"
                val stCol = try {
                    Color.parseColor(hex)
                } catch (_: Exception) {
                    Color.parseColor("#94a3b8")
                }
                fillPaint.color = if (st.curtailedMw > 5.0) Color.parseColor("#F43F5E") else stCol
                canvas.drawCircle(left + 3f, y - 3.4f, 2.6f, fillPaint)

                val cleanName = st.name
                    .replace(" Offshore Windfarm", "")
                    .replace(" Offshore Wind Farm", "")
                    .replace(" Wind Farm", "")
                    .replace(" Windfarm", "")
                    .replace(" Generator", "")
                    .substringBefore(",")
                val shortName = if (cleanName.length > 11) cleanName.take(10) + "…" else cleanName
                labelPaint.textSize = 9.4f
                labelPaint.color = primaryTextCol
                canvas.drawText(shortName, left + 8.5f, y, labelPaint)

                val miniBarL = left + paneW * 0.48f
                val miniBarR = right - 48f
                if (miniBarR > miniBarL + 16f) {
                    drawBar(miniBarL, y - 6.2f, miniBarR - miniBarL, 4.4f, (st.mw / maxPlantMw).toFloat(), stCol)
                }

                valPaint.textSize = 9.2f
                valPaint.color = stCol
                val mwTxt = if (st.mw >= 1000.0) {
                    String.format(Locale.UK, "%.2f GW", st.mw / 1000.0)
                } else {
                    "${st.mw.roundToInt()} MW"
                }
                canvas.drawText(mwTxt, right, y, valPaint)
                y += plantRowH
            }
        }

        // --- PINNED BOTTOM TELEMETRY FOOTER (gross Import / Export + Curtailment / Clean % incl. Nuclear) ---
        val footerTop = bottom - 14f
        canvas.drawLine(left, footerTop, right, footerTop, linePaint)
        val grossImp = telemetry.interconnectors.filter { it.mw > 0.0 }.sumOf { it.mw } / 1000.0
        val grossExp = telemetry.interconnectors.filter { it.mw < 0.0 }.sumOf { abs(it.mw) } / 1000.0
        val footY = bottom - 2.5f
        labelPaint.textSize = 8.6f
        labelPaint.color = Color.parseColor("#38BDF8")
        val impStr = String.format(Locale.UK, "IMP +%.1f GW", grossImp)
        canvas.drawText(impStr, left, footY, labelPaint)

        labelPaint.color = Color.parseColor("#FB923C")
        val expOffset = labelPaint.measureText(impStr) + 7f
        canvas.drawText(String.format(Locale.UK, "EXP −%.1f GW", grossExp), left + expOffset, footY, labelPaint)

        val totalCurtMw = telemetry.topStations.sumOf { it.curtailedMw }
        valPaint.textSize = 8.6f
        if (totalCurtMw >= 10.0) {
            valPaint.color = Color.parseColor("#F43F5E")
            val cTxt = if (totalCurtMw >= 1000.0) {
                String.format(Locale.UK, "CURT %.1f GW", totalCurtMw / 1000.0)
            } else {
                "CURT ${totalCurtMw.roundToInt()} MW"
            }
            canvas.drawText(cTxt, right, footY, valPaint)
        } else {
            val psMw = telemetry.pumpedStorageMw
            if (psMw != null && abs(psMw) >= 25.0) {
                valPaint.color = if (psMw > 0) Color.parseColor("#60A5FA") else Color.parseColor("#38BDF8")
                val psSign = if (psMw > 0) "+" else "−"
                val psTxt = if (abs(psMw) >= 1000.0) {
                    String.format(Locale.UK, "PS %s%.1f GW", psSign, abs(psMw) / 1000.0)
                } else {
                    "PS ${psSign}${abs(psMw).roundToInt()} MW"
                }
                canvas.drawText(psTxt, right, footY, valPaint)
            } else {
                valPaint.color = accentLiveCol
                canvas.drawText("CURT 0 MW", right, footY, valPaint)
            }
        }
    }

    /**
     * Compact 2-column telemetry panel beside the left GB map for wide 4x3 widgets,
     * keeping text crisp and edge-to-edge with zero wasted horizontal margins.
     */
    private fun drawWideBannerTelemetry(
        canvas: Canvas,
        telemetry: GridTelemetry?,
        theme: String,
        col1Left: Float,
        col1Right: Float,
        col2Left: Float,
        col2Right: Float,
        top: Float,
        bottom: Float,
        headerCol: Int,
        primaryTextCol: Int,
        barTrackCol: Int,
        dividerCol: Int,
        accentLiveCol: Int,
    ) {
        val isMono = theme == "ftl"
        val isLcars = theme == "lcars"
        val barCorner = if (isMono) 1.5f else if (isLcars) 4f else 3f

        val secPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            textSize = 10.5f
            typeface = if (isMono) Typeface.MONOSPACE else Typeface.DEFAULT_BOLD
            isFakeBoldText = true
            color = headerCol
            textAlign = Paint.Align.LEFT
        }
        val secValPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            textSize = 10.5f
            typeface = if (isMono) Typeface.MONOSPACE else Typeface.DEFAULT_BOLD
            isFakeBoldText = true
            color = accentLiveCol
            textAlign = Paint.Align.RIGHT
        }
        val labelPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            textSize = 10.8f
            typeface = if (isMono) Typeface.MONOSPACE else Typeface.DEFAULT_BOLD
            isFakeBoldText = true
            color = primaryTextCol
            textAlign = Paint.Align.LEFT
        }
        val valPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            textSize = 10.5f
            typeface = if (isMono) Typeface.MONOSPACE else Typeface.DEFAULT_BOLD
            isFakeBoldText = true
            color = primaryTextCol
            textAlign = Paint.Align.RIGHT
        }
        val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
        val linePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 1f
            color = dividerCol
        }

        if (telemetry == null) {
            labelPaint.color = headerCol
            canvas.drawText("SYNCING LIVE GRID…", col1Left, top + 28f, labelPaint)
            return
        }

        fun drawBar(bx: Float, by: Float, bw: Float, bh: Float, frac: Float, color: Int) {
            fillPaint.color = barTrackCol
            canvas.drawRoundRect(RectF(bx, by, bx + bw, by + bh), barCorner, barCorner, fillPaint)
            val clamped = frac.coerceIn(0f, 1f)
            if (clamped > 0.01f) {
                val fillW = max(3f, bw * clamped)
                fillPaint.color = color
                canvas.drawRoundRect(RectF(bx, by, bx + fillW, by + bh), barCorner, barCorner, fillPaint)
                if (isMono && bw >= 44f) {
                    fillPaint.color = Color.parseColor("#CC08101A")
                    var tx = bx + 8f
                    while (tx < bx + fillW - 2f) {
                        canvas.drawRect(tx, by, tx + 1.8f, by + bh, fillPaint)
                        tx += 9f
                    }
                }
            }
        }

        // COLUMN 1 (Middle): GENERATION MIX (top 4 reactor bars)
        val col1W = col1Right - col1Left
        val totalGenMw = telemetry.generation.sumOf { it.mw }.coerceAtLeast(1.0)
        var y1 = top + 11f
        canvas.drawText("GENERATION", col1Left, y1, secPaint)
        secValPaint.color = accentLiveCol
        canvas.drawText(String.format(Locale.UK, "%.1f GW", totalGenMw / 1000.0), col1Right, y1, secValPaint)
        y1 += 5f
        canvas.drawLine(col1Left, y1, col1Right, y1, linePaint)
        y1 += 15f

        val fuels = telemetry.generation.take(4)
        val maxFuelMw = fuels.maxOfOrNull { it.mw }?.coerceAtLeast(1.0) ?: 1.0
        val step1 = ((bottom - y1) / max(1, fuels.size)).coerceIn(20f, 29f)
        for (slice in fuels) {
            if (y1 > bottom - 8f) break
            val name = FUEL_LABELS[slice.fuelType] ?: slice.fuelType.take(5)
            val hex = if (slice.colorHex.equals("#94a3b8", ignoreCase = true) && slice.fuelType != "OTHER") {
                FUEL_COLORS[slice.fuelType] ?: slice.colorHex
            } else {
                slice.colorHex
            }
            val fCol = try { Color.parseColor(hex) } catch (_: Exception) { Color.parseColor("#94a3b8") }
            fillPaint.color = fCol
            canvas.drawRect(col1Left, y1 - 8f, col1Left + 5f, y1 - 1f, fillPaint)
            labelPaint.color = primaryTextCol
            canvas.drawText(name, col1Left + 9f, y1 - 1f, labelPaint)
            val gwStr = if (slice.mw >= 1000.0) String.format(Locale.UK, "%.1f GW", slice.mw / 1000.0) else "${slice.mw.roundToInt()} MW"
            valPaint.color = fCol
            canvas.drawText(gwStr, col1Right, y1 - 1f, valPaint)
            drawBar(col1Left, y1 + 3.5f, col1W, 6f, (slice.mw / maxFuelMw).toFloat(), fCol)
            y1 += step1
        }

        // COLUMN 2 (Right): INTERCONNECTORS + CONSTRAINTS
        var y2 = top + 11f
        val netIc = telemetry.netInterconnectorMw
        val netSign = if (netIc >= 0) "+" else "−"
        canvas.drawText("LINKS", col2Left, y2, secPaint)
        secValPaint.color = if (netIc >= 0) Color.parseColor("#38BDF8") else Color.parseColor("#FB923C")
        canvas.drawText(String.format(Locale.UK, "%s%.1f GW", netSign, abs(netIc) / 1000.0), col2Right, y2, secValPaint)
        y2 += 5f
        canvas.drawLine(col2Left, y2, col2Right, y2, linePaint)
        y2 += 14f

        val topIcs = telemetry.interconnectors
            .filter { abs(it.mw) >= 10.0 }
            .sortedByDescending { abs(it.mw) }
            .take(4)
        val halfW = (col2Right - col2Left - 8f) * 0.5f
        for (idx in topIcs.indices) {
            val c = idx % 2
            val r = idx / 2
            val ry = y2 + r * 16.5f
            if (ry > bottom - 40f) break
            val cx = col2Left + c * (halfW + 8f)
            val ic = topIcs[idx]
            val short = IC_SHORT_LABELS[ic.fuelType] ?: ic.fuelType.removePrefix("INT").take(4)
            val icCol = if (ic.mw >= 0) Color.parseColor("#38BDF8") else Color.parseColor("#FB923C")
            val sign = if (ic.mw >= 0) "+" else "−"
            val valTxt = if (abs(ic.mw) >= 1000.0) String.format(Locale.UK, "%s%.1f GW", sign, abs(ic.mw) / 1000.0) else "${sign}${abs(ic.mw).roundToInt()} MW"
            fillPaint.color = icCol
            canvas.drawCircle(cx + 2.6f, ry - 4f, 2.5f, fillPaint)
            labelPaint.textSize = 9.0f
            labelPaint.color = primaryTextCol
            canvas.drawText(short, cx + 7.5f, ry, labelPaint)
            valPaint.textSize = 9.0f
            valPaint.color = icCol
            canvas.drawText(valTxt, cx + halfW, ry, valPaint)
        }
        y2 += ((topIcs.size + 1) / 2) * 16.5f + 7f

        // Bottom half of Column 2: CONSTRAINTS + ZERO-C %
        val topBounds = listOf("B7a", "B6", "B9", "B4")
            .mapNotNull { id -> telemetry.boundaries[id]?.let { id to it } }
            .sortedByDescending { (_, b) -> (if (b.isOverLimit) 200.0 else 0.0) + (b.utilPct ?: 0.0) }
            .take(3)
        if (topBounds.isNotEmpty() && y2 + 30f <= bottom) {
            canvas.drawText("CONSTRAINTS", col2Left, y2, secPaint)
            val lowC = telemetry.lowCarbonPct
            secValPaint.color = accentLiveCol
            canvas.drawText(if (lowC != null) "0-C ${lowC.roundToInt()}%" else "NESO", col2Right, y2, secValPaint)
            y2 += 5f
            canvas.drawLine(col2Left, y2, col2Right, y2, linePaint)
            y2 += 14f

            for ((bid, b) in topBounds) {
                if (y2 > bottom - 4f) break
                val util = (b.utilPct ?: 0.0).coerceIn(0.0, 100.0)
                val bCol = when {
                    b.isOverLimit || util >= 88.0 -> Color.parseColor("#F43F5E")
                    util >= 65.0 -> Color.parseColor("#F59E0B")
                    else -> Color.parseColor("#22C55E")
                }
                labelPaint.textSize = 10f
                labelPaint.color = primaryTextCol
                canvas.drawText(bid, col2Left, y2, labelPaint)
                val barL = col2Left + 28f
                val barR = col2Right - 30f
                if (barR > barL + 20f) {
                    drawBar(barL, y2 - 7.5f, barR - barL, 5.5f, (util / 100.0).toFloat(), bCol)
                }
                valPaint.textSize = 9.8f
                valPaint.color = bCol
                canvas.drawText(if (b.isOverLimit) "MAX" else "${util.roundToInt()}%", col2Right, y2, valPaint)
                y2 += 16f
            }
        }
    }
}
