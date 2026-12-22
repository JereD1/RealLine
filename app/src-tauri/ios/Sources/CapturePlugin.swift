// iPhone side of RealLine's chat reading, the counterpart of android/CapturePlugin.kt.
// build.rs compiles this package and links it into the app.
//
// On desktop every chat source is a hidden browser window. An iPhone app has one screen, so
// here each source is a web view kept behind the app's own screen, where it loads and runs
// like a visible page. "Open chat page" lays it over the app, in case a site wants a log-in
// or a check; most never need it (TikTok chat comes from the page's live data).
// The online-link relay (relay.html) runs in one more web view behind the app.
//
// Chat pages have no Tauri IPC, so the capture shim's calls (mobile-bridge.js) arrive at the
// "realline" message handler and go on to the app's local server
// (http://127.0.0.1:<port>/bridge), with a per-launch token.
//
// iOS pauses apps soon after they leave the screen, and offers no way for an app to keep
// web pages running in the background, so chat is read while RealLine is open. When it comes
// back after more than half a minute away, the chat pages and the relay are loaded again.

import Tauri
import UIKit
import WebKit

struct SetupArgs: Decodable {
  let port: Int
  let token: String
}

struct OpenArgs: Decodable {
  let id: String
  let url: String
  let script: String
  let title: String
  let visible: Bool
}

struct ShowArgs: Decodable {
  let id: String
  let visible: Bool
}

struct SourceArgs: Decodable {
  let id: String
  let url: String?
}

struct RelayArgs: Decodable {
  let url: String
}

struct BackgroundArgs: Decodable {
  let count: Int
}

struct LoginArgs: Decodable {
  let id: String
  let url: String
  let title: String
}

struct LinkArgs: Decodable {
  let url: String
}

/// Passes chat page calls to the plugin without the web view keeping the plugin alive.
final class BridgeHandler: NSObject, WKScriptMessageHandler {
  weak var plugin: CapturePlugin?
  let source: String

  init(plugin: CapturePlugin, source: String) {
    self.plugin = plugin
    self.source = source
  }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    guard message.frameInfo.isMainFrame,
      let body = message.body as? [String: Any],
      let id = (body["id"] as? NSNumber)?.intValue,
      let cmd = body["cmd"] as? String
    else { return }
    let args = body["args"] as? String ?? "{}"
    plugin?.post(source: source, cmd: cmd, args: args) { [weak view = message.webView] reply in
      DispatchQueue.main.async {
        view?.evaluateJavaScript(
          "window.__reallineBridgeReply&&window.__reallineBridgeReply(\(id),\(reply))", completionHandler: nil)
      }
    }
  }
}

class CapturePlugin: Plugin, WKNavigationDelegate, WKUIDelegate {
  // Bridge calls go out one at a time, in order, on this queue (chat messages keep their order).
  private let io = DispatchQueue(label: "app.realline.bridge")
  private var port = 0  // only used on `io`
  private var token = ""  // only used on `io`

  private weak var appView: WKWebView?
  private var host: UIView?
  private var behind: UIView?
  private var sheet: UIView?
  private var sheetTitle: UILabel?
  private var sheetHint: UILabel?
  private var sheetBody: UIView?
  private var sheetProgress: UIProgressView?
  private var progressWatch: NSKeyValueObservation?
  private var attachScheduled = false
  private var shownId: String?
  private var loginId = ""
  private var relayView: WKWebView?
  private var views: [String: WKWebView] = [:]
  private var titles: [String: String] = [:]
  private var pending: [() -> Void] = []

  private var sourceCount = 0
  private var backgroundTask: UIBackgroundTaskIdentifier = .invalid
  private var wentAway: Date?

