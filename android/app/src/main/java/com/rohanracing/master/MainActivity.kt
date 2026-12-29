package com.rohanracing.master

import android.annotation.SuppressLint
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color as ComposeColor
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import java.io.ByteArrayInputStream

private const val LOCAL_GAME_URL = "https://appassets.androidplatform.net/assets/www/index.html"

class MainActivity : ComponentActivity() {

    private var webView: WebView? = null
    private lateinit var assetLoader: WebViewAssetLoader

    private var isGameLoaded by mutableStateOf(false)
    private var loadProgress by mutableFloatStateOf(0.08f)
    private var showExitDialog by mutableStateOf(false)
    private var rendererCrashed by mutableStateOf(false)

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)

        enableEdgeToEdge()
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        applyImmersiveFullscreen()

        assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (showExitDialog) {
                        showExitDialog = false
                        resumeWebAudioIfNeeded()
                        return
                    }
                    // Notify the game to pause active races or close in-game modals first
                    webView?.evaluateJavascript(
                        "window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));",
                        null
                    )
                    showExitDialog = true
                }
            }
        )

        setContent {
            RohanRacingTheme {
                RohanRacingScreen(
                    isGameLoaded = isGameLoaded,
                    loadProgress = loadProgress,
                    showExitDialog = showExitDialog,
                    rendererCrashed = rendererCrashed,
                    onWebViewReady = { created -> webView = created },
                    onDismissExit = {
                        showExitDialog = false
                        applyImmersiveFullscreen()
                        resumeWebAudioIfNeeded()
                    },
                    onConfirmExit = {
                        showExitDialog = false
                        finish()
                    },
                    onReloadAfterCrash = {
                        webView?.let { dead ->
                            (dead.parent as? ViewGroup)?.removeView(dead)
                            dead.destroy()
                        }
                        webView = null
                        isGameLoaded = false
                        loadProgress = 0.08f
                        rendererCrashed = false
                    },
                    createGameWebView = ::buildConfiguredWebView
                )
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun buildConfiguredWebView(): WebView {
        val wv = WebView(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.parseColor("#090C11"))
            overScrollMode = View.OVER_SCROLL_NEVER
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            isFocusable = true
            isFocusableInTouchMode = true
            isLongClickable = false
            isHapticFeedbackEnabled = false
            setOnLongClickListener { true }
            setLayerType(View.LAYER_TYPE_HARDWARE, null)

            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                @Suppress("DEPRECATION")
                databaseEnabled = true
                allowFileAccess = false
                allowContentAccess = false
                mediaPlaybackRequiresUserGesture = false
                cacheMode = WebSettings.LOAD_DEFAULT
                builtInZoomControls = false
                displayZoomControls = false
                setSupportZoom(false)
                useWideViewPort = true
                loadWithOverviewMode = true
                textZoom = 100
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            }

            webChromeClient = object : WebChromeClient() {
                override fun onProgressChanged(view: WebView?, newProgress: Int) {
                    loadProgress = (newProgress / 100f).coerceIn(0.08f, 1f)
                }
            }

            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest
                ): WebResourceResponse? {
                    val uri = request.url
                    if (uri.host == WebViewAssetLoader.DEFAULT_DOMAIN) {
                        return assetLoader.shouldInterceptRequest(uri)
                    }
                    // Block any external HTTP/HTTPS calls so offline gameplay never stalls
                    if (uri.scheme == "http" || uri.scheme == "https") {
                        return WebResourceResponse(
                            "text/plain",
                            "utf-8",
                            404,
                            "Offline Blocked",
                            emptyMap(),
                            ByteArrayInputStream(ByteArray(0))
                        )
                    }
                    return null
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest
                ): Boolean {
                    return request.url.host != WebViewAssetLoader.DEFAULT_DOMAIN
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    loadProgress = 1f
                    isGameLoaded = true
                }

                override fun onRenderProcessGone(
                    view: WebView?,
                    detail: RenderProcessGoneDetail?
                ): Boolean {
                    view?.let { dead ->
                        (dead.parent as? ViewGroup)?.removeView(dead)
                        dead.destroy()
                    }
                    webView = null
                    rendererCrashed = true
                    isGameLoaded = true
                    return true
                }
            }

            loadUrl(LOCAL_GAME_URL)
        }
        return wv
    }

    private fun applyImmersiveFullscreen() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller.hide(WindowInsetsCompat.Type.systemBars())
    }

    private fun resumeWebAudioIfNeeded() {
        webView?.evaluateJavascript(
            "try { document.dispatchEvent(new Event('visibilitychange')); } catch(e) {}",
            null
        )
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) {
            applyImmersiveFullscreen()
        }
    }

    override fun onResume() {
        super.onResume()
        applyImmersiveFullscreen()
        webView?.onResume()
        webView?.resumeTimers()
        resumeWebAudioIfNeeded()
    }

    override fun onPause() {
        webView?.onPause()
        webView?.pauseTimers()
        super.onPause()
    }

    override fun onDestroy() {
        webView?.let { wv ->
            (wv.parent as? ViewGroup)?.removeView(wv)
            wv.stopLoading()
            wv.destroy()
        }
        webView = null
        super.onDestroy()
    }
}

