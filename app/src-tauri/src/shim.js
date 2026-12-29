// Injected at document start into every chat source window.
// Stands in for the browser-extension API that Social Stream's capture
// scripts expect, and forwards captured messages to the Rust core.
// Source windows are only for reading chat: keep every video and sound on the page silent.
// (On Windows the whole window is also muted natively; this covers macOS.)
(function () {
	if (window.__reallineSilent) return;
	window.__reallineSilent = true;
	try {
		var media = HTMLMediaElement.prototype;
		var muted = Object.getOwnPropertyDescriptor(media, "muted");
		var volume = Object.getOwnPropertyDescriptor(media, "volume");
		var play = media.play;
		var hush = function (el) { try { muted.set.call(el, true); volume.set.call(el, 0); } catch (e) {} };
		Object.defineProperty(media, "muted", { configurable: true, enumerable: muted.enumerable, get: muted.get, set: function () { muted.set.call(this, true); } });
		Object.defineProperty(media, "volume", { configurable: true, enumerable: volume.enumerable, get: volume.get, set: function () { volume.set.call(this, 0); } });
		media.play = function () { hush(this); return play.apply(this, arguments); };
		document.addEventListener("play", function (e) { if (e.target instanceof HTMLMediaElement) hush(e.target); }, true);
		document.addEventListener("volumechange", function (e) { if (e.target instanceof HTMLMediaElement && !e.target.muted) hush(e.target); }, true);
	} catch (e) {}
	try {
		// Web Audio: route anything headed for the speakers through a gain of zero.
		var connect = AudioNode.prototype.connect;
		AudioNode.prototype.connect = function (dest) {
			if (typeof AudioDestinationNode !== "undefined" && dest instanceof AudioDestinationNode) {
				var ctx = dest.context;
				if (!ctx.__reallineSilence) {
					ctx.__reallineSilence = ctx.createGain();
					ctx.__reallineSilence.gain.value = 0;
					connect.call(ctx.__reallineSilence, dest);
				}
				connect.call(this, ctx.__reallineSilence);
				return dest;
			}
			return connect.apply(this, arguments);
		};
	} catch (e) {}
})();

// Chat pages run hidden (and on phones, in the background). Some sites stop updating chat
// when the page says it's hidden, so it always says it's on screen.
(function () {
	if (window.__reallineVisible) return;
	window.__reallineVisible = true;
	// Windows doesn't draw pages that are out of sight, so they get no animation frames, and a
	// site that adds messages on the next frame would wait forever. Meanwhile a timer stands in.
	try {
		if (window.chrome && window.chrome.webview) {
			var isHidden = Object.getOwnPropertyDescriptor(Document.prototype, "hidden").get;
			var frame = window.requestAnimationFrame, cancelFrame = window.cancelAnimationFrame;
			var waiting = {}, last = 0;
			var start = function (id) {
				var w = waiting[id];
				var run = function () { delete waiting[id]; w.run.call(window, performance.now()); };
				if (isHidden.call(document)) w.timer = setTimeout(run, 100);
				else w.frame = frame.call(window, run);
			};
			window.requestAnimationFrame = function (run) {
				if (typeof run !== "function") return frame.call(window, run);
				waiting[++last] = { run: run };
				start(last);
				return last;
			};
			window.cancelAnimationFrame = function (id) {
				var w = waiting[id];
				if (!w) return;
				delete waiting[id];
				clearTimeout(w.timer);
				if (w.frame) cancelFrame.call(window, w.frame);
			};
			// Going out of sight or back: hand everything that is waiting over to the other one.
			document.addEventListener("visibilitychange", function () {
				Object.keys(waiting).forEach(function (id) {
					var w = waiting[id];
					clearTimeout(w.timer);
					if (w.frame) cancelFrame.call(window, w.frame);
					w.timer = w.frame = 0;
					start(id);
				});
			}, true);
		}
	} catch (e) {}
	try {
		Object.defineProperty(Document.prototype, "visibilityState", { configurable: true, get: function () { return "visible"; } });
		Object.defineProperty(Document.prototype, "hidden", { configurable: true, get: function () { return false; } });
		window.addEventListener("visibilitychange", function (e) { e.stopImmediatePropagation(); }, true);
		document.addEventListener("visibilitychange", function (e) { e.stopImmediatePropagation(); }, true);
	} catch (e) {}
})();

