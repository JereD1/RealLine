// Android side of RealLine's chat reading. The build copies this file into the generated
// Android project (see .github/workflows/android.yml).
//
// On desktop every chat source is a hidden browser window. Android apps have one window, so
// here each source is a web view kept behind the app's own screen, where it loads and runs
// like a visible page. "Open chat page" lays it over the app, in case a site wants a log-in
// or a check; most never need it (TikTok chat comes from the page's live data).
// The online-link relay (relay.html) runs in one more web view behind the app.
//
// Chat pages have no Tauri IPC, so the capture shim's calls go through RealLineBridge to
// the app's local server (http://127.0.0.1:<port>/bridge), with a per-launch token.
package app.realline.desktop

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.widget.ProgressBar
import android.content.res.ColorStateList
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

@InvokeArg
class SetupArgs {
  var port: Int = 0
  var token: String = ""
}

@InvokeArg
class OpenArgs {
  var id: String = ""
  var url: String = ""
  var script: String = ""
  var title: String = ""
  var visible: Boolean = false
}

@InvokeArg
class ShowArgs {
  var id: String = ""
  var visible: Boolean = false
}

@InvokeArg
class SourceArgs {
  var id: String = ""
  var url: String = ""
}

@InvokeArg
class RelayArgs {
  var url: String = ""
}

@InvokeArg
class BackgroundArgs {
  var count: Int = 0
}

@TauriPlugin
class CapturePlugin(private val activity: Activity) : Plugin(activity) {
  private val ui = Handler(Looper.getMainLooper())
  private val io = Executors.newSingleThreadExecutor()
  @Volatile private var port = 0
  @Volatile private var token = ""

  private var root: ViewGroup? = null
  private var behind: FrameLayout? = null
  private var sheet: LinearLayout? = null
  private var sheetTitle: TextView? = null
  private var sheetHint: TextView? = null
  private var sheetProgress: ProgressBar? = null
  private var loginId = ""
  private var askedNotifications = false
  private var sheetBody: FrameLayout? = null
  private var back: OnBackPressedCallback? = null
  private var shownId: String? = null
  private var relay: WebView? = null
  private val views = HashMap<String, WebView>()
  private val titles = HashMap<String, String>()
  private val pending = ArrayList<() -> Unit>()

  // ---------- commands (from Rust) ----------

  @Command
  fun setup(invoke: Invoke) {
    val a = invoke.parseArgs(SetupArgs::class.java)
    port = a.port
    token = a.token
    invoke.resolve()
  }

  @Command
  fun open(invoke: Invoke) {
    val a = invoke.parseArgs(OpenArgs::class.java)
    invoke.resolve()
    onUi { openSource(a) }
  }

  @Command
  fun show(invoke: Invoke) {
    val a = invoke.parseArgs(ShowArgs::class.java)
    invoke.resolve()
    onUi {
      if (a.visible) showSource(a.id) else if (shownId == a.id) hideSource(false)
    }
  }

  @Command
  fun reload(invoke: Invoke) {
    val a = invoke.parseArgs(SourceArgs::class.java)
    invoke.resolve()
    onUi { views[a.id]?.loadUrl(a.url) }
  }

  @Command
  fun close(invoke: Invoke) {
    val a = invoke.parseArgs(SourceArgs::class.java)
    invoke.resolve()
    onUi {
      if (shownId == a.id) hideSource(false)
      views.remove(a.id)?.let { wv ->
        (wv.parent as? ViewGroup)?.removeView(wv)
        wv.destroy()
      }
      titles.remove(a.id)
    }
  }

  @Command
  fun relay(invoke: Invoke) {
    val a = invoke.parseArgs(RelayArgs::class.java)
    invoke.resolve()
    onUi {
      val wv = relay ?: makeRelay()
      if (a.url.isEmpty()) wv.reload() else wv.loadUrl(a.url)
    }
  }

