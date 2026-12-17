package uk.regioelectrica.app

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        WindowCompat.setDecorFitsSystemWindows(window, true)
        window.statusBarColor = Color.parseColor("#0B0F17")
        window.navigationBarColor = Color.parseColor("#0B0F17")

        setContentView(R.layout.activity_main)
        webView = findViewById(R.id.web_view)
        webView.setBackgroundColor(Color.parseColor("#0B0F17"))

        // Apply system bar padding cleanly so status strip & schematic toolbar stay unobscured
        val root = findViewById<android.view.View>(R.id.root_container)
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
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
        }

        webView.addJavascriptInterface(AndroidBridge(), "AndroidBridge")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest,
            ): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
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
        webView.removeJavascriptInterface("AndroidBridge")
        webView.destroy()
        super.onDestroy()
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun onThemeChanged(themeName: String) {
            GridTelemetryStore.setTheme(applicationContext, themeName)
            GridWidgetProvider.updateAllWidgets(applicationContext)
        }

        @JavascriptInterface
        fun onLiveTelemetry(telemetryJson: String) {
            if (GridTelemetryStore.saveTelemetryJson(applicationContext, telemetryJson) != null) {
                GridWidgetProvider.updateAllWidgets(applicationContext)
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
    }
}
