// Android side of RealLine's chat reading. The build copies this file into the generated
// Android project (see .github/workflows/android.yml).
//
// On desktop every chat source is a hidden browser window. Android apps have one window, so
// here each source is a web view kept behind the app's own screen, where it loads and runs
// like a visible page. "Show window" lays it over the app with a Done bar, for logging in.
// The online-link relay (relay.html) runs in one more web view behind the app.
//
// Chat pages have no Tauri IPC, so the capture shim's calls go through RealLineBridge to
// the app's local server (http://127.0.0.1:<port>/bridge), with a per-launch token.
package app.realline.desktop

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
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
import android.widget.Button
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

  // ---------- views ----------

  override fun load(webView: WebView) {
    ui.post { attach(webView.parent as? ViewGroup) }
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

    // "Show window": the chat page over the app, under a bar with the source name and Done.
    val bar = LinearLayout(activity).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setBackgroundColor(Color.rgb(17, 17, 27))
      setPadding(dp(16), dp(6), dp(8), dp(6))
    }
    val title = TextView(activity).apply {
      setTextColor(Color.WHITE)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
      maxLines = 1
    }
    bar.addView(title, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
    val done = Button(activity).apply {
      text = "Done"
      isAllCaps = false
      setOnClickListener { hideSource(true) }
    }
    bar.addView(done, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))
    val body = FrameLayout(activity)
    val s = LinearLayout(activity).apply {
      orientation = LinearLayout.VERTICAL
      setBackgroundColor(Color.rgb(11, 11, 18))
      isClickable = true
      visibility = View.GONE
      addView(bar, LinearLayout.LayoutParams(MATCH, ViewGroup.LayoutParams.WRAP_CONTENT))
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
    sheetBody = body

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

  private fun showSource(id: String) {
    val wv = views[id] ?: return
    val s = sheet ?: return
    if (shownId == id) return
    if (shownId != null) hideSource(true)
    (wv.parent as? ViewGroup)?.removeView(wv)
    sheetBody?.addView(wv, ViewGroup.LayoutParams(MATCH, MATCH))
    sheetTitle?.text = titles[id] ?: ""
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
    if (tell) {
      io.execute { post(id, "set_visible", "{\"visible\":false}") }
    }
  }

  @SuppressLint("SetJavaScriptEnabled")
  private fun makeWebView(desktop: Boolean): WebView {
    val wv = WebView(activity)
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
    wv.webChromeClient = WebChromeClient()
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
    private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
  }
}