  /** Runs RealLine as a foreground service while it has sources, so chat keeps coming in the background. */
  @Command
  fun background(invoke: Invoke) {
    val a = invoke.parseArgs(BackgroundArgs::class.java)
    invoke.resolve()
    onUi {
      if (a.count > 0 && !askedNotifications && Build.VERSION.SDK_INT >= 33 &&
        activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
        askedNotifications = true
        activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 7002)
      }
      ChatService.update(activity, a.count)
    }
  }

  /** Whether battery saving leaves RealLine alone in the background. */
  @Command
  fun backgroundStatus(invoke: Invoke) {
    val pm = activity.getSystemService(Context.POWER_SERVICE) as PowerManager
    val ret = app.tauri.plugin.JSObject()
    ret.put("allowed", pm.isIgnoringBatteryOptimizations(activity.packageName))
    invoke.resolve(ret)
  }

  /** Asks Android to let RealLine run in the background without battery limits. */
  @Command
  fun allowBackground(invoke: Invoke) {
    invoke.resolve()
    onUi {
      try {
        @SuppressLint("BatteryLife")
        val ask = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + activity.packageName))
        activity.startActivity(ask)
      } catch (e: Exception) {
        try { activity.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) } catch (e2: Exception) {}
      }
    }
  }

  /** Whether there is a TikTok login. The cookie itself never leaves this code. */
  @Command
  fun tiktokAccount(invoke: Invoke) {
    val ret = app.tauri.plugin.JSObject()
    ret.put("loggedIn", tiktokLoggedIn())
    invoke.resolve(ret)
  }

  /** Opens TikTok's own login page over the app; it closes by itself after the login. */
  @Command
  fun tiktokLogin(invoke: Invoke) {
    val a = invoke.parseArgs(OpenArgs::class.java)
    invoke.resolve()
    onUi { openLogin(a) }
  }

  /** Forgets the TikTok login: every tiktok.com cookie gets an end date in the past. */
  @Command
  fun tiktokLogout(invoke: Invoke) {
    val cookies = CookieManager.getInstance()
    val names = (cookies.getCookie(TIKTOK) ?: "").split(";").map { it.substringBefore("=").trim() }.filter { it.isNotEmpty() }
    val gone = "Max-Age=0; Path=/; Secure"
    names.forEach {
      cookies.setCookie(TIKTOK, "$it=; $gone")
      cookies.setCookie(TIKTOK, "$it=; Domain=.tiktok.com; $gone")
      cookies.setCookie(TIKTOK, "$it=; Domain=.www.tiktok.com; $gone")
    }
    cookies.flush()
    invoke.resolve()
  }

  /** Opens one of RealLine's web pages (the app only sends its own) in the phone's browser. */
  @Command
  fun openLink(invoke: Invoke) {
    val a = invoke.parseArgs(RelayArgs::class.java)
    invoke.resolve()
    onUi {
      try { activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(a.url))) } catch (e: Exception) {}
    }
  }

  // ---------- views ----------

  override fun load(webView: WebView) {
    ui.post { attach(webView.parent as? ViewGroup) }
  }

  // The app's own screen pauses when the phone locks or the user switches apps; RealLine's
  // chat pages and relay must not. Nothing should pause them, but make sure.
  override fun onPause() = keepRunning()
  override fun onStop() = keepRunning()

  private fun keepRunning() {
    ui.post {
      views.values.forEach { it.onResume() }
      relay?.onResume()
      (relay ?: views.values.firstOrNull())?.resumeTimers()
    }
  }

  /** Runs on the UI thread once the app's screen exists (commands can arrive before it does). */
  private fun onUi(block: () -> Unit) {
    ui.post {
      if (root == null) attach(null)
      if (root == null) pending.add(block) else block()
    }
  }

  private fun attach(parent: ViewGroup?) {
    if (root != null) return
    val r = parent ?: activity.findViewById<ViewGroup>(android.R.id.content)?.takeIf { it.childCount > 0 }
    if (r == null) {
      ui.postDelayed({ attach(null) }, 300)
      return
    }
    root = r

    // Chat pages and the relay live behind the app's screen.
    val host = FrameLayout(activity)
    r.addView(host, 0, ViewGroup.LayoutParams(MATCH, MATCH))
    behind = host

    // "Open chat page": the chat page over the app, under a header in RealLine's style.
    val bar = LinearLayout(activity).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setBackgroundColor(SURFACE)
      setPadding(dp(4), dp(8), dp(12), dp(8))
    }
    val close = TextView(activity).apply {
      text = "\u2715"
      setTextColor(TEXT_2)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
      gravity = Gravity.CENTER
      contentDescription = "Close chat page"
      setOnClickListener { hideSource(true) }
    }
    bar.addView(close, LinearLayout.LayoutParams(dp(44), dp(44)))
    val texts = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(4), 0, dp(12), 0) }
    val title = TextView(activity).apply {
      setTextColor(TEXT)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
      typeface = Typeface.DEFAULT_BOLD
      maxLines = 1
    }
    val hint = TextView(activity).apply {
      text = "Log in or finish the check, then tap Done"
      setTextColor(TEXT_2)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
      maxLines = 1
    }
    texts.addView(title)
    texts.addView(hint)
    bar.addView(texts, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
    val done = TextView(activity).apply {
      text = "Done"
      setTextColor(Color.WHITE)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
      typeface = Typeface.DEFAULT_BOLD
      gravity = Gravity.CENTER
      setPadding(dp(18), 0, dp(18), 0)
      background = GradientDrawable().apply { setColor(ACCENT); cornerRadius = dp(8).toFloat() }
      setOnClickListener { hideSource(true) }
    }
    bar.addView(done, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(38)))
    val progress = ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal).apply {
      isIndeterminate = false
      max = 100
      progressTintList = ColorStateList.valueOf(ACCENT)
      progressBackgroundTintList = ColorStateList.valueOf(SURFACE)
      visibility = View.GONE
    }
    val line = View(activity).apply { setBackgroundColor(LINE) }
    val body = FrameLayout(activity)
    val s = LinearLayout(activity).apply {
      orientation = LinearLayout.VERTICAL
      setBackgroundColor(SURFACE)
      isClickable = true
      visibility = View.GONE
      addView(bar, LinearLayout.LayoutParams(MATCH, ViewGroup.LayoutParams.WRAP_CONTENT))
      addView(line, LinearLayout.LayoutParams(MATCH, 1))
      addView(progress, LinearLayout.LayoutParams(MATCH, dp(3)))
      addView(body, LinearLayout.LayoutParams(MATCH, 0, 1f))
    }
    ViewCompat.setOnApplyWindowInsetsListener(s) { v, insets ->
      val b = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
      v.setPadding(b.left, b.top, b.right, b.bottom)
      insets
    }
    r.addView(s, ViewGroup.LayoutParams(MATCH, MATCH))
    sheet = s
    sheetTitle = title
    sheetHint = hint
    sheetBody = body
    sheetProgress = progress

    val cb = object : OnBackPressedCallback(false) {
      override fun handleOnBackPressed() {
        hideSource(true)
      }
    }
    (activity as? ComponentActivity)?.onBackPressedDispatcher?.addCallback(cb)
    back = cb

    val todo = ArrayList(pending)
    pending.clear()
    todo.forEach { it() }
  }

  @SuppressLint("JavascriptInterface")
  private fun openSource(a: OpenArgs) {
    if (views.containsKey(a.id)) {
      if (a.visible) showSource(a.id)
      return
    }
    val wv = makeWebView(true)
    wv.addJavascriptInterface(Bridge(a.id, wv), "RealLineBridge")
    val atStart = WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
    if (atStart) {
      WebViewCompat.addDocumentStartJavaScript(wv, a.script, setOf("*"))
    }
    wv.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        // Stay on web pages; links to other apps (intent:, market:, ...) go nowhere.
        val scheme = request.url.scheme ?: return true
        return scheme != "http" && scheme != "https"
      }

      override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
        if (!atStart) view.evaluateJavascript(a.script, null)
      }
    }
    behind?.addView(wv, 0, ViewGroup.LayoutParams(MATCH, MATCH))
    views[a.id] = wv
    titles[a.id] = a.title
    wv.loadUrl(a.url)
    if (a.visible) showSource(a.id)
  }

  private fun tiktokLoggedIn(): Boolean =
    (CookieManager.getInstance().getCookie(TIKTOK) ?: "").split(";").any {
      val c = it.trim()
      c.startsWith("sessionid=") && c.length > "sessionid=".length
    }

  /** The login page is a plain web view: no RealLine script and no bridge to the app. */
  private fun openLogin(a: OpenArgs) {
    if (views.containsKey(a.id)) {
      showSource(a.id)
      return
    }
    val wv = makeWebView(true)
    wv.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        val scheme = request.url.scheme ?: return true
        return scheme != "http" && scheme != "https"
      }
    }
    behind?.addView(wv, 0, ViewGroup.LayoutParams(MATCH, MATCH))
    views[a.id] = wv
    titles[a.id] = a.title
    loginId = a.id
    wv.loadUrl(a.url)
    showSource(a.id)
    watchLogin(wv)
  }

  private fun watchLogin(wv: WebView) {
    ui.postDelayed({
      if (views[loginId] === wv) {
        // Once logged in, give TikTok a moment to finish saving it.
        if (tiktokLoggedIn()) ui.postDelayed({ if (views[loginId] === wv) hideSource(true) }, 1500)
        else watchLogin(wv)
      }
    }, 1000)
  }

  /** The login page was put away: drop it and tell the app whether there is a login now. */
  private fun closeLogin(id: String) {
    val wv = views.remove(id) ?: return
    titles.remove(id)
    loginId = ""
    (wv.parent as? ViewGroup)?.removeView(wv)
    wv.destroy()
    CookieManager.getInstance().flush()
    val loggedIn = tiktokLoggedIn()
    io.execute { post(id, "tiktok_account", "{\"loggedIn\":$loggedIn}") }
  }

  private fun showSource(id: String) {
    val wv = views[id] ?: return
    val s = sheet ?: return
    if (shownId == id) return
    if (shownId != null) hideSource(true)
    (wv.parent as? ViewGroup)?.removeView(wv)
    sheetBody?.addView(wv, ViewGroup.LayoutParams(MATCH, MATCH))
    sheetTitle?.text = titles[id] ?: ""
    sheetHint?.text = if (id == loginId) "This is TikTok's page. It closes when you're logged in" else "Log in or finish the check, then tap Done"
    shownId = id
    s.visibility = View.VISIBLE
    s.bringToFront()
    ViewCompat.requestApplyInsets(s)
    back?.isEnabled = true
  }

  /** Puts the shown chat page back behind the app; `tell` lets the app know (Done or Back). */
  private fun hideSource(tell: Boolean) {
    val id = shownId ?: return
    val s = sheet ?: return
    views[id]?.let { wv ->
      (activity.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager)
        ?.hideSoftInputFromWindow(wv.windowToken, 0)
      sheetBody?.removeView(wv)
      behind?.addView(wv, 0, ViewGroup.LayoutParams(MATCH, MATCH))
    }
    shownId = null
    s.visibility = View.GONE
    back?.isEnabled = false
    if (id == loginId) {
      closeLogin(id)
      return
    }
    if (tell) {
      io.execute { post(id, "set_visible", "{\"visible\":false}") }
    }
  }

  @SuppressLint("SetJavaScriptEnabled")
  private fun makeWebView(desktop: Boolean): WebView {
    val wv = LiveWebView(activity)
    val s = wv.settings
    s.javaScriptEnabled = true
    s.domStorageEnabled = true
    s.javaScriptCanOpenWindowsAutomatically = false
    s.setSupportMultipleWindows(false)
    if (desktop) {
      // The capture scripts read the desktop version of each chat site.
      s.userAgentString = desktopAgent(s.userAgentString)
      s.mediaPlaybackRequiresUserGesture = true
      s.useWideViewPort = true
      s.loadWithOverviewMode = true
      s.builtInZoomControls = true
      s.displayZoomControls = false
    }
    wv.webChromeClient = object : WebChromeClient() {
      override fun onProgressChanged(view: WebView, newProgress: Int) {
        val bar = sheetProgress ?: return
        if (shownId == null || views[shownId!!] !== view) return
        bar.progress = newProgress
        bar.visibility = if (newProgress in 1..99) View.VISIBLE else View.GONE
      }
    }
    // Hidden chat pages keep full priority, so Android doesn't slow them down.
    if (Build.VERSION.SDK_INT >= 26) wv.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
    CookieManager.getInstance().setAcceptCookie(true)
    CookieManager.getInstance().setAcceptThirdPartyCookies(wv, true)
    return wv
  }

  private fun makeRelay(): WebView {
    val wv = makeWebView(false)
    wv.webViewClient = WebViewClient()
    behind?.addView(wv, 0, ViewGroup.LayoutParams(MATCH, MATCH))
    relay = wv
    return wv
  }

  private fun desktopAgent(mobile: String): String {
    val major = Regex("Chrome/(\\d+)").find(mobile)?.groupValues?.get(1) ?: "131"
    return "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/$major.0.0.0 Safari/537.36"
  }

  private fun dp(v: Int): Int = (v * activity.resources.displayMetrics.density).toInt()

  // ---------- bridge (chat page -> app) ----------

  inner class Bridge(private val source: String, private val view: WebView) {
    @JavascriptInterface
    fun invoke(id: Int, cmd: String, args: String) {
      io.execute {
        val reply = post(source, cmd, args)
        ui.post { view.evaluateJavascript("window.__reallineBridgeReply&&window.__reallineBridgeReply($id,$reply)", null) }
      }
    }
  }

  /** Sends one call to the app's local server; returns its JSON reply {ok, value}. */
  private fun post(source: String, cmd: String, args: String): String {
    val failed = "{\"ok\":false,\"value\":\"RealLine isn't reachable\"}"
    if (port == 0) return failed
    return try {
      val parsedArgs = try { JSONObject(args) } catch (e: Exception) { JSONObject() }
      val body = JSONObject().put("source", source).put("cmd", cmd).put("args", parsedArgs).toString()
      val c = URL("http://127.0.0.1:$port/bridge").openConnection() as HttpURLConnection
      c.requestMethod = "POST"
      c.doOutput = true
      c.connectTimeout = 3000
      c.readTimeout = 10000
      c.setRequestProperty("Content-Type", "application/json")
      c.setRequestProperty("X-RealLine-Token", token)
      c.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
      val code = c.responseCode
      val text = (if (code in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
      c.disconnect()
      if (code == 200) JSONObject(text).toString() else failed
    } catch (e: Exception) {
      failed
    }
  }

  companion object {
    private const val TIKTOK = "https://www.tiktok.com/"
    private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
    // RealLine's colours (app/ui/style.css)
    private val SURFACE = Color.rgb(0x11, 0x11, 0x14)
    private val LINE = Color.rgb(0x23, 0x23, 0x28)
    private val TEXT = Color.rgb(0xed, 0xed, 0xf0)
    private val TEXT_2 = Color.rgb(0xa1, 0xa1, 0xaa)
    private val ACCENT = Color.rgb(0x4f, 0x46, 0xe5)
  }
}

/**
 * A web view that keeps behaving like a page on screen when the app is in the background or
 * the phone is locked. Normally Android tells a web view its window went away, and Chrome then
 * throttles or stops the page, which drops the chat connection. Chat pages sit out of sight
 * anyway, so they're always told they're shown.
 */
class LiveWebView(context: Context) : WebView(context) {
  override fun onWindowVisibilityChanged(visibility: Int) {
    super.onWindowVisibilityChanged(View.VISIBLE)
  }

  override fun onVisibilityChanged(changedView: View, visibility: Int) {
    super.onVisibilityChanged(changedView, View.VISIBLE)
  }
}
