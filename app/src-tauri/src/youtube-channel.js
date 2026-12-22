// YouTube by channel name. Each live stream has its own chat page, so a source that is a
// channel (or a name to look up) starts on a small YouTube page with nothing on it, asks
// YouTube what that channel is streaming now, and opens that stream's chat. While the
// channel isn't live it asks again every minute.
// Runs before shim.js, which only runs once the chat page itself is open.
(function () {
	if (window.top !== window || window.__reallineYouTube || location.hostname !== "www.youtube.com") return;
	window.__reallineYouTube = true;

	var SOURCE_ID = __SOURCE_ID__;
	var CHANNEL = __CHANNEL__; // { path: "/@name" } or { search: "Channel name" }
	var RETRY = 60000;

	function invoke(cmd, args) {
		var t = window.__TAURI_INTERNALS__;
		return t && typeof t.invoke === "function" ? t.invoke(cmd, args) : Promise.reject(new Error("ipc unavailable"));
	}
	// YouTube's own web API, without cookies. Answers null when there's nothing by that name.
	function ask(what, body) {
		body.context = { client: { clientName: "WEB", clientVersion: "2.20250101.00.00", hl: "en" } };
		return fetch("/youtubei/v1/" + what + "?prettyPrint=false", {
			method: "POST", credentials: "omit", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
		}).then(function (r) {
			if (r.status === 404 || r.status === 400) return null;
			if (!r.ok) throw new Error("YouTube answered " + r.status);
			return r.json();
		});
	}
	// { path, video }: video is null while the channel isn't live. Null if there's no such channel.
	function channelAt(path) {
		return ask("navigation/resolve_url", { url: "https://www.youtube.com" + path + "/live" }).then(function (r) {
			var to = r && r.endpoint;
			if (!to || !(to.watchEndpoint || to.browseEndpoint)) return null;
			return { path: path, video: (to.watchEndpoint && to.watchEndpoint.videoId) || null };
		});
	}
	function firstChannel(o) {
		if (!o || typeof o !== "object") return null;
		if (o.channelRenderer) return o.channelRenderer;
		for (var k in o) { var c = firstChannel(o[k]); if (c) return c; }
		return null;
	}
	function searchFor(name) {
		// "EgIQAg==" limits the search to channels.
		return ask("search", { query: name, params: "EgIQAg==" }).then(function (r) {
			var c = firstChannel(r);
			if (!c) return null;
			var base = c.navigationEndpoint && c.navigationEndpoint.browseEndpoint && c.navigationEndpoint.browseEndpoint.canonicalBaseUrl;
			return channelAt(base || "/channel/" + c.channelId);
		});
	}
	function find() {
		if (CHANNEL.path) return channelAt(CHANNEL.path);
		var name = CHANNEL.search;
		if (/\s/.test(name)) return searchFor(name);
		// One word is most likely the @name; if there's no such channel, look it up.
		return channelAt("/@" + encodeURIComponent(name)).then(function (c) { return c || searchFor(name); });
	}
	function shown(path) {
		try { path = decodeURIComponent(path); } catch (e) {}
		return path.replace(/^\/(c\/|user\/|channel\/)?/, "");
	}
	function openChat(found) {
		location.replace("https://www.youtube.com/live_chat?is_popout=1&v=" + encodeURIComponent(found.video) + "&realline=" + encodeURIComponent(found.path));
	}

	if (location.pathname === "/live_chat") {
		// The stream's chat. If it goes silent and the channel has started another stream, move there.
		var path = new URLSearchParams(location.search).get("realline");
		if (!path) return;
		var video = new URLSearchParams(location.search).get("v");
		var last = "", since = Date.now();
		setInterval(function () {
			var items = document.querySelectorAll("#items > [id]");
			var now = items.length ? items[items.length - 1].id : "";
			if (now !== last) { last = now; since = Date.now(); return; }
			if (Date.now() - since < 600000) return;
			channelAt(path).then(function (c) { if (c && c.video && c.video !== video) openChat(c); }).catch(function () {});
		}, 120000);
		return;
	}
	if (location.pathname !== "/robots.txt") return;

	window.__reallineShim = true; // no chat on this page: shim.js has nothing to read
	function say(text) {
		var put = function () {
			document.title = text;
			document.body.textContent = text;
			document.body.style.cssText = "margin:0;padding:32px;background:#111114;color:#ededf0;font:16px/24px system-ui,sans-serif";
		};
		if (document.body && document.readyState !== "loading") put();
		else document.addEventListener("DOMContentLoaded", put, { once: true });
	}
	function notice(text) { return invoke("source_notice", { source: SOURCE_ID, notice: text }).catch(function () {}); }
	var failed = 0;
	function look() {
		find().then(function (found) {
			failed = 0;
			if (found && found.video) {
				say("Opening the live chat…");
				return notice(null).then(function () { openChat(found); });
			}
			if (found) {
				say(shown(found.path) + " isn't live right now. The chat opens here when the stream starts.");
				notice("waiting for " + shown(found.path) + " to go live");
			} else {
				say("YouTube has no channel called " + (CHANNEL.search || shown(CHANNEL.path)) + ".");
				notice("no channel called " + (CHANNEL.search || shown(CHANNEL.path)));
				return;
			}
			setTimeout(look, RETRY);
		}).catch(function () {
			if (++failed === 3) { say("Can't reach YouTube. Trying again…"); notice("can't reach YouTube"); }
			setTimeout(look, 15000);
		});
	}
	say("Looking for the live stream…");
	look();
})();