(function () {
	if (window.top !== window || window.__reallineShim) return;
	window.__reallineShim = true;

	var SOURCE_ID = __SOURCE_ID__;
	var ENTRIES = __ENTRIES__; // [{ matches: [...], exclude: [...], runAt, run: function }]

	function invoke(cmd, args) {
		var t = window.__TAURI_INTERNALS__;
		if (!t || typeof t.invoke !== "function") return Promise.reject(new Error("ipc unavailable"));
		return t.invoke(cmd, args || {});
	}

	var listeners = [];
	var runtime = {
		id: "realline",
		lastError: undefined,
		getURL: function (p) { return String(p || ""); },
		sendMessage: function (a, b, c) {
			var msg, cb;
			if (typeof a === "string" || a === null || a === undefined) { msg = b; cb = c; }
			else { msg = a; cb = b; }
			if (typeof cb !== "function") cb = function () {};
			if (!msg || typeof msg !== "object") { setTimeout(function () { cb(null); }, 0); return; }

			if (msg.message) {
				// On TikTok, chat and gifts come from the live data (tiktok-live.js) while it
				// works; the same ones read from the screen would show twice.
				if (tiktokLive() && msg.message.type === "tiktok" && (!msg.message.event || msg.message.event === "gift")) {
					setTimeout(function () { cb(true); }, 0);
					return;
				}
				invoke("ingest", { source: SOURCE_ID, payload: msg.message }).then(
					function () { cb(true); },
					function () { cb(false); }
				);
				return;
			}
			if (msg.delete) {
				invoke("ingest", { source: SOURCE_ID, payload: { event: "delete", meta: msg.delete } }).catch(function () {});
				setTimeout(function () { cb(true); }, 0);
				return;
			}
			if (msg.tiktokStatus) {
				// TikTok's script reports what the page shows instead of chat: a log-in prompt, an
				// ended live, a security check. "connected" means chat is visible again.
				var ts = msg.tiktokStatus;
				// A log-in prompt on screen doesn't matter while the live data brings chat.
				invoke("source_notice", { source: SOURCE_ID, notice: ts.status === "connected" || tiktokLive() ? null : String(ts.error || ts.message || ts.status || "") }).catch(function () {});
				setTimeout(function () { cb(true); }, 0);
				return;
			}
			if (msg.getSettings) {
				invoke("capture_settings", { source: SOURCE_ID }).then(
					function (s) { cb({ state: true, streamID: "realline", settings: s || {} }); },
					function () { cb({ state: true, streamID: "realline", settings: {} }); }
				);
				return;
			}
			// getBTTV / getFFZ / getSEVENTV and other background requests: not offered.
			setTimeout(function () { cb(null); }, 0);
		},
		onMessage: {
			addListener: function (fn) { if (typeof fn === "function") listeners.push(fn); },
			removeListener: function (fn) { listeners = listeners.filter(function (f) { return f !== fn; }); },
			hasListener: function (fn) { return listeners.indexOf(fn) !== -1; }
		},
		connect: function () {
			var noop = { addListener: function () {}, removeListener: function () {} };
			return { postMessage: function () {}, disconnect: function () {}, onMessage: noop, onDisconnect: noop };
		}
	};
	var store = {};
	var storageArea = {
		get: function (keys, cb) { if (typeof cb === "function") setTimeout(function () { cb(store); }, 0); return Promise.resolve(store); },
		set: function (obj, cb) { for (var k in obj) store[k] = obj[k]; if (typeof cb === "function") setTimeout(cb, 0); return Promise.resolve(); },
		remove: function (k, cb) { delete store[k]; if (typeof cb === "function") setTimeout(cb, 0); return Promise.resolve(); }
	};

	// TikTok's script only reports log-in prompts and ended lives inside an app it recognizes.
	var onTikTok = /(^|\.)tiktok\.com$/.test(location.hostname);
	if (onTikTok) {
		try { window.__SSAPP_TAB_ID__ = 0; } catch (e) {}
		// For tiktok-live.js, which runs next. Live data arriving (any frame, not only chat)
		// means chat is coming, so a log-in prompt on the page no longer matters.
		var liveUp = function () {
			var was = tiktokLive();
			window.__reallineTikTokLive = Date.now();
			if (!was) invoke("source_notice", { source: SOURCE_ID, notice: null }).catch(function () {});
		};
		Object.defineProperty(window, "__reallineLiveUp", { value: liveUp });
		Object.defineProperty(window, "__reallineIngest", {
			value: function (payload) {
				liveUp();
				invoke("ingest", { source: SOURCE_ID, payload: payload }).catch(function () {});
			}
		});
	}
	function tiktokLive() {
		return onTikTok && Date.now() - (window.__reallineTikTokLive || 0) < 120000;
	}

	try {
		if (!window.chrome) window.chrome = {};
		window.chrome.runtime = runtime;
		window.chrome.storage = { local: storageArea, sync: storageArea };
	} catch (e) {
		console.warn("[realline] could not install extension shim", e);
	}

	function patternToRegex(p) {
		var m = /^(https?|\*):\/\/([^/]+)(\/.*)$/.exec(p);
		if (!m) return null;
		var esc = function (s) { return s.replace(/[.+?^${}()|[\]\\]/g, "\\$&"); };
		var scheme = m[1] === "*" ? "https?" : m[1];
		var host = m[2] === "*" ? "[^/]+" : m[2].indexOf("*.") === 0 ? "([^/]+\\.)?" + esc(m[2].slice(2)) : esc(m[2]);
		var path = esc(m[3]).replace(/\*/g, ".*");
		return new RegExp("^" + scheme + ":\\/\\/" + host + path + "$");
	}
	function matches(list, url) {
		for (var i = 0; i < (list || []).length; i++) {
			var re = patternToRegex(list[i]);
			if (re && re.test(url)) return true;
		}
		return false;
	}

	var url = location.href.split("#")[0];
	var early = [], late = [], seen = {};
	ENTRIES.forEach(function (e) {
		if (!matches(e.matches, url) || matches(e.exclude, url)) return;
		// The upstream manifest lists some scripts under several patterns; run each file once.
		if (e.files.every(function (f) { return seen[f]; })) return;
		e.files.forEach(function (f) { seen[f] = true; });
		(e.runAt === "document_start" ? early : late).push(e.run);
	});
	var total = 0;
	function report(err) {
		invoke("source_ready", { source: SOURCE_ID, url: url, capturing: total > 0, error: err ? String(err && err.stack || err).slice(0, 300) : null }).catch(function () {});
	}
	function runAll(list) {
		list.forEach(function (fn) {
			try { fn(); } catch (err) { console.error("[realline] capture script failed", err); report(err); }
		});
	}
	total = early.length + late.length;
	report(null);
	runAll(early);
	if (late.length) {
		if (document.readyState === "loading") {
			document.addEventListener("DOMContentLoaded", function () { runAll(late); }, { once: true });
		} else {
			runAll(late);
		}
	}
})();
