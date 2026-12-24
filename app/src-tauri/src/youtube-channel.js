// YouTube by channel name. Each live stream has its own chat page, and a channel can have
// several streams at once (a wide and an upright one, or one per game). A source that is a
// channel (or a name to look up) starts on a small YouTube page with nothing on it and asks
// YouTube which streams the channel has. RealLine then says which of them this page reads
// (channel_streams in lib.rs) and opens a page of its own for each of the others.
// While the channel isn't live it asks again every minute.
//
// The same script finds channels for the "Add YouTube" window (CHANNEL.lookup).
// Runs before shim.js, which only runs once the chat page itself is open.
(function () {
	if (window.top !== window || window.__reallineYouTube || location.hostname !== "www.youtube.com") return;
	window.__reallineYouTube = true;

	var SOURCE_ID = __SOURCE_ID__;
	var CHANNEL = __CHANNEL__; // { path: "/@name" }, { search: "Channel name" } or { lookup: true }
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
	function each(o, key, run) {
		if (!o || typeof o !== "object") return;
		if (o[key] && typeof o[key] === "object") run(o[key]);
		for (var k in o) each(o[k], key, run);
	}
	function has(o, value) {
		if (o === value) return true;
		if (!o || typeof o !== "object") return false;
		for (var k in o) if (has(o[k], value)) return true;
		return false;
	}

	// The streams on the channel's Live tab: { name, picture, all: [{ video, title, live }] }.
	function liveTab(path) {
		return ask("navigation/resolve_url", { url: "https://www.youtube.com" + path + "/streams" }).then(function (r) {
			var to = r && r.endpoint && r.endpoint.browseEndpoint;
			if (!to) return null;
			var params = to.params || "";
			try { params = decodeURIComponent(params); } catch (e) {}
			return ask("browse", { browseId: to.browseId, params: params });
		}).then(function (page) {
			var out = { name: "", picture: "", all: [] };
			if (!page) return out;
			each(page.metadata, "channelMetadataRenderer", function (m) {
				out.name = m.title || "";
				var pics = (m.avatar && m.avatar.thumbnails) || [];
				out.picture = (pics[0] && pics[0].url) || "";
			});
			each(page.contents, "tabRenderer", function (tab) {
				// A channel that never streamed has no Live tab and answers with its home page,
				// which can show other channels' streams.
				var url = "";
				each(tab.endpoint, "webCommandMetadata", function (m) { url = m.url || url; });
				if (!tab.selected || !/\/streams$/.test(url)) return;
				var add = function (video, title, v) {
					if (!/^[\w-]{11}$/.test(video || "") || has(v, "BADGE_MEMBERS_ONLY") || has(v, "BADGE_STYLE_TYPE_MEMBERS_ONLY")) return;
					if (out.all.some(function (s) { return s.video === video; })) return;
					out.all.push({ video: video, title: String(title || "").slice(0, 200), live: has(v, "THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE") || has(v, "BADGE_STYLE_TYPE_LIVE_NOW") });
				};
				each(tab.content, "lockupViewModel", function (v) {
					var title = "";
					each(v.metadata, "title", function (t) { title = title || t.content; });
					add(v.contentId, title, v);
				});
				each(tab.content, "videoRenderer", function (v) {
					add(v.videoId, v.title && (v.title.simpleText || (v.title.runs || []).map(function (r) { return r.text; }).join("")), v);
				});
			});
			return out;
		});
	}
	// { path, name, picture, streams }: the streams on now, the channel's main one first; none
	// while it isn't live. Null if there's no such channel.
	function channelAt(path) {
		return ask("navigation/resolve_url", { url: "https://www.youtube.com" + path + "/live" }).then(function (r) {
			var to = r && r.endpoint;
			if (!to || !(to.watchEndpoint || to.browseEndpoint)) return null;
			var main = (to.watchEndpoint && to.watchEndpoint.videoId) || null;
			// The list is extra: without it, the main stream still works like before.
			return liveTab(path).catch(function () { return { name: "", picture: "", all: [] }; }).then(function (tab) {
				var known = tab.all.filter(function (s) { return s.video === main; })[0];
				var streams = main ? [{ video: main, title: known ? known.title : "" }] : [];
				tab.all.forEach(function (s) { if (s.live && s.video !== main) streams.push({ video: s.video, title: s.title }); });
				return { path: path, name: tab.name || shown(path), picture: tab.picture, streams: streams };
			});
		});
	}
	function searchFor(name) {
		// "EgIQAg==" limits the search to channels.
		return ask("search", { query: name, params: "EgIQAg==" }).then(function (r) {
			var c = null;
			each(r, "channelRenderer", function (found) { c = c || found; });
			if (!c) return null;
			var base = c.navigationEndpoint && c.navigationEndpoint.browseEndpoint && c.navigationEndpoint.browseEndpoint.canonicalBaseUrl;
			return channelAt(base || "/channel/" + c.channelId);
		});
	}
	function find(channel) {
		if (channel.path) return channelAt(channel.path);
		var name = channel.search;
		if (/\s/.test(name)) return searchFor(name);
		// One word is most likely the @name; if there's no such channel, look it up.
		return channelAt("/@" + encodeURIComponent(name)).then(function (c) { return c || searchFor(name); });
	}
	function shown(path) {
		try { path = decodeURIComponent(path); } catch (e) {}
		return path.replace(/^\/(c\/|user\/|channel\/)?/, "");
	}

	if (location.pathname === "/live_chat") {
		// A stream's chat. Keep RealLine up to date on the channel's streams: new ones, and
		// whether this one is over.
		var query = new URLSearchParams(location.search), path = query.get("realline");
		if (!path) return;
		setInterval(function () {
			channelAt(path).then(function (c) {
				if (!c) return;
				return invoke("channel_streams", { source: SOURCE_ID, reading: query.get("v"), channel: c }).then(function (r) {
					if (r && r.leave) location.replace("https://www.youtube.com/robots.txt");
				});
			}).catch(function () {});
		}, RETRY);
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

	if (CHANNEL.lookup) {
		// Finds channels for the "Add YouTube" window: picks up what was typed, answers, repeats.
		say("Finding YouTube channels");
		(function next() {
			invoke("lookup_next", { source: SOURCE_ID }).then(function (q) {
				if (!q) return;
				return find(q.channel).then(function (c) { return { found: c }; }, function () { return { error: "can't reach YouTube" }; }).then(function (r) {
					return invoke("lookup_done", { source: SOURCE_ID, id: q.id, result: r });
				});
			}).catch(function () {}).then(function () { setTimeout(next, 300); });
		})();
		return;
	}

	function notice(text) { return invoke("source_notice", { source: SOURCE_ID, notice: text }).catch(function () {}); }
	var failed = 0;
	function look() {
		find(CHANNEL).then(function (c) {
			failed = 0;
			if (!c) {
				say("YouTube has no channel called " + (CHANNEL.search || shown(CHANNEL.path)) + ".");
				notice("no channel called " + (CHANNEL.search || shown(CHANNEL.path)));
				return;
			}
			return invoke("channel_streams", { source: SOURCE_ID, reading: null, channel: c }).then(function (r) {
				if (r && r.open) {
					say("Opening the live chat…");
					return notice(null).then(function () {
						location.replace("https://www.youtube.com/live_chat?is_popout=1&v=" + encodeURIComponent(r.open) + "&realline=" + encodeURIComponent(c.path));
					});
				}
				if (r && r.others) say("RealLine reads " + c.name + "'s other streams in their own windows.");
				else say(c.name + " isn't live right now. The chat opens here when the stream starts.");
				notice("waiting for " + c.name + " to go live");
				setTimeout(look, RETRY);
			});
		}).catch(function () {
			if (++failed === 3) { say("Can't reach YouTube. Trying again…"); notice("can't reach YouTube"); }
			setTimeout(look, 15000);
		});
	}
	say("Looking for the live stream…");
	look();
})();