  override init() {
    super.init()
    let nc = NotificationCenter.default
    nc.addObserver(self, selector: #selector(didEnterBackground), name: UIApplication.didEnterBackgroundNotification, object: nil)
    nc.addObserver(self, selector: #selector(willEnterForeground), name: UIApplication.willEnterForegroundNotification, object: nil)
  }

  // ---------- commands (from Rust; they arrive on Tauri's IPC queue) ----------

  @objc public func setup(_ invoke: Invoke) throws {
    let a = try invoke.parseArgs(SetupArgs.self)
    io.async {
      self.port = a.port
      self.token = a.token
    }
    invoke.resolve()
  }

  @objc public func open(_ invoke: Invoke) throws {
    let a = try invoke.parseArgs(OpenArgs.self)
    invoke.resolve()
    onMain { self.openSource(a) }
  }

  @objc public func show(_ invoke: Invoke) throws {
    let a = try invoke.parseArgs(ShowArgs.self)
    invoke.resolve()
    onMain {
      if a.visible {
        self.showSource(a.id)
      } else if self.shownId == a.id {
        self.hideSource(tell: false)
      }
    }
  }

  @objc public func reload(_ invoke: Invoke) throws {
    let a = try invoke.parseArgs(SourceArgs.self)
    invoke.resolve()
    onMain {
      guard let wv = self.views[a.id] else { return }
      if let s = a.url, let url = URL(string: s) {
        wv.load(URLRequest(url: url))
      } else {
        wv.reload()
      }
    }
  }

  @objc public func close(_ invoke: Invoke) throws {
    let a = try invoke.parseArgs(SourceArgs.self)
    invoke.resolve()
    onMain {
      if self.shownId == a.id { self.hideSource(tell: false) }
      if let wv = self.views.removeValue(forKey: a.id) {
        wv.stopLoading()
        wv.configuration.userContentController.removeScriptMessageHandler(forName: "realline")
        wv.navigationDelegate = nil
        wv.uiDelegate = nil
        wv.removeFromSuperview()
      }
      self.titles.removeValue(forKey: a.id)
    }
  }

  @objc public func relay(_ invoke: Invoke) throws {
    let a = try invoke.parseArgs(RelayArgs.self)
    invoke.resolve()
    onMain {
      let wv = self.relayView ?? self.makeRelay()
      if a.url.isEmpty {
        wv.reload()
      } else if let url = URL(string: a.url) {
        wv.load(URLRequest(url: url))
      }
    }
  }

  /// How many sources there are. With any, RealLine asks iOS for its extra time after
  /// switching away, so a quick look at another app doesn't drop chat.
  @objc public func background(_ invoke: Invoke) throws {
    let a = try invoke.parseArgs(BackgroundArgs.self)
    invoke.resolve()
    DispatchQueue.main.async { self.sourceCount = a.count }
  }

  /// There is no battery setting to allow on iPhone.
  @objc public func backgroundStatus(_ invoke: Invoke) {
    let ret: JsonObject = ["allowed": true]
    invoke.resolve(ret)
  }

  @objc public func allowBackground(_ invoke: Invoke) {
    invoke.resolve()
  }

  /// Whether there is a TikTok login. The cookie itself never leaves this code.
  @objc public func tiktokAccount(_ invoke: Invoke) {
    tiktokCookies { cookies in
      let ret: JsonObject = ["loggedIn": Self.hasLogin(cookies)]
      invoke.resolve(ret)
    }
  }

  /// Opens TikTok's own login page over the app; it closes by itself after the login.
  @objc public func tiktokLogin(_ invoke: Invoke) throws {
    let a = try invoke.parseArgs(LoginArgs.self)
    invoke.resolve()
    onMain { self.openLogin(a) }
  }

  /// Forgets the TikTok login.
  @objc public func tiktokLogout(_ invoke: Invoke) {
    tiktokCookies { cookies in
      let store = WKWebsiteDataStore.default().httpCookieStore
      let left = DispatchGroup()
      for cookie in cookies {
        left.enter()
        store.delete(cookie) { left.leave() }
      }
      left.notify(queue: .main) { invoke.resolve() }
    }
  }

  /// Opens a web page in Safari (Rust only sends RealLine's own pages).
  @objc public func openLink(_ invoke: Invoke) throws {
    let a = try invoke.parseArgs(LinkArgs.self)
    invoke.resolve()
    guard let url = URL(string: a.url), url.scheme == "https" else { return }
    DispatchQueue.main.async { UIApplication.shared.open(url) }
  }

  // ---------- leaving and coming back ----------

  @objc private func didEnterBackground() {
    wentAway = Date()
    guard sourceCount > 0, backgroundTask == .invalid else { return }
    backgroundTask = UIApplication.shared.beginBackgroundTask(withName: "Read live chat") { [weak self] in
      self?.endBackgroundTask()
    }
  }

  @objc private func willEnterForeground() {
    endBackgroundTask()
    guard let away = wentAway else { return }
    wentAway = nil
    // iOS paused the pages while RealLine was away; their live connections are likely gone.
    if Date().timeIntervalSince(away) > 30 {
      relayView?.reload()
      for (id, wv) in views where id != shownId {
        wv.reload()
      }
    }
  }

  private func endBackgroundTask() {
    if backgroundTask != .invalid {
      UIApplication.shared.endBackgroundTask(backgroundTask)
      backgroundTask = .invalid
    }
  }

  // ---------- views ----------

  override func load(webview: WKWebView) {
    DispatchQueue.main.async {
      self.appView = webview
      self.attach()
    }
  }

  /// Runs on the main thread once the app's screen exists (commands can arrive before it does).
  private func onMain(_ block: @escaping () -> Void) {
    DispatchQueue.main.async {
      if self.host == nil { self.attach() }
      if self.host == nil { self.pending.append(block) } else { block() }
    }
  }

  private func attach() {
    if host != nil { return }
    guard let parent = appView?.superview ?? Self.rootView() else {
      if !attachScheduled {
        attachScheduled = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) {
          self.attachScheduled = false
          self.attach()
        }
      }
      return
    }
    host = parent

    // Chat pages and the relay live behind the app's screen.
    let b = UIView(frame: parent.bounds)
    b.autoresizingMask = UIView.AutoresizingMask([.flexibleWidth, .flexibleHeight])
    b.isUserInteractionEnabled = false
    parent.insertSubview(b, at: 0)
    behind = b

    // "Open chat page": the chat page over the app, under a header in RealLine's style.
    let close = UIButton(type: .system)
    close.setTitle("\u{2715}", for: .normal)
    close.setTitleColor(Self.text2, for: .normal)
    close.titleLabel?.font = .systemFont(ofSize: 18)
    close.accessibilityLabel = "Close chat page"
    close.addTarget(self, action: #selector(closeTapped), for: .touchUpInside)
    close.widthAnchor.constraint(equalToConstant: 44).isActive = true
    close.heightAnchor.constraint(equalToConstant: 44).isActive = true

    let title = UILabel()
    title.textColor = Self.text
    title.font = .boldSystemFont(ofSize: 16)
    let hint = UILabel()
    hint.text = "Log in or finish the check, then tap Done"
    hint.textColor = Self.text2
    hint.font = .systemFont(ofSize: 12)
    let texts = UIStackView(arrangedSubviews: [title, hint])
    texts.axis = .vertical
    texts.spacing = 1
    texts.setContentHuggingPriority(.defaultLow, for: .horizontal)
    texts.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

    let done = UIButton(type: .custom)
    done.setTitle("Done", for: .normal)
    done.setTitleColor(.white, for: .normal)
    done.titleLabel?.font = .boldSystemFont(ofSize: 14)
    done.backgroundColor = Self.accent
    done.layer.cornerRadius = 8
    done.contentEdgeInsets = UIEdgeInsets(top: 0, left: 18, bottom: 0, right: 18)
    done.addTarget(self, action: #selector(closeTapped), for: .touchUpInside)
    done.heightAnchor.constraint(equalToConstant: 38).isActive = true
    done.setContentHuggingPriority(.required, for: .horizontal)
    done.setContentCompressionResistancePriority(.required, for: .horizontal)

    let bar = UIStackView(arrangedSubviews: [close, texts, done])
    bar.axis = .horizontal
    bar.alignment = .center
    bar.spacing = 4
    bar.isLayoutMarginsRelativeArrangement = true
    bar.layoutMargins = UIEdgeInsets(top: 8, left: 4, bottom: 8, right: 12)

    let line = UIView()
    line.backgroundColor = Self.line
    line.heightAnchor.constraint(equalToConstant: 1).isActive = true

    let progress = UIProgressView(progressViewStyle: .bar)
    progress.progressTintColor = Self.accent
    progress.trackTintColor = Self.surface
    progress.heightAnchor.constraint(equalToConstant: 3).isActive = true
    progress.alpha = 0

    let body = UIView()
    body.backgroundColor = Self.surface

    let column = UIStackView(arrangedSubviews: [bar, line, progress, body])
    column.axis = .vertical
    column.translatesAutoresizingMaskIntoConstraints = false

    let s = UIView()
    s.backgroundColor = Self.surface
    s.isHidden = true
    s.translatesAutoresizingMaskIntoConstraints = false
    s.addSubview(column)
    parent.addSubview(s)
    let safe = s.safeAreaLayoutGuide
    NSLayoutConstraint.activate([
      s.leadingAnchor.constraint(equalTo: parent.leadingAnchor),
      s.trailingAnchor.constraint(equalTo: parent.trailingAnchor),
      s.topAnchor.constraint(equalTo: parent.topAnchor),
      s.bottomAnchor.constraint(equalTo: parent.bottomAnchor),
      column.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
      column.trailingAnchor.constraint(equalTo: safe.trailingAnchor),
      column.topAnchor.constraint(equalTo: safe.topAnchor),
      column.bottomAnchor.constraint(equalTo: safe.bottomAnchor),
    ])
    sheet = s
    sheetTitle = title
    sheetHint = hint
    sheetBody = body
    sheetProgress = progress

    let todo = pending
    pending.removeAll()
    todo.forEach { $0() }
  }

  /// The app's screen, if the app's web view wasn't handed to `load` (it normally is).
  private static func rootView() -> UIView? {
    for scene in UIApplication.shared.connectedScenes {
      guard let windows = (scene as? UIWindowScene)?.windows else { continue }
      if let view = (windows.first(where: { $0.isKeyWindow }) ?? windows.first)?.rootViewController?.view {
        return view
      }
    }
    return nil
  }

  @objc private func closeTapped() {
    hideSource(tell: true)
  }

  private func openSource(_ a: OpenArgs) {
    if views[a.id] != nil {
      if a.visible { showSource(a.id) }
      return
    }
    guard let behind = behind else { return }
    let config = makeConfig()
    let scripts = config.userContentController
    scripts.addUserScript(WKUserScript(source: a.script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    scripts.add(BridgeHandler(plugin: self, source: a.id), name: "realline")
    // The capture scripts read the desktop version of each chat site.
    config.defaultWebpagePreferences.preferredContentMode = .desktop
    let wv = WKWebView(frame: behind.bounds, configuration: config)
    wv.customUserAgent = Self.desktopAgent
    wv.navigationDelegate = self
    wv.uiDelegate = self
    wv.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    behind.insertSubview(wv, at: 0)
    views[a.id] = wv
    titles[a.id] = a.title
    if let url = URL(string: a.url) {
      wv.load(URLRequest(url: url))
    }
    if a.visible { showSource(a.id) }
  }

  private func tiktokCookies(_ done: @escaping ([HTTPCookie]) -> Void) {
    DispatchQueue.main.async {
      WKWebsiteDataStore.default().httpCookieStore.getAllCookies { cookies in
        done(cookies.filter { $0.domain == "tiktok.com" || $0.domain.hasSuffix(".tiktok.com") })
      }
    }
  }

  private static func hasLogin(_ cookies: [HTTPCookie]) -> Bool {
    return cookies.contains { $0.name == "sessionid" && !$0.value.isEmpty }
  }

  /// The login page is a plain web view: no RealLine script and no bridge to the app.
  private func openLogin(_ a: LoginArgs) {
    if views[a.id] != nil {
      showSource(a.id)
      return
    }
    guard let behind = behind, let url = URL(string: a.url) else { return }
    let config = makeConfig()
    config.defaultWebpagePreferences.preferredContentMode = .desktop
    let wv = WKWebView(frame: behind.bounds, configuration: config)
    wv.customUserAgent = Self.desktopAgent
    wv.navigationDelegate = self
    wv.uiDelegate = self
    wv.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    behind.insertSubview(wv, at: 0)
    views[a.id] = wv
    titles[a.id] = a.title
    loginId = a.id
    wv.load(URLRequest(url: url))
    showSource(a.id)
    watchLogin(wv)
  }

  private func watchLogin(_ wv: WKWebView) {
    DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self, weak wv] in
      guard let self = self, let wv = wv, self.views[self.loginId] === wv else { return }
      self.tiktokCookies { cookies in
        guard self.views[self.loginId] === wv else { return }
        guard Self.hasLogin(cookies) else {
          self.watchLogin(wv)
          return
        }
        // Give TikTok a moment to finish saving the login.
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
          if self.views[self.loginId] === wv { self.hideSource(tell: true) }
        }
      }
    }
  }

  /// The login page was put away: drop it and tell the app whether there is a login now.
  private func closeLogin(_ id: String) {
    guard let wv = views.removeValue(forKey: id) else { return }
    titles.removeValue(forKey: id)
    loginId = ""
    wv.stopLoading()
    wv.navigationDelegate = nil
    wv.uiDelegate = nil
    wv.removeFromSuperview()
    tiktokCookies { cookies in
      self.post(source: id, cmd: "tiktok_account", args: "{\"loggedIn\":\(Self.hasLogin(cookies))}", done: nil)
    }
  }

  private func showSource(_ id: String) {
    guard let wv = views[id], let s = sheet, let body = sheetBody, shownId != id else { return }
    if shownId != nil { hideSource(tell: true) }
    wv.removeFromSuperview()
    wv.translatesAutoresizingMaskIntoConstraints = false
    body.addSubview(wv)
    NSLayoutConstraint.activate([
      wv.leadingAnchor.constraint(equalTo: body.leadingAnchor),
      wv.trailingAnchor.constraint(equalTo: body.trailingAnchor),
      wv.topAnchor.constraint(equalTo: body.topAnchor),
      wv.bottomAnchor.constraint(equalTo: body.bottomAnchor),
    ])
    sheetTitle?.text = titles[id] ?? ""
    sheetHint?.text = id == loginId ? "This is TikTok's page. It closes when you're logged in" : "Log in or finish the check, then tap Done"
    shownId = id
    s.isHidden = false
    host?.bringSubviewToFront(s)
    showProgress(wv.estimatedProgress, loading: wv.isLoading)
    progressWatch = wv.observe(\.estimatedProgress, options: [.new]) { [weak self] view, _ in
      DispatchQueue.main.async { self?.showProgress(view.estimatedProgress, loading: view.isLoading) }
    }
  }

  private func showProgress(_ value: Double, loading: Bool) {
    guard let bar = sheetProgress else { return }
    bar.setProgress(Float(value), animated: true)
    bar.alpha = loading && value < 1 ? 1 : 0
  }

  /// Puts the shown chat page back behind the app; `tell` lets the app know (✕ or Done).
  private func hideSource(tell: Bool) {
    guard let id = shownId, let s = sheet else { return }
    progressWatch = nil
    if let wv = views[id], let behind = behind {
      wv.endEditing(true)
      wv.removeFromSuperview()
      wv.translatesAutoresizingMaskIntoConstraints = true
      wv.frame = behind.bounds
      wv.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      behind.insertSubview(wv, at: 0)
    }
    shownId = nil
    s.isHidden = true
    sheetProgress?.alpha = 0
    if id == loginId {
      closeLogin(id)
      return
    }
    if tell {
      post(source: id, cmd: "set_visible", args: "{\"visible\":false}", done: nil)
    }
  }

  private func makeConfig() -> WKWebViewConfiguration {
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .default()
    config.userContentController = WKUserContentController()
    config.allowsInlineMediaPlayback = true
    config.mediaTypesRequiringUserActionForPlayback = .all
    return config
  }

  private func makeRelay() -> WKWebView {
    let wv = WKWebView(frame: behind?.bounds ?? .zero, configuration: makeConfig())
    wv.navigationDelegate = self
    wv.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    behind?.insertSubview(wv, at: 0)
    relayView = wv
    return wv
  }

  // ---------- navigation ----------

  func webView(
    _ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    // Stay on web pages; links to other apps (itms:, tel:, ...) go nowhere.
    let scheme = navigationAction.request.url?.scheme?.lowercased() ?? ""
    decisionHandler(["http", "https", "about", "blob", "data"].contains(scheme) ? .allow : .cancel)
  }

  /// Links that would open a new window open in the same page instead.
  func webView(
    _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
    for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures
  ) -> WKWebView? {
    if navigationAction.targetFrame == nil {
      webView.load(navigationAction.request)
    }
    return nil
  }

  /// iOS can stop a page's process to free memory; load it again.
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    webView.reload()
  }

  // ---------- bridge (chat page -> app) ----------

  /// Sends one call to the app's local server and hands its JSON reply {ok, value} to `done`.
  func post(source: String, cmd: String, args: String, done: ((String) -> Void)?) {
    io.async {
      let reply = self.send(source: source, cmd: cmd, args: args)
      done?(reply)
    }
  }

  /// Runs on `io`.
  private func send(source: String, cmd: String, args: String) -> String {
    let failed = "{\"ok\":false,\"value\":\"RealLine isn't reachable\"}"
    guard port != 0, let url = URL(string: "http://127.0.0.1:\(port)/bridge") else { return failed }
    let parsed = (try? JSONSerialization.jsonObject(with: Data(args.utf8))) as? [String: Any] ?? [:]
    let body: [String: Any] = ["source": source, "cmd": cmd, "args": parsed]
    guard let data = try? JSONSerialization.data(withJSONObject: body) else { return failed }
    var req = URLRequest(url: url)
    req.httpMethod = "POST"
    req.timeoutInterval = 10
    req.setValue("application/json", forHTTPHeaderField: "Content-Type")
    req.setValue(token, forHTTPHeaderField: "X-RealLine-Token")
    req.httpBody = data
    var reply = failed
    let finished = DispatchSemaphore(value: 0)
    URLSession.shared.dataTask(with: req) { data, response, _ in
      if let http = response as? HTTPURLResponse, http.statusCode == 200, let data = data,
        (try? JSONSerialization.jsonObject(with: data)) is [String: Any],
        let text = String(data: data, encoding: .utf8)
      {
        reply = text
      }
      finished.signal()
    }.resume()
    _ = finished.wait(timeout: .now() + 12)
    return reply
  }

  // RealLine's colours (app/ui/style.css)
  private static let surface = UIColor(red: 0x11 / 255.0, green: 0x11 / 255.0, blue: 0x14 / 255.0, alpha: 1)
  private static let line = UIColor(red: 0x23 / 255.0, green: 0x23 / 255.0, blue: 0x28 / 255.0, alpha: 1)
  private static let text = UIColor(red: 0xed / 255.0, green: 0xed / 255.0, blue: 0xf0 / 255.0, alpha: 1)
  private static let text2 = UIColor(red: 0xa1 / 255.0, green: 0xa1 / 255.0, blue: 0xaa / 255.0, alpha: 1)
  private static let accent = UIColor(red: 0x4f / 255.0, green: 0x46 / 255.0, blue: 0xe5 / 255.0, alpha: 1)
  private static let desktopAgent =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15"
}

@_cdecl("init_plugin_realline_capture")
func initPlugin() -> Plugin {
  return CapturePlugin()
}