@Composable
private fun RohanRacingTheme(content: @Composable () -> Unit) {
    val palette = darkColorScheme(
        primary = ComposeColor(0xFFF59E0B),
        onPrimary = ComposeColor(0xFF090C11),
        background = ComposeColor(0xFF090C11),
        surface = ComposeColor(0xFF121822),
        onBackground = ComposeColor(0xFFF1F5F9),
        onSurface = ComposeColor(0xFFF1F5F9),
    )
    MaterialTheme(colorScheme = palette, content = content)
}

@Composable
private fun RohanRacingScreen(
    isGameLoaded: Boolean,
    loadProgress: Float,
    showExitDialog: Boolean,
    rendererCrashed: Boolean,
    onWebViewReady: (WebView) -> Unit,
    onDismissExit: () -> Unit,
    onConfirmExit: () -> Unit,
    onReloadAfterCrash: () -> Unit,
    createGameWebView: () -> WebView,
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(ComposeColor(0xFF090C11))
    ) {
        if (!rendererCrashed) {
            AndroidView(
                modifier = Modifier.fillMaxSize(),
                factory = {
                    createGameWebView().also(onWebViewReady)
                }
            )
        } else {
            CrashRecoveryOverlay(onReload = onReloadAfterCrash)
        }

        AnimatedVisibility(
            visible = !isGameLoaded,
            exit = fadeOut(),
            modifier = Modifier.fillMaxSize()
        ) {
            LaunchLoadingOverlay(progress = loadProgress)
        }

        if (showExitDialog) {
            ExitConfirmOverlay(
                onResume = onDismissExit,
                onExit = onConfirmExit
            )
        }
    }
}

@Composable
private fun LaunchLoadingOverlay(progress: Float) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    colors = listOf(
                        ComposeColor(0xFF090C11),
                        ComposeColor(0xFF111827),
                        ComposeColor(0xFF090C11)
                    )
                )
            ),
        contentAlignment = Alignment.Center
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier.padding(horizontal = 32.dp)
        ) {
            Text(
                text = "ROHAN RACING MASTER",
                color = ComposeColor(0xFFF1F5F9),
                fontSize = 26.sp,
                fontWeight = FontWeight.ExtraBold,
                letterSpacing = 3.sp,
                textAlign = TextAlign.Center
            )
            Spacer(modifier = Modifier.height(6.dp))
            Text(
                text = "LOADING OFFLINE GARAGE & TRACKS",
                color = ComposeColor(0xFFF59E0B),
                fontSize = 11.sp,
                fontWeight = FontWeight.SemiBold,
                letterSpacing = 2.sp
            )
            Spacer(modifier = Modifier.height(22.dp))
            LinearProgressIndicator(
                progress = { progress },
                modifier = Modifier
                    .width(240.dp)
                    .height(5.dp),
                color = ComposeColor(0xFFF59E0B),
                trackColor = ComposeColor(0xFF1E293B),
            )
        }
    }
}

@Composable
private fun ExitConfirmOverlay(
    onResume: () -> Unit,
    onExit: () -> Unit,
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(ComposeColor(0xB8090C11)),
        contentAlignment = Alignment.Center
    ) {
        Surface(
            shape = RoundedCornerShape(16.dp),
            color = ComposeColor(0xFF121822),
            tonalElevation = 8.dp,
            modifier = Modifier
                .width(340.dp)
                .padding(16.dp)
        ) {
            Column(
                modifier = Modifier.padding(22.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text(
                    text = "Exit Game?",
                    color = ComposeColor(0xFFF1F5F9),
                    fontSize = 19.sp,
                    fontWeight = FontWeight.Bold
                )
                Spacer(modifier = Modifier.height(8.dp))
                Text(
                    text = "Leave Rohan Racing Master? Your saved garage, vehicles, and credits remain safe on this device.",
                    color = ComposeColor(0xFF94A3B8),
                    fontSize = 13.sp,
                    textAlign = TextAlign.Center
                )
                Spacer(modifier = Modifier.height(20.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    OutlinedButton(
                        onClick = onResume,
                        modifier = Modifier.weight(1f)
                    ) {
                        Text(text = "Resume")
                    }
                    Button(
                        onClick = onExit,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = ComposeColor(0xFFDC2626),
                            contentColor = ComposeColor.White
                        ),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text(text = "Exit")
                    }
                }
            }
        }
    }
}

@Composable
private fun CrashRecoveryOverlay(onReload: () -> Unit) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(ComposeColor(0xFF090C11)),
        contentAlignment = Alignment.Center
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier.padding(24.dp)
        ) {
            Text(
                text = "Graphics Engine Restarted",
                color = ComposeColor(0xFFF1F5F9),
                fontSize = 20.sp,
                fontWeight = FontWeight.Bold
            )
            Spacer(modifier = Modifier.height(8.dp))
            Text(
                text = "Android freed graphics memory on this device. Tap below to resume cleanly.",
                color = ComposeColor(0xFF94A3B8),
                fontSize = 13.sp,
                textAlign = TextAlign.Center
            )
            Spacer(modifier = Modifier.height(18.dp))
            Button(onClick = onReload) {
                Text(text = "Reload Game")
            }
        }
    }
}
