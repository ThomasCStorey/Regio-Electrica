package uk.regioelectrica.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.location.Location
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.webkit.ConsoleMessage
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private var pendingGeoOrigin: String? = null
    private var pendingGeoCallback: GeolocationPermissions.Callback? = null
    private var pendingNativeLocationRequest = false
    private var activeLocationCancel: CancellationSignal? = null
    private var lastStatusBarTopDp: Float = 0f
    private var lastNavBarBottomDp: Float = 0f
    private val widgetExecutor = Executors.newSingleThreadExecutor()
    private val europeExecutor = Executors.newSingleThreadExecutor()

    private val locationPermLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        val granted = grants[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            grants[Manifest.permission.ACCESS_COARSE_LOCATION] == true
        pendingGeoCallback?.let { cb ->
            cb.invoke(pendingGeoOrigin, granted, false)
            pendingGeoCallback = null
            pendingGeoOrigin = null
        }
        if (pendingNativeLocationRequest) {
            pendingNativeLocationRequest = false
            if (granted) {
                fetchNativeLocation()
            } else {
                dispatchLocationError("Location permission denied")
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // True edge-to-edge: map canvas flows seamlessly behind transparent status & navigation bars
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }

        setContentView(R.layout.activity_main)
        webView = findViewById(R.id.web_view)
        webView.setBackgroundColor(Color.parseColor("#0B0F17"))

        // Pass exact system bar insets to CSS (--app-sat / --app-sab) without clipping the map
        val root = findViewById<android.view.View>(R.id.root_container)
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            view.setPadding(0, 0, 0, 0)
            val density = resources.displayMetrics.density.coerceAtLeast(1f)
            lastStatusBarTopDp = bars.top / density
            lastNavBarBottomDp = bars.bottom / density
            pushSystemInsetsToWeb()
            insets
        }

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            cacheMode = WebSettings.LOAD_DEFAULT
            useWideViewPort = true
            loadWithOverviewMode = true
            builtInZoomControls = false
            displayZoomControls = false
            mediaPlaybackRequiresUserGesture = false
            setGeolocationEnabled(true)
        }

        webView.addJavascriptInterface(AndroidBridge(), "AndroidBridge")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest,
            ): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                pushSystemInsetsToWeb()
            }

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest,
            ): Boolean {
                val uri = request.url
                if (uri.host == "appassets.androidplatform.net") {
                    return false
                }
                // Open external attribution links in the system browser
                return try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(uri.toString())))
                    true
                } catch (_: Exception) {
                    false
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(consoleMessage: ConsoleMessage): Boolean {
                return super.onConsoleMessage(consoleMessage)
            }

            override fun onGeolocationPermissionsShowPrompt(
                origin: String?,
                callback: GeolocationPermissions.Callback?,
            ) {
                if (origin == null || callback == null) return
                if (hasLocationPermission()) {
                    callback.invoke(origin, true, false)
                } else {
                    pendingGeoOrigin = origin
                    pendingGeoCallback = callback
                    locationPermLauncher.launch(
                        arrayOf(
                            Manifest.permission.ACCESS_FINE_LOCATION,
                            Manifest.permission.ACCESS_COARSE_LOCATION,
                        )
                    )
                }
            }
        }

        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    // Send Escape to close Schematic or open inspector drawers before exiting app
                    webView.evaluateJavascript(
                        """
                        (function() {
                          var drawer = document.getElementById('station-drawer');
                          var schem = document.body.classList.contains('schematic-active');
                          if (drawer && drawer.classList.contains('open')) {
                            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
                            return 'handled';
                          }
                          if (schem) {
                            var mapBtn = document.getElementById('canvas-map-btn');
                            if (mapBtn) mapBtn.click();
                            return 'handled';
                          }
                          return 'exit';
                        })();
                        """.trimIndent()
                    ) { result ->
                        if (result == null || !result.contains("handled")) {
                            isEnabled = false
                            onBackPressedDispatcher.onBackPressed()
                        }
                    }
                }
            },
        )

        // Ensure widget background updates are scheduled when app opens
        GridWidgetProvider.schedulePeriodicUpdates(this)

        if (savedInstanceState == null) {
            webView.loadUrl("https://appassets.androidplatform.net/assets/www/index.html")
        } else {
            webView.restoreState(savedInstanceState)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onPause() {
        webView.onPause()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
    }

    override fun onDestroy() {
        activeLocationCancel?.cancel()
        webView.removeJavascriptInterface("AndroidBridge")
        webView.destroy()
        super.onDestroy()
    }

    private fun pushSystemInsetsToWeb() {
        if (!::webView.isInitialized) return
        val topPx = lastStatusBarTopDp.toInt().coerceIn(0, 80)
        val botPx = lastNavBarBottomDp.toInt().coerceIn(0, 80)
        val js =
            "document.documentElement.style.setProperty('--app-sat','${topPx}px');" +
                "document.documentElement.style.setProperty('--app-sab','${botPx}px');"
        webView.post {
            webView.evaluateJavascript(js, null)
        }
    }

    private fun hasLocationPermission(): Boolean {
        val fine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
        val coarse = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
        return fine || coarse
    }

    @SuppressLint("MissingPermission")
    private fun fetchNativeLocation() {
        if (!hasLocationPermission()) {
            dispatchLocationError("Location permission not granted")
            return
        }
        val lm = getSystemService(Context.LOCATION_SERVICE) as? LocationManager
        if (lm == null) {
            dispatchLocationError("Location service unavailable")
            return
        }
        val providers = buildList {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) add(LocationManager.FUSED_PROVIDER)
            add(LocationManager.GPS_PROVIDER)
            add(LocationManager.NETWORK_PROVIDER)
            add(LocationManager.PASSIVE_PROVIDER)
        }.filter { p ->
            try {
                lm.allProviders.contains(p)
            } catch (_: Exception) {
                false
            }
        }

        // Grab freshest cached fix immediately if recent (< 5 min) or as fallback
        var bestCached: Location? = null
        for (p in providers) {
            val loc = try {
                lm.getLastKnownLocation(p)
            } catch (_: Exception) {
                null
            }
            if (loc != null && (bestCached == null || loc.time > bestCached.time)) {
                bestCached = loc
            }
        }
        if (bestCached != null && System.currentTimeMillis() - bestCached.time < 60_000L) {
            dispatchLocationFix(bestCached)
            return
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val activeProviders = providers.filter { p ->
                p != LocationManager.PASSIVE_PROVIDER && try {
                    lm.isProviderEnabled(p)
                } catch (_: Exception) {
                    false
                }
            }
            if (activeProviders.isNotEmpty()) {
                activeLocationCancel?.cancel()
                val signal = CancellationSignal()
                activeLocationCancel = signal
                val delivered = java.util.concurrent.atomic.AtomicBoolean(false)
                val deliverOnce = { loc: Location? ->
                    if (loc != null && delivered.compareAndSet(false, true)) {
                        signal.cancel()
                        dispatchLocationFix(loc)
                    }
                }
                // Race GPS + Fused/Network simultaneously so outdoor GPS and indoor fixes both resolve fast
                for (prov in activeProviders.take(2)) {
                    try {
                        lm.getCurrentLocation(prov, signal, mainExecutor) { loc ->
                            deliverOnce(loc)
                        }
                    } catch (_: Exception) {
                        // ignore provider failure
                    }
                }
                // 4.5s timeout fallback to cached fix or clean error
                webView.postDelayed({
                    if (delivered.compareAndSet(false, true)) {
                        signal.cancel()
                        if (bestCached != null) {
                            dispatchLocationFix(bestCached)
                        } else {
                            dispatchLocationError("Unable to acquire GPS fix")
                        }
                    }
                }, 4500L)
                return
            }
        }

        if (bestCached != null) {
            dispatchLocationFix(bestCached)
        } else {
            dispatchLocationError("Enable device Location to trace your local grid supply")
        }
    }

    private fun dispatchLocationFix(loc: Location) {
        val acc = if (loc.hasAccuracy()) loc.accuracy.toDouble() else 50.0
        val js = "window.__regioOnNativeLocation && window.__regioOnNativeLocation(${loc.latitude}, ${loc.longitude}, $acc);"
        runOnUiThread {
            webView.evaluateJavascript(js, null)
        }
    }

    private fun dispatchLocationError(message: String) {
        val quoted = JSONObject.quote(message)
        val js = "window.__regioOnNativeLocationError && window.__regioOnNativeLocationError($quoted);"
        runOnUiThread {
            webView.evaluateJavascript(js, null)
        }
    }

    private fun dispatchEuropeData(jsonStr: String) {
        val quoted = JSONObject.quote(jsonStr)
        val js = "window.__regioOnEuropeData && window.__regioOnEuropeData(JSON.parse($quoted));"
        runOnUiThread {
            if (::webView.isInitialized) {
                webView.evaluateJavascript(js, null)
            }
        }
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun onThemeChanged(themeName: String) {
            GridTelemetryStore.setTheme(applicationContext, themeName)
            widgetExecutor.execute {
                try {
                    GridWidgetProvider.updateAllWidgets(applicationContext)
                } catch (_: Exception) {
                    // ignore background widget redraw failure
                }
            }
        }

        @JavascriptInterface
        fun onLiveTelemetry(telemetryJson: String) {
            if (GridTelemetryStore.saveTelemetryJson(applicationContext, telemetryJson) != null) {
                widgetExecutor.execute {
                    try {
                        GridWidgetProvider.updateAllWidgets(applicationContext)
                    } catch (_: Exception) {
                        // ignore background widget redraw failure
                    }
                }
            }
        }

        @JavascriptInterface
        fun saveCachedLiveJson(liveJson: String) {
            GridTelemetryStore.saveCachedLiveJson(applicationContext, liveJson)
        }

        @JavascriptInterface
        fun getCachedLiveJson(): String {
            return GridTelemetryStore.loadCachedLiveJson(applicationContext) ?: ""
        }

        @JavascriptInterface
        fun getCachedEuropeJson(): String {
            return EuropeApiClient.loadCachedEuropeJson(applicationContext) ?: ""
        }

        @JavascriptInterface
        fun refreshEuropeLive() {
            europeExecutor.execute {
                EuropeApiClient.fetchLive(applicationContext) { jsonStr ->
                    dispatchEuropeData(jsonStr)
                }
            }
        }

        @JavascriptInterface
        fun requestCurrentLocation() {
            runOnUiThread {
                if (hasLocationPermission()) {
                    fetchNativeLocation()
                } else {
                    pendingNativeLocationRequest = true
                    locationPermLauncher.launch(
                        arrayOf(
                            Manifest.permission.ACCESS_FINE_LOCATION,
                            Manifest.permission.ACCESS_COARSE_LOCATION,
                        )
                    )
                }
            }
        }
    }
}
