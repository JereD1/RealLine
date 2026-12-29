(function () {
	"use strict";
	var S = window.REALLINE;
	var T = window.__TAURI__;
	var IS_MAC = /Mac/i.test(navigator.platform || navigator.userAgent);
	var MOD = IS_MAC ? "⌘" : "Ctrl+";

	// ---------------- backend (or an in-memory stand-in when opened in a plain browser) ----------------
	var mock = !T;
	function mockLinks() {
		var local = "http://127.0.0.1:8789/overlay", online = (mockState.base || "https://realline.netlify.app/") + "?session=" + mockState.session;
		return { overlayUrl: online || local, onlineUrl: online, localUrl: local, onlineBase: mockState.base };
	}
	var mockState = { sources: [], overlay: {}, session: "demo12345678", base: "" };
	function invoke(cmd, args) {
		if (!mock) return T.core.invoke(cmd, args || {});
		args = args || {};
		switch (cmd) {
			case "background_status": return Promise.resolve({ allowed: !/platform=android/.test(location.search) });
			case "uninstall_info": return Promise.resolve({ kind: "portable", path: "C:\\Users\\you\\Downloads\\RealLine.exe" });
			case "uninstall_app": return Promise.resolve();
			case "tiktok_account": return Promise.resolve({ loggedIn: !!mockState.tiktok });
			case "tiktok_login": setTimeout(function () { mockState.tiktok = true; emitLocal("tiktok", { loggedIn: true }); }, 1500); return Promise.resolve();
			case "tiktok_logout": mockState.tiktok = false; emitLocal("tiktok", { loggedIn: false }); return Promise.resolve();
			case "app_info": return Promise.resolve(Object.assign({ port: 8789, version: "0.1.11", obsClients: 0, platform: (/platform=(android|ios)/.exec(location.search) || [0, "desktop"])[1] }, mockLinks()));
			case "new_overlay_link": mockState.session = "new" + Date.now().toString(36); return Promise.resolve(mockLinks());
			case "set_online_base":
				if (args.url && !/^https:\/\//.test(args.url)) return Promise.reject("The address must start with https:// so OBS and browsers can load it.");
				mockState.base = args.url ? args.url.replace(/\/?$/, "/") : ""; return Promise.resolve(mockLinks());
			case "list_sources": return Promise.resolve(mockState.sources);
			case "get_overlay_config": return Promise.resolve(mockState.overlay);
			case "set_overlay_config": mockState.overlay = args.config; return Promise.resolve();
			case "check_source_url": case "youtube_lookup_page": return Promise.resolve();
			case "youtube_lookup": return new Promise(function (done) { setTimeout(function () { done(mockChannel(decodeURIComponent(args.url).replace(/^.*(?:search_query=|youtube\.com\/@?)/, "").replace(/\/live$/, ""))); }, 600); });
			case "set_channel_streams":
				mockState.sources.forEach(function (x) { if (x.id === args.id) x.skip = args.skip; });
				mockStreams(mockState.sources.filter(function (x) { return x.id === args.id; })[0]);
				emitLocal("sources", mockState.sources); return Promise.resolve();
			case "add_source":
				var s = { id: String(Date.now()), platform: args.platform, label: args.label, url: args.url, visible: false, skip: args.skip || [], status: { messages: 0, capturing: null } };
				mockState.sources.push(s); emitLocal("sources", mockState.sources);
				setTimeout(function () { s.status = { messages: 0, capturing: true }; if (args.platform === "youtube") mockStreams(s); emitLocal("sources", mockState.sources); }, 1500);
				return Promise.resolve(s);
			case "remove_source":
				mockState.sources = mockState.sources.filter(function (x) { return x.id !== args.id && x.parent !== args.id; });
				emitLocal("sources", mockState.sources); return Promise.resolve();
			case "set_source_visible":
				mockState.sources.forEach(function (x) { if (x.id === args.id) x.visible = args.visible; });
				emitLocal("sources", mockState.sources); return Promise.resolve();
			case "send_test_message": emitLocal("chat", args.payload); return Promise.resolve();
			default: return Promise.resolve();
		}
	}
	// Preview only: "many" has 12 streams, "off" isn't live, "nobody" doesn't exist, others have 2.
	function mockChannel(name) {
		if (/nobody/.test(name)) return { found: null };
		var titles = /off/.test(name) ? [] : /many/.test(name) ? "lofi hip hop radio|jazz lofi radio|sleep lofi radio|synthwave radio|sad lofi radio|asian lofi radio|dark ambient radio|piano radio|guitar radio|rain sounds|fireplace|study with me".split("|") : ["Ranked until I hit Diamond (wide)", "Ranked until I hit Diamond (vertical)"];
		return { found: { path: "/@" + name.replace(/\s/g, ""), name: name, picture: "", streams: titles.map(function (t, i) { return { video: ("demo" + i + "_______").slice(0, 11), title: t }; }) } };
	}
	function mockStreams(s) {
		var c = mockChannel(s.label).found; if (!c || !c.streams.length) return;
		var on = c.streams.filter(function (v) { return s.skip.indexOf(v.video) < 0; });
		c.reading = on[0] && on[0].video; s.channel = c;
		mockState.sources = mockState.sources.filter(function (x) { return x.parent !== s.id; });
		on.slice(1).forEach(function (v, i) {
			mockState.sources.splice(mockState.sources.indexOf(s) + 1 + i, 0, { id: s.id + "-" + v.video, parent: s.id, platform: "youtube", label: v.title, url: "https://www.youtube.com/live_chat?v=" + v.video, visible: false, status: { messages: 0, capturing: true } });
		});
	}
	var localHandlers = {};
	function emitLocal(name, payload) { (localHandlers[name] || []).forEach(function (h) { h({ payload: payload }); }); }
	function listen(name, fn) {
		if (!mock) return T.event.listen(name, fn);
		(localHandlers[name] = localHandlers[name] || []).push(fn);
	}
	if (mock) window.__realline = { emit: emitLocal, state: mockState };

	// ---------------- helpers ----------------
	var $ = function (id) { return document.getElementById(id); };
	var info = { port: 8789, overlayUrl: "http://127.0.0.1:8789/overlay" };
	function iconUrl(type) { return "http://127.0.0.1:" + info.port + "/icons/" + encodeURIComponent(type) + ".png"; }
	function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
	function icon(name) { return '<svg class="i" aria-hidden="true"><use href="#i-' + name + '"/></svg>'; }
	function store(key, v) { try { if (v === undefined) return localStorage.getItem("realline." + key); localStorage.setItem("realline." + key, v); } catch (e) {} return null; }

	var toastTimer;
	function toast(text, isError) {
		var t = $("toast"); t.textContent = text; t.classList.toggle("error", !!isError); t.classList.add("show");
		clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove("show"); }, isError ? 5000 : 2600);
	}
	function toastErr(e) { toast(String(e && e.message || e), true); }
	function copyText(text, msg) {
		var done = function () { toast(msg || "Copied"); };
		if (navigator.clipboard && navigator.clipboard.writeText) {
			navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
		} else { fallbackCopy(text); done(); }
	}
	function fallbackCopy(text) {
		var ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select();
		try { document.execCommand("copy"); } catch (e) {}
		ta.remove();
	}
	function flashButton(btn, text) {
		var label = btn.querySelector(".label") || btn;
		if (btn._orig == null) btn._orig = label.textContent;
		label.textContent = text;
		clearTimeout(btn._t);
		btn._t = setTimeout(function () { label.textContent = btn._orig; }, 1600);
	}

	// ---------------- Android: running in the background ----------------
	// Phones limit apps in the background to save battery; the banner offers to lift that.
	// (iPhones can't be asked: RealLine reads chat there while it is open, as #ios-note says.)
	function checkBackground() {
		invoke("background_status").then(function (r) { $("android-note").hidden = !!(r && r.allowed); }, function () {});
	}
	$("allow-background").addEventListener("click", function () { invoke("allow_background").catch(toastErr); });
	document.addEventListener("visibilitychange", function () {
		if (!document.hidden && document.body.classList.contains("android")) checkBackground();
	});

	// ---------------- navigation ----------------
	var page = "sources";
	// "chat" (a tab on phones) is the Sources page showing only its live chat column.
	function go(name) {
		var pageName = name === "chat" ? "sources" : name;
		page = pageName;
		document.body.classList.toggle("view-chat", name === "chat");
		document.querySelectorAll(".tab").forEach(function (b) {
			if (b.dataset.page === name) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
		});
		document.querySelectorAll(".page").forEach(function (p) { p.classList.toggle("active", p.id === "page-" + pageName); });
		if (pageName === "editor") editorShown();
		var h = name === "chat" ? $("feed-title") : document.querySelector("#page-" + pageName + " h1");
		if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
	}
	document.querySelectorAll(".tab").forEach(function (b) { b.addEventListener("click", function () { go(b.dataset.page); }); });

	// ---------------- menus ----------------
	var menu = $("menu"), menuAnchor = null;
	function openMenu(anchor, items) {
		if (menuAnchor === anchor) { closeMenu(); return; }
		menu.innerHTML = "";
		items.forEach(function (it) {
			if (it === "-") { menu.appendChild(document.createElement("hr")); return; }
			var b = document.createElement("button");
			b.type = "button"; b.setAttribute("role", "menuitem");
			if (it.danger) b.className = "danger";
			b.innerHTML = (it.icon ? icon(it.icon) : "") + "<span>" + esc(it.label) + "</span>";
			b.addEventListener("click", function () { closeMenu(); it.run(); });
			menu.appendChild(b);
		});
		menu.hidden = false;
		var r = anchor.getBoundingClientRect(), mw = menu.offsetWidth, mh = menu.offsetHeight;
		var left = Math.min(r.right - mw, window.innerWidth - mw - 8);
		var top = r.bottom + 6 + mh > window.innerHeight ? r.top - mh - 6 : r.bottom + 6;
		menu.style.left = Math.max(8, left) + "px"; menu.style.top = Math.max(8, top) + "px";
		menuAnchor = anchor; anchor.setAttribute("aria-expanded", "true");
		var first = menu.querySelector("button"); if (first) first.focus();
	}
	function closeMenu(refocus) {
		if (!menuAnchor) return;
		menu.hidden = true; menuAnchor.setAttribute("aria-expanded", "false");
		if (refocus) menuAnchor.focus();
		menuAnchor = null;
	}
	document.addEventListener("mousedown", function (e) { if (menuAnchor && !menu.contains(e.target) && !menuAnchor.contains(e.target)) closeMenu(); });
	menu.addEventListener("keydown", function (e) {
		var btns = Array.prototype.slice.call(menu.querySelectorAll("button")), i = btns.indexOf(document.activeElement);
		if (e.key === "Escape") { e.preventDefault(); closeMenu(true); }
		else if (e.key === "ArrowDown") { e.preventDefault(); btns[(i + 1) % btns.length].focus(); }
		else if (e.key === "ArrowUp") { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length].focus(); }
		else if (e.key === "Tab") closeMenu();
	});
	window.addEventListener("resize", function () { closeMenu(); });

	// ---------------- dialogs ----------------
	document.querySelectorAll("[data-close]").forEach(function (b) { b.addEventListener("click", function () { b.closest("dialog").close(); }); });

	// In-app confirm: the macOS web view has no handler for window.confirm(), which then always answers "no".
	var confirmCb;
	function askConfirm(title, body, okLabel, cb) {
		confirmCb = cb;
		$("confirm-title").textContent = title;
		$("confirm-body").textContent = body || "";
		$("confirm-ok").textContent = okLabel || "OK";
		$("confirm-dialog").showModal();
		$("confirm-cancel").focus();
	}
	$("confirm-cancel").onclick = function () { $("confirm-dialog").close(); };
	$("confirm-form").addEventListener("submit", function (e) {
		e.preventDefault();
		$("confirm-dialog").close();
		var cb = confirmCb; confirmCb = null;
		if (cb) cb();
	});

	var textCb;
	function textDialog(o, cb) {
		textCb = cb;
		$("text-title").textContent = o.title;
		$("text-area").hidden = !o.area;
		$("text-input").hidden = $("text-input-label").hidden = !o.input;
		$("text-area").value = o.area ? o.value : "";
		$("text-input").value = o.input ? o.value : "";
		$("text-ok").textContent = o.ok || "OK";
		$("text-error").textContent = "";
		$("text-dialog").showModal();
		var el = o.area ? $("text-area") : $("text-input");
		el.focus(); el.select();
	}
	$("text-cancel").onclick = function () { $("text-dialog").close(); };
	$("text-form").addEventListener("submit", function (e) {
		e.preventDefault();
		var v = $("text-area").hidden ? $("text-input").value : $("text-area").value;
		var err = textCb && textCb(v);
		if (err) { $("text-error").textContent = err; return; }
		$("text-dialog").close();
	});

	// ---------------- OBS ----------------
	var obsClients = 0;
	function setObs(n) {
		obsClients = Number(n) || 0;
		var on = obsClients > 0;
		var text = on ? (obsClients > 1 ? "OBS connected (" + obsClients + ")" : "OBS connected") : "OBS not connected";
		$("obs-dot").classList.toggle("ok", on);
		$("obs-status").textContent = text;
		$("obs-status").classList.toggle("ok", on);
		$("obs-dialog-status").classList.toggle("ok", on);
		$("obs-dialog-text").textContent = on ? "OBS is connected. Your chat is on stream." : "Waiting for OBS… This changes as soon as OBS opens the link.";
	}
	listen("obs", function (e) { setObs(e.payload); });
	function copyOverlayLink(btn) {
		copyText(info.overlayUrl, "Link copied. Paste it into a Browser source in OBS.");
		if (btn) flashButton(btn, "Copied");
	}
	$("obs-copy").addEventListener("click", function () { copyOverlayLink($("obs-copy")); });
	$("obs-dialog-copy").addEventListener("click", function () { copyOverlayLink($("obs-dialog-copy")); });
	$("obs-local-copy").addEventListener("click", function () {
		copyText(info.localUrl, "Link copied. It works in OBS on this computer only.");
		flashButton($("obs-local-copy"), "Copied");
	});
	// links: { overlayUrl, onlineUrl (null until a web address is set), localUrl, onlineBase }
	function showLinks(links) {
		info.overlayUrl = links.overlayUrl;
		info.localUrl = links.localUrl;
		var online = !!links.onlineUrl;
		$("obs-link").textContent = $("overlay-url").textContent = links.overlayUrl;
		$("obs-local-link").textContent = links.localUrl;
		$("obs-step1").textContent = online
			? "Copy your overlay link. It's a web page that works in OBS on any computer, and in other streaming apps that can show a web page."
			: "Copy your overlay link. It works in OBS on this computer. To use OBS on another computer, set an overlay web address below.";
		$("obs-private").hidden = !online;
		// The offline link only works in OBS on the same device, so phones don't offer it.
		var phone = info.platform === "android" || info.platform === "ios";
		$("local-link").hidden = !online || phone;
		$("obs-step5").textContent = info.platform === "android"
			? "Keep RealLine running while you stream. You can switch apps or lock your phone."
			: info.platform === "ios"
				? "Keep RealLine open on screen while you stream."
				: "Keep RealLine open while you stream. You can minimize it.";
		$("online-setup").open = !online;
		$("online-base").value = links.onlineBase || "";
	}
	$("online-form").addEventListener("submit", function (e) {
		e.preventDefault();
		var input = $("online-base");
		$("online-error").textContent = "";
		input.removeAttribute("aria-invalid");
		invoke("set_online_base", { url: input.value }).then(function (links) {
			showLinks(links);
			toast(links.onlineUrl ? "Saved. Your overlay link now works on any computer." : "Saved. Your overlay link works on this computer only.");
			flashButton($("online-save"), "Saved");
		}).catch(function (err) {
			$("online-error").textContent = String(err && err.message || err);
			input.setAttribute("aria-invalid", "true");
			input.focus();
		});
	});
	$("obs-new-link").addEventListener("click", function () {
		askConfirm("Make a new overlay link?", "The old link stops showing chat. You'll need to paste the new link into OBS.", "Make new link", function () {
			invoke("new_overlay_link").then(function (links) {
				showLinks(links);
				copyText(links.overlayUrl, "New link copied. Paste it into your Browser source in OBS.");
			}).catch(toastErr);
		});
	});
	// ---------------- about, links and updates ----------------
	// Opens one of RealLine's web pages in the browser. Where that isn't possible (iPhone),
	// the link is copied instead.
	function openLink(url) {
		invoke("open_link", { url: url }).catch(function () { copyText(url, "Link copied. Paste it into your browser."); });
	}
	document.querySelectorAll("[data-link]").forEach(function (b) {
		b.addEventListener("click", function () { openLink(b.dataset.link); });
	});
	function openAbout() {
		$("about-version").textContent = "Version " + (info.version || "");
		$("about-updates").hidden = info.platform !== "desktop";
		$("about-dialog").showModal();
	}

	// Computers: once a day, ask GitHub for the newest release and offer it if it's newer.
	var RELEASES = "https://github.com/JereD1/RealLine/releases/latest";
	function newerThan(a, b) {
		var x = a.split("."), y = b.split(".");
		for (var i = 0; i < 3; i++) if ((+x[i] || 0) !== (+y[i] || 0)) return (+x[i] || 0) > (+y[i] || 0);
		return false;
	}
	function offerUpdate(tag) {
		var v = String(tag || "").replace(/^v/i, "");
		if (!/^\d+\.\d+\.\d+$/.test(v) || !newerThan(v, info.version) || store("updateHidden") === v) return;
		$("update-text").textContent = "RealLine " + v + " is out, with fixes and improvements.";
		$("update-note").dataset.version = v;
		$("update-note").hidden = false;
	}
	function checkUpdate() {
		if (info.platform !== "desktop" || !/^\d+\.\d+\.\d+$/.test(info.version || "")) return;
		var checked = +store("updateChecked") || 0;
		if (Date.now() - checked < 864e5) return offerUpdate(store("latest"));
		fetch("https://api.github.com/repos/JereD1/RealLine/releases/latest", { headers: { Accept: "application/vnd.github+json" } })
			.then(function (r) { return r.ok ? r.json() : null; })
			.then(function (d) {
				if (!d || !d.tag_name) return;
				store("updateChecked", String(Date.now()));
				store("latest", d.tag_name);
				offerUpdate(d.tag_name);
			})
			.catch(function () {});
	}
	$("update-get").addEventListener("click", function () { openLink(RELEASES); });
	$("update-later").addEventListener("click", function () {
		store("updateHidden", $("update-note").dataset.version || "");
		$("update-note").hidden = true;
	});

	// ---------------- uninstall ----------------
	var uninstall = null;
	invoke("uninstall_info").then(function (u) { uninstall = u; }).catch(function () {});
	$("app-more").addEventListener("click", function () {
		var items = [{ label: "About RealLine", icon: "help", run: openAbout }];
		if (uninstall && uninstall.kind !== "other") items.push("-", { label: "Uninstall RealLine…", icon: "trash", danger: true, run: openUninstall });
		openMenu($("app-more"), items);
	});
	function openUninstall() {
		var u = uninstall, where = u.path ? " (" + u.path + ")" : "";
		var body, note = "", ok = "Uninstall", askData = true;
		if (u.kind === "installed") {
			body = "RealLine will close and the Windows uninstaller will open. Follow its steps to finish.";
			note = "To also delete your sources, overlay style and chat sign-ins, tick \u201cDelete the application data\u201d in the uninstaller.";
			ok = "Open uninstaller"; askData = false;
		} else if (u.kind === "portable") {
			body = "RealLine will close and delete itself" + where + " from this computer.";
		} else if (u.path) {
			body = "RealLine will close and delete itself" + where + " from this Mac.";
		} else {
			body = "RealLine will close. Then drag RealLine from your Applications folder to the Trash.";
		}
		$("uninstall-body").textContent = body;
		$("uninstall-note").textContent = note;
		$("uninstall-note").hidden = !note;
		$("uninstall-data-row").hidden = !askData;
		$("uninstall-data").checked = true;
		$("uninstall-error").textContent = "";
		$("uninstall-ok").textContent = ok;
		$("uninstall-ok").disabled = false;
		$("uninstall-dialog").showModal();
		$("uninstall-cancel").focus();
	}
	$("uninstall-cancel").onclick = function () { $("uninstall-dialog").close(); };
	$("uninstall-form").addEventListener("submit", function (e) {
		e.preventDefault();
		$("uninstall-ok").disabled = true;
		invoke("uninstall_app", { deleteData: uninstall.kind !== "installed" && $("uninstall-data").checked }).then(function () {
			$("uninstall-dialog").close();
			if (!T) toast("Demo: RealLine would close and uninstall now");
		}).catch(function (err) {
			$("uninstall-error").textContent = String(err && err.message || err);
			$("uninstall-ok").disabled = false;
		});
	});

	function openObsHelp() { $("obs-dialog").showModal(); $("obs-dialog-copy").focus(); }
	$("obs-how").addEventListener("click", openObsHelp);

	// ---------------- sources ----------------
	function cleanSlug(v, host) {
		v = String(v || "").trim();
		var m = new RegExp("^(?:https?://)?(?:www\\.|m\\.)?" + host.replace(/\./g, "\\.") + "/(?:popout/)?@?([^/?#]+)", "i").exec(v);
		if (m) v = m[1];
		return v.replace(/^@/, "").trim();
	}
	function needLink(v, hostRe, wrongSite) {
		v = String(v || "").trim();
		if (!v) throw new Error("Paste a link first.");
		if (!/^https:\/\//i.test(v)) v = "https://" + v.replace(/^http:\/\//i, "");
		var u;
		try { u = new URL(v); } catch (e) { throw new Error("That isn't a link. Copy it from your browser's address bar."); }
		if (!/\./.test(u.hostname)) throw new Error("That isn't a link. Copy it from your browser's address bar.");
		if (hostRe && !hostRe.test(u.hostname)) throw new Error(wrongSite);
		return u.href;
	}
	var PLATFORMS = [
		{ id: "twitch", name: "Twitch", ask: "Channel name", label: "Channel name", placeholder: "shroud",
			hint: "The name at the end of your channel link: twitch.tv/shroud → shroud. Pasting the whole link works too.",
			url: function (v) {
				var c = cleanSlug(v, "twitch.tv");
				if (!c) throw new Error("Enter your Twitch channel name.");
				if (!/^[a-z0-9_]{2,25}$/i.test(c)) throw new Error("That isn't a Twitch channel name. Names use only letters, numbers and underscores.");
				return "https://www.twitch.tv/popout/" + c.toLowerCase() + "/chat?popout=";
			} },
		{ id: "youtube", name: "YouTube", ask: "Name or live link", label: "Channel name or live link", placeholder: "@LofiGirl",
			hint: "Type the channel's name or @handle and RealLine finds all its live streams, now and next time it goes live. The link of one stream works too.",
			url: function (v) {
				v = String(v || "").trim();
				if (!v) throw new Error("Enter the YouTube channel name.");
				var link = /^https?:\/\/|^(www\.|m\.)?youtube\.com\/|^youtu\.be\//i.test(v);
				var m = link && /(?:[?&]v=|youtu\.be\/|\/live\/|\/shorts\/|\/embed\/)([A-Za-z0-9_-]{11})/.exec(v);
				if (m) return "https://www.youtube.com/live_chat?is_popout=1&v=" + m[1];
				if (link) {
					m = /^(?:https?:\/\/)?(?:www\.|m\.)?youtube\.com\/(@[^\/?#]+|(?:channel|c|user)\/[^\/?#]+)/i.exec(v);
					if (!m) throw new Error("That link has no channel or live stream in it. Type the channel name instead.");
					return "https://www.youtube.com/" + m[1] + "/live";
				}
				if (/^@\S+$/.test(v)) return "https://www.youtube.com/@" + encodeURIComponent(v.slice(1)) + "/live";
				return "https://www.youtube.com/results?search_query=" + encodeURIComponent(v.replace(/^@\s*/, ""));
			} },
		{ id: "kick", name: "Kick", ask: "Channel name", label: "Channel name", placeholder: "xqc",
			hint: "The name at the end of your channel link: kick.com/xqc → xqc.",
			url: function (v) {
				var c = cleanSlug(v, "kick.com");
				if (!c) throw new Error("Enter your Kick channel name.");
				if (!/^[a-z0-9_-]{2,40}$/i.test(c)) throw new Error("That isn't a Kick channel name. Names use only letters, numbers, dashes and underscores.");
				return "https://kick.com/popout/" + c.toLowerCase() + "/chat";
			} },
		{ id: "tiktok", name: "TikTok", ask: "Username", label: "Username", placeholder: "@creator",
			hint: "The TikTok account that goes live. The @ is optional.",
			url: function (v) {
				var c = cleanSlug(v, "tiktok.com");
				if (!c) throw new Error("Enter the TikTok username.");
				if (!/^[a-z0-9_.]{2,30}$/i.test(c)) throw new Error("That isn't a TikTok username. Usernames use only letters, numbers, dots and underscores.");
				return "https://www.tiktok.com/@" + c + "/live";
			} },
		{ id: "facebook", name: "Facebook", ask: "Live video link", label: "Live video link", placeholder: "https://www.facebook.com/…/videos/…",
			hint: "Open the live video on Facebook and copy its link. You may need to sign in when the chat window opens.",
			url: function (v) { return needLink(v, /(^|\.)facebook\.com$|(^|\.)workplace\.com$|(^|\.)fb\.watch$/i, "That isn't a Facebook link. Copy the link of the live video."); } },
		{ id: "instagramlive", icon: "instagram", name: "Instagram Live", ask: "Username", label: "Username", placeholder: "@creator",
			hint: "The Instagram account that's live. You'll sign in to Instagram when the chat window opens.",
			url: function (v) {
				var c = cleanSlug(v, "instagram.com");
				if (!c) throw new Error("Enter the Instagram username.");
				if (!/^[a-z0-9_.]{1,30}$/i.test(c)) throw new Error("That isn't an Instagram username. Usernames use only letters, numbers, dots and underscores.");
				return "https://www.instagram.com/" + c + "/live/";
			} },
		{ id: "rumble", name: "Rumble", ask: "Live stream link", label: "Live stream link", placeholder: "https://rumble.com/…",
			hint: "Copy the link of your Rumble live stream or its chat pop-out.",
			url: function (v) { return needLink(v, /(^|\.)rumble\.com$/i, "That isn't a Rumble link. Copy the link of your live stream."); } },
		{ id: "x", name: "X (Twitter)", ask: "Broadcast link", label: "Broadcast link", placeholder: "https://x.com/i/broadcasts/…",
			hint: "Copy the link of the live broadcast. It looks like x.com/i/broadcasts/…",
			url: function (v) { return needLink(v, /(^|\.)(x|twitter)\.com$/i, "That isn't an X link. Copy the link of the live broadcast."); } },
		{ id: "discord", name: "Discord", ask: "Channel link", label: "Channel link", placeholder: "https://discord.com/channels/…",
			hint: "Open the text channel at discord.com in your browser and copy the link. You'll sign in when the chat window opens.",
			url: function (v) { return needLink(v, /(^|\.)discord\.com$/i, "That isn't a Discord link. Open the channel at discord.com and copy the link."); } },
		{ id: "other", icon: "unknown", name: "Other site", ask: "Chat page link", label: "Chat page link", placeholder: "https://…",
			hint: "Works with 150+ chat sites. Paste the link of the chat page and RealLine picks the right reader for it.",
			url: function (v) { return needLink(v, null); } }
	];
	function platformById(id) { return PLATFORMS.filter(function (p) { return p.id === id; })[0]; }

	function platformButton(p, onPick) {
		var b = document.createElement("button");
		b.className = "platform"; b.type = "button"; b.dataset.name = p.name.toLowerCase();
		b.innerHTML = '<img alt="" data-icon="' + esc(p.icon || p.id) + '" src="' + iconUrl(p.icon || p.id) + '"><span>' + esc(p.name) + "<small>" + esc(p.ask) + "</small></span>";
		b.addEventListener("click", function () { onPick(p); });
		return b;
	}
	PLATFORMS.forEach(function (p) { $("platforms").appendChild(platformButton(p, openAddDialog)); });

	var addingPlatform = null;
	function openAddDialog(p) {
		addingPlatform = p;
		$("add-title").textContent = "Add " + p.name;
		$("add-icon").src = iconUrl(p.icon || p.id);
		$("add-label").textContent = p.label;
		$("add-hint").textContent = p.hint;
		$("add-input").placeholder = p.placeholder;
		$("add-input").value = ""; $("add-name").value = "";
		setAddError("");
		$("add-opens").hidden = true;
		showTikTok();
		$("add-ok").disabled = false; $("add-ok").textContent = "Add source";
		showChannel(null);
		if (p.id === "youtube") invoke("youtube_lookup_page", { open: true }).catch(function () {});
		$("add-dialog").showModal();
		$("add-input").focus();
	}
	function setAddError(msg) {
		$("add-error").textContent = msg;
		if (msg) $("add-input").setAttribute("aria-invalid", "true"); else $("add-input").removeAttribute("aria-invalid");
	}
	function shortUrl(u) { try { u = decodeURI(u); } catch (e) {} return String(u).replace(/^https?:\/\/(www\.)?/, "").replace(/\?.*$/, ""); }
	// "Opens twitch.tv/…", or for a YouTube channel typed by name, what will be looked up.
	function opensText(u) {
		var q = /^https:\/\/www\.youtube\.com\/results\?search_query=(.*)$/.exec(u);
		return q ? "Finds \u201c" + decodeURIComponent(q[1]) + "\u201d on YouTube" : "Opens " + shortUrl(u);
	}
	// ---- YouTube channels: which streams are on, and which of them to read ----
	var MAX_STREAMS = 8; // as in lib.rs
	// A list of a channel's streams to tick. Returns what's ticked and what isn't.
	function streamPicker(box, channel, skip, changed) {
		var streams = channel.streams || [], many = streams.length > MAX_STREAMS;
		var most = Math.min(streams.length, MAX_STREAMS);
		var bar = document.createElement("div"), all = document.createElement("button");
		var ul = document.createElement("ul"), note = document.createElement("p"), boxes = [];
		bar.className = "pick-bar";
		bar.innerHTML = "<span>" + (many ? "Tick every stream you want, up to " + MAX_STREAMS : "Tick every stream you want") + "</span>";
		all.type = "button"; all.className = "link-btn"; bar.appendChild(all);
		all.addEventListener("click", function () {
			var clear = on() >= most, room = most - on();
			boxes.forEach(function (c) { if (clear) c.checked = false; else if (!c.checked && room > 0) { c.checked = true; room--; } });
			update();
		});
		ul.setAttribute("role", "group"); ul.setAttribute("aria-label", "Streams to read");
		note.className = "note";
		streams.forEach(function (s, i) {
			var li = document.createElement("li");
			li.innerHTML = '<label class="check"><input type="checkbox"><img alt="" loading="lazy" src="https://i.ytimg.com/vi/' + esc(s.video) + '/mqdefault.jpg"><span>' + esc(s.title || "Live stream") + "</span></label>";
			var c = li.querySelector("input");
			// Around-the-clock channels have dozens of streams: start with the main one only.
			c.checked = skip && skip.length ? skip.indexOf(s.video) < 0 : many ? i === 0 : true;
			c.addEventListener("change", update);
			li.querySelector("img").addEventListener("error", function () { this.style.visibility = "hidden"; });
			boxes.push(c); ul.appendChild(li);
		});
		box.appendChild(bar); box.appendChild(ul); box.appendChild(note);
		function on() { return boxes.filter(function (c) { return c.checked; }).length; }
		function update() {
			var full = on() >= MAX_STREAMS;
			all.textContent = on() >= most ? "Clear all" : many ? "Select " + most : "Select all";
			boxes.forEach(function (c) { c.disabled = full && !c.checked; });
			note.textContent = !on() ? "Tick at least one stream." : full && streams.length > MAX_STREAMS ? "That's the most RealLine reads from one channel: " + MAX_STREAMS + " streams."
				: "Streams that start later on this channel join by themselves.";
			if (changed) changed(on());
		}
		update();
		return { on: on, skip: function () { return streams.filter(function (s, i) { return !boxes[i].checked; }).map(function (s) { return s.video; }); } };
	}
	function channelHead(channel, text, live) {
		return '<div class="channel-head"><img alt="" src="' + esc(channel.picture || iconUrl("youtube")) + '"><div><b>' + esc(channel.name) + "</b><span" + (live ? ' class="on"' : "") + ">" + esc(text) + "</span></div></div>";
	}
	// What the "Add YouTube" window has found for the typed name: { url, state, channel, picker }
	var looked = null, lookTimer = 0;
	function showChannel(l) {
		looked = l;
		var box = $("add-channel"), c = l && l.channel;
		box.hidden = !l; box.innerHTML = "";
		$("add-ok").disabled = false; $("add-ok").textContent = "Add source";
		if (!l) return;
		$("add-opens").hidden = true;
		if (l.state === "looking") box.innerHTML = "<p>Looking on YouTube…</p>";
		else if (l.state === "missing") { box.innerHTML = "<p>No YouTube channel by that name. Check the spelling, or type its @handle.</p>"; $("add-ok").disabled = true; }
		else if (l.state === "offline") box.innerHTML = "<p>Can't reach YouTube right now. You can still add the channel; RealLine keeps trying.</p>";
		else if (!c.streams.length) box.innerHTML = channelHead(c, "Not live right now. RealLine connects by itself when a stream starts.");
		else if (c.streams.length === 1) box.innerHTML = channelHead(c, "Live now" + (c.streams[0].title ? ": " + c.streams[0].title : ""), true);
		else {
			box.innerHTML = channelHead(c, "Live now with " + c.streams.length + " streams", true);
			l.picker = streamPicker(box, c, null, function (n) {
				$("add-ok").disabled = !n;
				$("add-ok").textContent = n > 1 ? "Add " + n + " streams" : "Add source";
			});
		}
	}
	function isChannel(p, url) { return p.id === "youtube" && !!url && !/\/live_chat\?/.test(url); }
	function lookUp(url) {
		if (looked && looked.url === url && looked.state !== "offline") return looked.done;
		var l = { url: url, state: "looking" };
		showChannel(l);
		l.done = invoke("youtube_lookup", { url: url }).then(function (r) {
			l.channel = r && r.found;
			l.state = r && r.error ? "offline" : l.channel ? "found" : "missing";
		}, function () { l.state = "offline"; }).then(function () {
			if (looked === l && $("add-dialog").open) showChannel(l);
			return l;
		});
		return l.done;
	}
	$("add-dialog").addEventListener("close", function () {
		clearTimeout(lookTimer); looked = null;
		if (addingPlatform && addingPlatform.id === "youtube") invoke("youtube_lookup_page", { open: false }).catch(function () {});
	});

	$("add-input").addEventListener("input", function () {
		setAddError("");
		var url = null;
		try { url = addingPlatform.url($("add-input").value); } catch (e) {}
		if (addingPlatform.id === "youtube") {
			clearTimeout(lookTimer);
			if (!looked || looked.url !== url) showChannel(null);
			// Once the typing stops, show the channel and what it is streaming.
			if (isChannel(addingPlatform, url) && $("add-input").value.trim().length > 2) lookTimer = setTimeout(function () { lookUp(url); }, 700);
		}
		$("add-opens").hidden = !url;
		if (url) $("add-opens").innerHTML = icon("check") + " " + esc(opensText(url));
	});
	$("add-input").addEventListener("blur", function () {
		if (!$("add-input").value.trim() || !$("add-dialog").open) return;
		try { addingPlatform.url($("add-input").value); } catch (err) { setAddError(err.message); }
	});
	$("add-form").addEventListener("submit", function (e) {
		e.preventDefault();
		var p = addingPlatform, url;
		try { url = p.url($("add-input").value); } catch (err) { setAddError(err.message); $("add-input").focus(); return; }
		var label = $("add-name").value.trim() || defaultLabel(p, $("add-input").value), skip = [];
		if (isChannel(p, url)) {
			clearTimeout(lookTimer);
			var ready = looked && looked.url === url && looked.state !== "looking";
			if (!ready) {
				// Still looking: add it when the answer is in, unless there are streams to pick from.
				$("add-ok").disabled = true;
				lookUp(url).then(function (l) {
					if (looked === l && $("add-dialog").open && l.state !== "missing" && !l.picker) $("add-form").requestSubmit();
				});
				$("add-ok").disabled = true; $("add-ok").textContent = "Looking…";
				return;
			}
			if (looked.state === "missing") { $("add-input").focus(); return; }
			if (looked.channel) {
				// The channel's own address keeps working if a search would find another one later.
				url = "https://www.youtube.com" + looked.channel.path + "/live";
				if (!$("add-name").value.trim()) label = looked.channel.name || label;
				if (looked.picker) skip = looked.picker.skip();
			}
		}
		$("add-ok").disabled = true; $("add-ok").textContent = "Adding…";
		invoke("check_source_url", { url: url })
			.then(function () { return invoke("add_source", { platform: p.id, label: label, url: url, skip: skip }); })
			.then(function () {
				$("add-dialog").close();
				toast(label + " added. Connecting to chat…");
				refreshSources();
			})
			.catch(function (err) { setAddError(String(err && err.message || err)); $("add-ok").disabled = false; $("add-ok").textContent = "Add source"; });
	});
	function defaultLabel(p, raw) {
		raw = String(raw || "").trim();
		var slugHosts = { twitch: "twitch.tv", kick: "kick.com", tiktok: "tiktok.com", instagramlive: "instagram.com" };
		if (slugHosts[p.id]) return cleanSlug(raw, slugHosts[p.id]) || p.name;
		if (p.id === "youtube") {
			var ch = /youtube\.com\/(?:c\/|user\/)?(@?[^\/?#]+)/i.exec(raw);
			if (!/[\/]/.test(raw)) return raw.replace(/^@/, "");
			return ch && !/^(watch|live|live_chat|shorts|embed|channel|results)$/i.test(ch[1]) ? decodeURIComponent(ch[1]).replace(/^@/, "") : "YouTube live";
		}
		if (p.id === "other" || /^https?:/i.test(raw)) {
			try { return new URL(/^https?:/i.test(raw) ? raw : "https://" + raw).hostname.replace(/^www\./, ""); } catch (e) { return p.name; }
		}
		return raw.replace(/^@/, "") || p.name;
	}

	// One status for each chat, in words and with an icon, never by color alone.
	function chatStatus(s) {
		var st = s.status || {};
		// A channel whose own page has no stream of its own right now, while its others go on.
		if (/^waiting for /.test(st.notice || "") && extrasOf(s.id).length) return { cls: "ok", html: '<span class="pulse"></span><span>Reading the channel\'s other streams</span>' };
		if (st.lastError || st.notice || st.capturing != null || st.messages > 0) delete connectingSince[s.id];
		if (st.lastError) return { cls: "error", card: "problem", html: icon("alert") + "<span>Couldn't read this chat. Try <strong>Reload</strong>.</span>", title: st.lastError };
		if (st.notice) return noticeStatus(s, st.notice);
		if (st.capturing === false) return { cls: "warn", card: "attention", html: icon("alert") + "<span>Can't see the chat yet. Open the chat page to check it.</span>", needsWindow: true };
		if (st.messages > 0) return { cls: "ok", html: '<span class="pulse"></span><span>Listening</span><span class="muted">· ' + st.messages + " message" + (st.messages === 1 ? "" : "s") + "</span>" };
		if (st.capturing) return { cls: "ok", html: '<span class="pulse"></span><span>Listening</span><span class="muted">· no messages yet</span>' };
		var since = connectingSince[s.id] || (connectingSince[s.id] = Date.now());
		if (Date.now() - since > 20000) return { cls: "warn", card: "attention", html: icon("alert") + "<span>Still connecting. The stream may not be live yet, or the site wants something. Open the chat page to check.</span>", needsWindow: true };
		return { cls: "wait", html: '<span class="pulse"></span><span>Connecting to chat…</span>' };
	}
	// What the chat site shows instead of chat, as its capture script reports it, in plain words.
	function noticeStatus(s, notice) {
		var p = platformById(s.platform), site = p ? p.name : "The site";
		var warn = function (text) { return { cls: "warn", card: "attention", html: icon("alert") + "<span>" + text + "</span>", title: notice, needsWindow: true }; };
		if (/^waiting for /.test(notice)) return { cls: "wait", html: "<span>Not live right now</span><span class=\"muted\">· Connects by itself when the stream starts</span>", title: notice };
		if (/^no channel called /.test(notice)) return { cls: "warn", card: "attention", html: icon("alert") + "<span>YouTube has " + esc(notice) + ". Remove this source and add it again with the channel's @handle.</span>", title: notice };
		if (/^can't reach /.test(notice)) return { cls: "warn", card: "attention", html: icon("alert") + "<span>Can't reach YouTube. Check your internet connection; RealLine keeps trying.</span>", title: notice };
		if (/has ended|not live/i.test(notice)) return { cls: "wait", html: "<span>Not live right now</span><span class=\"muted\">· Use <strong>Reload</strong> once the stream starts</span>", title: notice };
		// Logged out, a TikTok log-in prompt that stops chat is TikTok's daily limit for viewers
		// without an account (about 15 minutes of LIVE a day).
		if (/sign in|log in|login/i.test(notice) && s.platform === "tiktok") {
			var tt = warn(tiktokIn ? "TikTok logged you out. Log in again to keep reading chat." : "TikTok stopped sending chat: without an account it allows about 15 minutes of LIVE a day. Log in to keep reading.");
			tt.login = true;
			return tt;
		}
		if (/sign in|log in|login/i.test(notice)) return warn(esc(site) + " wants you to log in. Open the chat page, log in, then close it.");
		if (/verif|captcha|security check/i.test(notice)) return warn(esc(site) + " wants a security check. Open the chat page to finish it.");
		if (/comments.*(turned )?off/i.test(notice)) return { cls: "warn", card: "attention", html: icon("alert") + "<span>Comments are turned off on this live.</span>", title: notice };
		return warn(esc(notice));
	}
	// When each chat started connecting, so one that never connects stops saying "Connecting…".
	var connectingSince = {};
	setInterval(function () { if (Object.keys(connectingSince).length) renderSources(sources); }, 5000);
	var sources = [], cards = {};
	function sourceById(id) { return sources.filter(function (x) { return x.id === id; })[0]; }
	// A YouTube channel's other streams have rows of their own, under the channel.
	function extrasOf(id) { return sources.filter(function (x) { return x.parent === id; }); }
	function openStreams(id) {
		var s = sourceById(id); if (!s || !s.channel) return;
		var box = $("streams-channel"), reading = (s.channel.reading ? 1 : 0) + extrasOf(id).length, n = s.channel.streams.length;
		box.innerHTML = channelHead(s.channel, "Live now with " + n + " stream" + (n === 1 ? "" : "s") + ", reading " + reading, true);
		// Show what is being read now, also when that isn't everything because there are so many.
		var on = extrasOf(id).map(function (x) { return x.id.slice(id.length + 1); }).concat(s.channel.reading || []);
		var skip = reading < n ? s.channel.streams.map(function (v) { return v.video; }).filter(function (v) { return on.indexOf(v) < 0; }) : s.skip;
		var picker = streamPicker(box, s.channel, skip, function (n) { $("streams-ok").disabled = !n; });
		$("streams-form").onsubmit = function (e) {
			e.preventDefault();
			$("streams-dialog").close();
			// Streams left out before that aren't on now stay left out.
			var gone = (s.skip || []).filter(function (v) { return !s.channel.streams.some(function (x) { return x.video === v; }); });
			invoke("set_channel_streams", { id: id, skip: gone.concat(picker.skip()) }).then(function () { toast("Saved"); }, toastErr);
		};
		$("streams-dialog").showModal();
	}
	function stopStream(s) {
		var parent = sourceById(s.parent); if (!parent) return;
		invoke("set_channel_streams", { id: parent.id, skip: (parent.skip || []).concat(s.id.slice(parent.id.length + 1)) })
			.then(function () { toast("Stopped reading " + s.label); }, toastErr);
	}
	function buildCard(id) {
		var li = document.createElement("li");
		li.className = "source-row";
		li.innerHTML = '<img class="platform-icon" alt="">' +
			'<div class="chat-info"><div class="chat-name"><h2></h2><span class="chat-platform"></span></div><p class="stream-title" hidden></p><p class="status"></p></div>' +
			'<div class="chat-actions"><button class="btn secondary sm" data-act="streams" hidden>Choose streams</button><button class="btn secondary sm" data-act="window"></button>' +
			'<button class="btn ghost icon sm" data-act="more" aria-haspopup="menu" aria-expanded="false">' + icon("more") + "</button></div>";
		li.querySelector('[data-act="window"]').addEventListener("click", function () {
			var s = sourceById(id); if (!s) return;
			if (!s.visible && chatStatus(s).login) { tiktokLogin(); return; }
			invoke("set_source_visible", { id: id, visible: !s.visible }).catch(toastErr);
		});
		li.querySelector('[data-act="streams"]').addEventListener("click", function () { openStreams(id); });
		var more = li.querySelector('[data-act="more"]');
		more.addEventListener("click", function () {
			var s = sourceById(id); if (!s) return;
			openMenu(more, (s.channel && s.channel.streams.length > 1 ? [{ label: "Choose streams…", icon: "check", run: function () { openStreams(id); } }] : []).concat([
				{ label: s.visible ? "Close chat page" : "Open chat page", icon: s.visible ? "eye-off" : "eye", run: function () { invoke("set_source_visible", { id: id, visible: !s.visible }).catch(toastErr); } },
				{ label: "Reload source", icon: "refresh", run: function () { delete connectingSince[id]; invoke("reload_source", { id: id }).then(function () { toast("Reloading " + s.label + "…"); }, toastErr); } },
				{ label: "Copy chat page link", icon: "copy", run: function () { copyText(s.url, "Chat page link copied"); } },
				"-",
				s.parent ? { label: "Stop reading this stream", icon: "x", run: function () { stopStream(s); } } :
				{ label: "Remove source", icon: "trash", danger: true, run: function () {
					askConfirm("Remove " + s.label + "?", "RealLine stops reading this chat and closes its window. You can add it again any time.", "Remove source", function () {
						invoke("remove_source", { id: id }).then(function () { toast(s.label + " removed"); }, toastErr);
					});
				} }
			]));
		});
		return li;
	}
	function updateCard(li, s) {
		var plat = platformById(s.platform);
		var st = chatStatus(s);
		var img = li.querySelector(".platform-icon"), src = iconUrl((plat && plat.icon) || s.platform);
		if (img.getAttribute("src") !== src) img.src = src;
		li.querySelector("h2").textContent = s.label;
		// A YouTube channel found by name: say which channel it is, and which stream when it has several.
		var parent = s.parent && sourceById(s.parent), c = s.channel, channel = parent ? parent.label : c && c.name !== s.label ? c.name : "";
		li.querySelector(".chat-platform").textContent = (plat ? plat.name : s.platform) + (channel ? " · " + channel : "");
		var several = c && c.streams.length > 1, own = several && c.streams.filter(function (v) { return v.video === c.reading; })[0];
		li.querySelector(".stream-title").textContent = own ? own.title : "";
		li.querySelector(".stream-title").hidden = !own || !own.title;
		var left = several ? c.streams.length - extrasOf(s.id).length - (own ? 1 : 0) : 0;
		li.querySelector('[data-act="streams"]').hidden = left < 1;
		li.querySelector('[data-act="streams"]').title = left > 0 ? "This channel has " + c.streams.length + " live streams. RealLine isn't reading " + left + " of them." : "";
		var status = li.querySelector(".status");
		if (status._html !== st.html) { status.innerHTML = st.html; status._html = st.html; }
		status.className = "status " + st.cls;
		status.title = st.title || "";
		li.className = "source-row" + (parent ? " extra" : "") + (st.card ? " " + st.card : "");
		var win = li.querySelector('[data-act="window"]');
		// The chat page stays out of sight; the button shows only when it needs a look.
		win.hidden = !s.visible && !st.needsWindow;
		win.innerHTML = st.login && !s.visible ? "Log in to TikTok" : icon(s.visible ? "eye-off" : "eye") + (s.visible ? "Close chat page" : "Open chat page");
		win.className = "btn sm " + (st.needsWindow && !s.visible ? "" : "secondary");
		win.title = st.login && !s.visible ? "Opens TikTok's own login page" : "The chat page RealLine reads from, in case the site wants you to log in or check something.";
		li.querySelector('[data-act="more"]').setAttribute("aria-label", "More options for " + s.label);
		li.querySelector('[data-act="more"]').title = "More options";
	}
	function renderSources(list) {
		sources = list || [];
		var box = $("source-list");
		var seen = {};
		sources.forEach(function (s, i) {
			seen[s.id] = true;
			var li = cards[s.id] || (cards[s.id] = buildCard(s.id));
			updateCard(li, s);
			if (box.children[i] !== li) box.insertBefore(li, box.children[i] || null);
		});
		Object.keys(cards).forEach(function (id) { if (!seen[id]) { cards[id].remove(); delete cards[id]; } });
		showTikTok();
		$("no-sources").hidden = sources.length > 0;
		$("source-list").hidden = sources.length === 0;
		var count = sources.filter(function (s) { return !s.parent; }).length;
		$("source-count").hidden = count === 0;
		$("source-count").innerHTML = '<span aria-hidden="true">' + count + '</span><span class="vh">, ' + count + " added</span>";
	}

	// ---------------- TikTok account ----------------
	// Logging in happens on TikTok's own page in its own window; the app only learns whether
	// there is a login.
	var tiktokIn = null; // null until known
	function tiktokLogin() {
		invoke("tiktok_login").then(function () { toast("Log in on TikTok's page. It closes by itself when you're done."); }, toastErr);
	}
	function showTikTok() {
		var mine = sources.filter(function (s) { return s.platform === "tiktok"; });
		// A source that needs the login has its own button.
		var asking = mine.some(function (s) { return !s.visible && chatStatus(s).login; });
		$("tiktok-account").hidden = !mine.length || tiktokIn === null || (asking && !tiktokIn);
		$("tiktok-account").classList.toggle("in", !!tiktokIn);
		$("tiktok-text").innerHTML = tiktokIn ? icon("check") + "<span>Logged in to TikTok</span>"
			: "<span>Log in to TikTok once, so chat doesn't stop after about 15 minutes a day.</span>";
		$("tiktok-login").hidden = !!tiktokIn;
		$("tiktok-logout").hidden = !tiktokIn;
		$("add-tiktok").hidden = !(addingPlatform && addingPlatform.id === "tiktok") || tiktokIn !== false;
	}
	function setTikTok(r) {
		tiktokIn = !!(r && r.loggedIn);
		renderSources(sources);
	}
	$("tiktok-login").addEventListener("click", tiktokLogin);
	$("add-tiktok-login").addEventListener("click", tiktokLogin);
	$("tiktok-logout").addEventListener("click", function () {
		askConfirm("Log out of TikTok?", "RealLine forgets your TikTok login on this device. Without it, TikTok allows about 15 minutes of LIVE a day.", "Log out", function () {
			invoke("tiktok_logout").catch(toastErr);
		});
	});
	listen("tiktok", function (e) {
		setTikTok(e.payload);
		toast(tiktokIn ? "Logged in to TikTok" : "Logged out of TikTok");
	});

	function refreshSources() { invoke("list_sources").then(renderSources, toastErr); }
	listen("sources", function (e) { renderSources(e.payload || []); });

	// ---------------- live chat ----------------
	function textOf(html) { var d = document.createElement("div"); d.innerHTML = html || ""; return d.textContent || ""; }
	// Message HTML from chat pages, cleaned the same way the overlay does: emotes and emoji
	// images stay, scripts, styles and event handlers go.
	var DROP = { SCRIPT: 1, STYLE: 1, IFRAME: 1, OBJECT: 1, EMBED: 1, LINK: 1, META: 1, FORM: 1, INPUT: 1, BUTTON: 1, VIDEO: 1, AUDIO: 1 };
	function cleanHtml(html) {
		var t = document.createElement("template");
		t.innerHTML = html || "";
		(function walk(node) {
			Array.prototype.slice.call(node.children).forEach(function (el) {
				if (DROP[el.tagName]) { el.remove(); return; }
				Array.prototype.slice.call(el.attributes).forEach(function (a) {
					var n = a.name.toLowerCase(), v = String(a.value).trim().toLowerCase();
					if (n.indexOf("on") === 0 || n === "style" || n === "width" || n === "height" || ((n === "src" || n === "href" || n === "xlink:href") && v.indexOf("javascript:") === 0)) el.removeAttribute(a.name);
				});
				if (el.tagName === "A") el.removeAttribute("href");
				walk(el);
			});
		})(t.content);
		return t.content;
	}
	function hasPictures(html) { return /<(img|svg)[\s>]/i.test(String(html || "")); }
	function timeNow() { var d = new Date(); return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); }
	function msgItem(d) {
		var li = document.createElement("li");
		li.className = "msg";
		var plat = d.type || "unknown";
		li.dataset.who = String(d.chatname || "").toLowerCase();
		li.dataset.platform = plat;
		li.innerHTML = '<img class="av" alt="" src="' + esc(d.chatimg || iconUrl(plat)) + '">' +
			'<div><div class="who"><img alt="' + esc((platformById(plat) || { name: plat }).name) + '" src="' + iconUrl(plat) + '"><span class="name">' + esc(d.chatname || "Someone") + "</span><time>" + timeNow() + "</time></div>" +
			'<p class="text"></p>' +
			(d.hasDonation ? '<span class="don">' + esc(textOf(d.hasDonation)) + "</span>" : "") + "</div>";
		var text = li.querySelector(".text");
		if (d.textonly) text.textContent = d.chatmessage || "";
		else if (d.chatmessage) text.appendChild(cleanHtml(d.chatmessage));
		if (!text.textContent.trim() && !text.querySelector("img, svg")) {
			if (d.event) { text.textContent = String(d.event).replace(/_/g, " "); li.classList.add("event"); }
			else text.remove();
		}
		if (d.event) li.classList.add("event");
		if (d.contentimg && /^https?:/.test(d.contentimg)) {
			var ci = document.createElement("img"); ci.className = "content"; ci.src = d.contentimg; ci.alt = "";
			li.querySelector(".who").parentNode.appendChild(ci);
		}
		li.querySelectorAll("img").forEach(function (im) { im.addEventListener("error", function () { im.style.visibility = "hidden"; }); });
		return li;
	}
	// The list follows the newest message until the person scrolls up, and again once they're back
	// at the end. (Only its position can't tell: emotes that load late push the end away too.)
	function follows(list) {
		var atEnd = function () { return list.scrollTop + list.clientHeight >= list.scrollHeight - 30; };
		if (list.following === undefined) {
			var touched = 0;
			var toEnd = function () { if (list.following) list.scrollTop = list.scrollHeight; };
			list.following = true;
			["wheel", "touchmove", "pointerdown", "keydown"].forEach(function (type) {
				list.addEventListener(type, function () { touched = Date.now(); }, { passive: true });
			});
			list.addEventListener("scroll", function () {
				if (atEnd()) list.following = true;
				else if (Date.now() - touched < 1000) list.following = false;
			});
			list.addEventListener("load", toEnd, true);
			// Coming into view (Live chat is a tab of its own on phones), turning the phone.
			if (window.ResizeObserver) new ResizeObserver(toEnd).observe(list);
		}
		// Back at the end a moment ago: the scroll event may not have come yet.
		if (list.clientHeight && atEnd()) list.following = true;
		return list.following;
	}
	function pushTo(list, emptyEl, item, max) {
		var stick = follows(list);
		list.appendChild(item);
		// Someone reading back keeps older messages for longer, so they don't vanish mid-read.
		while (list.children.length > (stick ? max : max * 2)) list.removeChild(list.firstChild);
		emptyEl.hidden = true;
		if (stick) list.scrollTop = list.scrollHeight;
	}
	function addFeed(d) {
		if (!d) return;
		// A moderator removed someone's messages: remove them here too, like the chat page does.
		if (d.event === "delete") {
			var m = d.meta || {};
			if (!m.chatname) return;
			var who = String(m.chatname).toLowerCase();
			Array.prototype.slice.call($("feed").children).forEach(function (li) {
				if (li.dataset.who === who && (!m.type || li.dataset.platform === m.type)) li.remove();
			});
			if (!$("feed").children.length) $("feed-empty").hidden = false;
			return;
		}
		// Notices with no one behind them (pinned messages, highlights) aren't chat lines.
		if (d.event && !d.chatname && !d.hasDonation) return;
		// Show everything else the chat page sent: text, emote-only messages, donations and events.
		if (!textOf(d.chatmessage).trim() && !hasPictures(d.chatmessage) && !d.hasDonation && !d.contentimg && !d.event) return;
		pushTo($("feed"), $("feed-empty"), msgItem(d), 150);
	}
	var countTimer = 0;
	listen("chat", function (e) {
		addFeed(e.payload);
		// Keep the number of messages on the source's row up to date, at most once a second.
		var s = sourceById((e.payload || {})._source);
		if (!s || !s.status) return;
		s.status.messages = (s.status.messages || 0) + 1;
		if (!countTimer) countTimer = setTimeout(function () { countTimer = 0; renderSources(sources); }, 1000);
	});
	function sendTest() {
		invoke("send_test_message", { payload: demoMessage() }).then(function () {
			toast(obsClients > 0 ? "Test message sent to OBS" : "Test message sent, but OBS isn't connected yet.");
		}, toastErr);
	}
	$("feed-test").addEventListener("click", sendTest);
	$("feed-clear").addEventListener("click", function () { invoke("clear_overlay").then(function () { toast("Overlay cleared"); }, toastErr); });

	// ---------------- demo messages ----------------
	var DEMO = [
		["Jess", "twitch", "Looking good tonight! 🔥", "#ff7ab6"],
		["Marco_Plays", "youtube", "first time catching the stream live, hi from Lisbon!", "#5ec8ff"],
		["Nova", "kick", "that clutch was insane gg", "#53fc18"],
		["Pixel Pete", "tiktok", "LOL the cat walked across the keyboard 😂", "#ffb347"],
		["Aurora", "twitch", "can you show the settings for the overlay?", "#b18cff"],
		["DJ Kale", "youtube", "hype hype hype 🎉🎉", "#ff6961"],
		["sam", "discord", "brb grabbing snacks", "#8fa3ff"],
		["Lin Wei", "facebook", "Hello everyone 👋", "#77dd77"]
	];
	var demoIdx = 0;
	function avatarFor(name, color) {
		var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="' + color + '"/>' +
			'<text x="32" y="42" font-family="Segoe UI,Arial" font-size="28" font-weight="700" text-anchor="middle" fill="#fff">' + esc(name.charAt(0).toUpperCase()) + "</text></svg>";
		return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
	}
	function demoMessage(donation) {
		var d = DEMO[demoIdx++ % DEMO.length];
		var msg = { chatname: d[0], type: d[1], chatmessage: esc(d[2]), chatimg: avatarFor(d[0], d[3]), nameColor: d[3] };
		if (demoIdx % 5 === 0) msg.membership = "Member · 6 months";
		if (donation) { msg.hasDonation = "$" + [5, 10, 25, 50][demoIdx % 4] + ".00"; msg.chatmessage = "Keep up the great streams!"; }
		return msg;
	}

	// ---------------- overlay editor ----------------
	var cfg = S.withDefaults({});
	var userPresets = {};
	var history = [], future = [];
	var saveTimer;
	var preview = $("preview");
	// Settings a look never changes: they are about your chat, not its style.
	var KEEP = ["customCss", "hideUsers", "keywords", "onlyPlatforms", "hideCommands", "showEvents", "maxLength"];
	// Simple mode shows these, in this order.
	var SIMPLE = ["position", "fontSize", "fontFamily", "textColor", "bgColor", "bgOpacity", "showAvatar", "lifetime"];
	var INTROS = {
		layout: "Where messages appear and how many stay on screen.",
		box: "The shape and color behind each message.",
		text: "Font, size and color of the message text.",
		name: "What shows next to each message.",
		motion: "How messages come in and leave.",
		highlight: "Make donations, members and chosen words stand out.",
		filters: "Choose which messages reach your overlay.",
		advanced: "For people who know CSS. Applied after every other setting."
	};

	function postPreview(packet) {
		try { preview.contentWindow.postMessage({ realline: packet }, "*"); } catch (e) {}
	}
	// Set once the saved overlay settings have loaded; saving before that would replace them.
	var configLoaded = false;
	function saveConfig() {
		if (!configLoaded) return;
		clearTimeout(saveTimer);
		saveTimer = setTimeout(function () {
			var out = {}; for (var k in cfg) out[k] = cfg[k];
			out._presets = userPresets;
			out._v = 2;
			invoke("set_overlay_config", { config: out }).catch(toastErr);
		}, 180);
	}
	function changed(opts) {
		postPreview({ kind: "config", data: cfg });
		saveConfig();
		if (!opts || !opts.skipFields) syncFields();
		markLooks();
	}
	function snapshot() {
		history.push(JSON.stringify(cfg));
		if (history.length > 100) history.shift();
		future = [];
		updateUndo();
	}
	function updateUndo() { $("undo").disabled = !history.length; $("redo").disabled = !future.length; }
	function undo() { if (!history.length) return; future.push(JSON.stringify(cfg)); cfg = S.withDefaults(JSON.parse(history.pop())); changed(); updateUndo(); }
	function redo() { if (!future.length) return; history.push(JSON.stringify(cfg)); cfg = S.withDefaults(JSON.parse(future.pop())); changed(); updateUndo(); }
	$("undo").onclick = undo; $("redo").onclick = redo;
	$("undo").title = "Undo (" + MOD + "Z)";
	$("redo").title = "Redo (" + (IS_MAC ? "⇧⌘Z" : "Ctrl+Y") + ")";
	document.addEventListener("keydown", function (e) {
		if (page !== "editor" || document.querySelector("dialog[open]")) return;
		if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== "range" && e.target.type !== "color") return;
		var k = e.key.toLowerCase();
		if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); }
		if ((e.ctrlKey || e.metaKey) && k === "y") { e.preventDefault(); redo(); }
	});

	// fields
	var fieldEls = {}, sectionBoxes = {};
	function fmt(f, v) {
		if (f.zero && Number(v) === 0) return f.zero;
		return v + (f.unit || "");
	}
	function setValue(key, v, commit) {
		if (commit) snapshot();
		cfg[key] = v;
		changed({ skipFields: true });
		syncField(key);
		syncVisibility();
	}
	function buildFields() {
		var root = $("fields");
		var simple = document.createElement("div");
		simple.className = "simple"; simple.id = "simple-fields";
		root.appendChild(simple);
		var more = document.createElement("p");
		more.className = "simple-more"; more.id = "simple-more";
		more.innerHTML = 'Animations, filters, highlights and more are in <button class="link-btn" type="button">All settings</button>.';
		more.querySelector("button").onclick = function () { setMode("all", true); };
		root.appendChild(more);
		S.SECTIONS.forEach(function (sec, i) {
			var det = document.createElement("details");
			det.className = "section"; det.open = i < 2; det.dataset.id = sec.id;
			det.innerHTML = "<summary>" + esc(sec.title) + "</summary>" + (INTROS[sec.id] ? '<p class="section-intro">' + esc(INTROS[sec.id]) + "</p>" : "");
			var box = document.createElement("div"); box.className = "fields";
			sec.fields.forEach(function (f) { box.appendChild(buildField(f)); });
			det.appendChild(box);
			sectionBoxes[sec.id] = box;
			root.appendChild(det);
		});
	}
	function buildField(f) {
		var id = "f-" + f.key;
		var wrap = document.createElement("div");
		wrap.className = "field"; wrap.dataset.key = f.key; wrap.dataset.search = (f.label + " " + f.key).toLowerCase();
		var top = document.createElement("div"); top.className = "field-top";
		var isGroup = f.type === "segmented" || f.type === "toggle";
		top.innerHTML = (isGroup ? '<span class="lbl" id="' + id + '-l">' : '<label for="' + id + '">') + esc(f.label) + (isGroup ? "</span>" : "</label>") +
			'<span class="right"><span class="val"></span><button type="button" class="reset" title="Back to default" aria-label="Reset ' + esc(f.label) + ' to default">' + icon("reset") + "</button></span>";
		top.querySelector(".reset").onclick = function () { setValue(f.key, f.def, true); };
		var ctrl;
		if (f.type === "range") {
			ctrl = document.createElement("input"); ctrl.type = "range"; ctrl.id = id; ctrl.min = f.min; ctrl.max = f.max; ctrl.step = f.step;
			ctrl.addEventListener("pointerdown", snapshot);
			ctrl.addEventListener("keydown", function (e) { if (/Arrow|Page|Home|End/.test(e.key)) snapshot(); });
			ctrl.addEventListener("input", function () { setValue(f.key, Number(ctrl.value)); });
			ctrl.addEventListener("dblclick", function () { setValue(f.key, f.def, true); });
		} else if (f.type === "color") {
			ctrl = document.createElement("div"); ctrl.className = "color-row";
			var c = document.createElement("input"); c.type = "color"; c.id = id;
			var t = document.createElement("input"); t.type = "text"; t.maxLength = 7; t.spellcheck = false; t.setAttribute("aria-label", f.label + " hex code");
			c.addEventListener("click", snapshot);
			c.addEventListener("input", function () { t.value = c.value; setValue(f.key, c.value); });
			t.addEventListener("change", function () {
				var v = t.value.trim(); if (v.charAt(0) !== "#") v = "#" + v;
				if (/^#[0-9a-f]{3}$/i.test(v)) v = "#" + v.slice(1).split("").map(function (x) { return x + x; }).join("");
				if (/^#[0-9a-f]{6}$/i.test(v)) setValue(f.key, v.toLowerCase(), true); else t.value = cfg[f.key];
			});
			ctrl.appendChild(c); ctrl.appendChild(t);
		} else if (f.type === "toggle") {
			ctrl = document.createElement("button"); ctrl.type = "button"; ctrl.className = "switch"; ctrl.id = id;
			ctrl.setAttribute("role", "switch"); ctrl.setAttribute("aria-labelledby", id + "-l");
			ctrl.innerHTML = "<span></span>";
			ctrl.addEventListener("click", function () { setValue(f.key, !cfg[f.key], true); });
			top.querySelector(".right").appendChild(ctrl);
		} else if (f.type === "segmented") {
			ctrl = document.createElement("div"); ctrl.className = "seg";
			ctrl.setAttribute("role", "radiogroup"); ctrl.setAttribute("aria-labelledby", id + "-l");
			f.options.forEach(function (o) {
				var b = document.createElement("button"); b.type = "button"; b.textContent = o[1]; b.dataset.v = o[0];
				b.setAttribute("role", "radio");
				b.onclick = function () { setValue(f.key, o[0], true); };
				ctrl.appendChild(b);
			});
			radioKeys(ctrl);
		} else if (f.type === "select") {
			ctrl = document.createElement("select"); ctrl.id = id;
			f.options.forEach(function (o) { var op = document.createElement("option"); op.value = o[0]; op.textContent = o[1]; ctrl.appendChild(op); });
			if (f.key === "fontFamily") ctrl.addEventListener("input", function () { ctrl.style.fontFamily = '"' + ctrl.value + '"'; });
			ctrl.addEventListener("change", function () { setValue(f.key, ctrl.value, true); });
		} else if (f.type === "textarea") {
			ctrl = document.createElement("textarea"); ctrl.id = id; ctrl.rows = 6; ctrl.placeholder = f.placeholder || ""; ctrl.spellcheck = false;
			ctrl.addEventListener("focus", snapshot);
			ctrl.addEventListener("input", function () { setValue(f.key, ctrl.value); });
		} else {
			ctrl = document.createElement("input"); ctrl.type = "text"; ctrl.id = id; ctrl.placeholder = f.placeholder || "";
			ctrl.addEventListener("focus", snapshot);
			ctrl.addEventListener("input", function () { setValue(f.key, ctrl.value); });
		}
		wrap.appendChild(top);
		if (f.type !== "toggle") wrap.appendChild(ctrl);
		fieldEls[f.key] = { f: f, wrap: wrap, ctrl: ctrl };
		return wrap;
	}
	// Arrow keys move between options in a radio group, as they do in native controls.
	function radioKeys(group) {
		group.addEventListener("keydown", function (e) {
			var btns = Array.prototype.slice.call(group.querySelectorAll('[role="radio"]'));
			var i = btns.indexOf(document.activeElement); if (i < 0) return;
			var n = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
			if (!n) return;
			e.preventDefault();
			var b = btns[(i + n + btns.length) % btns.length];
			b.focus(); b.click();
		});
	}
	function setRadio(group, value, attr) {
		Array.prototype.forEach.call(group.querySelectorAll('[role="radio"]'), function (b) {
			var on = b.dataset[attr || "v"] === value;
			b.setAttribute("aria-checked", on ? "true" : "false");
			b.tabIndex = on ? 0 : -1;
		});
	}
	function syncField(key) {
		var fe = fieldEls[key]; if (!fe) return;
		var f = fe.f, v = cfg[key], c = fe.ctrl;
		fe.wrap.classList.toggle("changed", JSON.stringify(v) !== JSON.stringify(f.def));
		var val = fe.wrap.querySelector(".val");
		if (f.type === "range") { if (document.activeElement !== c) c.value = v; val.textContent = fmt(f, v); c.setAttribute("aria-valuetext", fmt(f, v)); }
		else if (f.type === "color") { c.children[0].value = v; if (document.activeElement !== c.children[1]) c.children[1].value = v; }
		else if (f.type === "toggle") c.setAttribute("aria-checked", v ? "true" : "false");
		else if (f.type === "segmented") setRadio(c, v);
		else if (f.type === "select") { c.value = v; if (key === "fontFamily") c.style.fontFamily = '"' + v + '"'; }
		else if (document.activeElement !== c) c.value = v;
	}
	function syncVisibility() {
		Object.keys(fieldEls).forEach(function (k) {
			var fe = fieldEls[k], cond = fe.f.showIf, ok = true;
			if (cond) for (var ck in cond) if (cfg[ck] !== cond[ck]) ok = false;
			fe.wrap.classList.toggle("hidden", !ok);
		});
	}
	function syncFields() { Object.keys(fieldEls).forEach(syncField); syncVisibility(); }

	// Simple / All settings
	var mode = store("editorMode") === "all" ? "all" : "simple";
	function setMode(m, focus) {
		mode = m; store("editorMode", m);
		setRadio($("mode-seg"), m, "mode");
		var simple = $("simple-fields");
		if (m === "simple") {
			SIMPLE.forEach(function (k) { if (fieldEls[k]) simple.appendChild(fieldEls[k].wrap); });
		} else {
			S.SECTIONS.forEach(function (sec) { sec.fields.forEach(function (f) { sectionBoxes[sec.id].appendChild(fieldEls[f.key].wrap); }); });
		}
		simple.hidden = $("simple-more").hidden = m !== "simple";
		document.querySelectorAll("details.section").forEach(function (d) { d.hidden = m === "simple"; });
		$("field-search-wrap").hidden = m === "simple";
		$("field-search").value = ""; filterFields("");
		if (focus && m === "all") $("field-search").focus();
	}
	$("mode-seg").querySelectorAll("button").forEach(function (b) { b.addEventListener("click", function () { setMode(b.dataset.mode); }); });
	radioKeys($("mode-seg"));

	function filterFields(q) {
		q = q.trim().toLowerCase();
		var anyAll = false;
		document.querySelectorAll("details.section").forEach(function (det) {
			var any = false;
			det.querySelectorAll(".field").forEach(function (fw) {
				var hit = !q || fw.dataset.search.indexOf(q) !== -1;
				fw.style.display = hit ? "" : "none";
				if (hit) any = true;
			});
			if (mode === "all") det.hidden = !any;
			if (q && any) det.open = true;
			anyAll = anyAll || any;
		});
		$("fields-none").hidden = anyAll || mode === "simple";
	}
	$("field-search").addEventListener("input", function (e) { filterFields(e.target.value); });

	// looks
	function hexA(hex, pct) {
		var h = String(hex || "#000000").replace("#", "");
		var n = parseInt(h.length === 3 ? h.split("").map(function (x) { return x + x; }).join("") : h, 16) || 0;
		return "rgba(" + (n >> 16 & 255) + "," + (n >> 8 & 255) + "," + (n & 255) + "," + (pct / 100) + ")";
	}
	function lookSwatch(values) {
		var v = S.withDefaults(values);
		var bg = v.theme === "minimal" ? "transparent" : hexA(v.bgColor, v.bgOpacity);
		var border = v.borderWidth ? Math.min(v.borderWidth, 2) + "px solid " + v.borderColor : "0";
		var style = "background:" + bg + ";border:" + border + ";border-radius:" + Math.min(v.radius, 14) + "px;color:" + v.textColor + ";font-family:'" + v.fontFamily + "',sans-serif;";
		if (v.theme === "stripe") style += "border-left:3px solid " + v.borderColor + ";";
		if (v.theme === "neon") style += "box-shadow:0 0 8px " + v.borderColor + ";";
		if (v.textOutline) style += "text-shadow:0 0 2px " + v.outlineColor + ",0 0 2px " + v.outlineColor + ";";
		var name = v.nameColorMode === "custom" ? v.nameColor : "#ff7ab6";
		return '<span class="swatch" aria-hidden="true"><span class="bubble" style="' + esc(style) + '">' +
			(v.showAvatar ? '<span class="a"></span>' : "") + '<b style="color:' + esc(name) + '">Jess</b><span>hi chat!</span></span></span>';
	}
	function lookMatches(values) {
		var target = S.withDefaults(values);
		for (var k in S.DEFAULTS) {
			if (KEEP.indexOf(k) !== -1) continue;
			if (JSON.stringify(target[k]) !== JSON.stringify(cfg[k])) return false;
		}
		return true;
	}
	function renderLooks() {
		var box = $("look-grid"); box.innerHTML = "";
		Object.keys(S.PRESETS).forEach(function (name) { box.appendChild(lookCard(name, S.PRESETS[name], false)); });
		Object.keys(userPresets).forEach(function (name) { box.appendChild(lookCard(name, userPresets[name], true)); });
		markLooks();
	}
	function markLooks() {
		document.querySelectorAll("#look-grid .look").forEach(function (b) {
			var values = b._user ? userPresets[b._name] : S.PRESETS[b._name];
			b.setAttribute("aria-pressed", values && lookMatches(values) ? "true" : "false");
		});
	}
	function lookCard(name, values, isUser) {
		var item = document.createElement("div"); item.className = "look-item";
		var b = document.createElement("button"); b.type = "button"; b.className = "look";
		b._name = name; b._user = isUser;
		b.innerHTML = lookSwatch(values) + '<span class="look-name">' + icon("check") + "<span>" + esc(name) + "</span></span>";
		b.onclick = function () {
			snapshot();
			var keep = {}; KEEP.forEach(function (k) { keep[k] = cfg[k]; });
			cfg = S.withDefaults(JSON.parse(JSON.stringify(values)));
			Object.assign(cfg, keep);
			changed();
			toast("Applied " + name + ". Press " + MOD + "Z to undo.");
		};
		item.appendChild(b);
		if (isUser) {
			var del = document.createElement("button"); del.type = "button"; del.className = "del";
			del.setAttribute("aria-label", "Delete look " + name); del.title = "Delete look";
			del.innerHTML = icon("trash");
			del.onclick = function () {
				askConfirm('Delete the look "' + name + '"?', "Your overlay won't change. This can't be undone.", "Delete look", function () {
					delete userPresets[name]; renderLooks(); saveConfig(); toast("Look deleted");
				});
			};
			item.appendChild(del);
		}
		return item;
	}
	$("save-look").onclick = function () {
		textDialog({ title: "Save as a look", input: true, value: "My look", ok: "Save look" }, function (name) {
			name = name.trim();
			if (!name) return "Give your look a name.";
			if (S.PRESETS[name]) return "A built-in look already uses that name. Pick another.";
			var existed = !!userPresets[name];
			var copy = JSON.parse(JSON.stringify(cfg));
			KEEP.forEach(function (k) { delete copy[k]; });
			userPresets[name] = copy; renderLooks(); saveConfig();
			toast(existed ? "Updated " + name : "Saved " + name);
		});
	};
	$("overlay-more").addEventListener("click", function () {
		openMenu($("overlay-more"), [
			{ label: "Copy settings", icon: "download", run: function () {
				textDialog({ title: "Copy your settings", area: true, value: JSON.stringify(cfg, null, 2), ok: "Copy" }, function (v) { copyText(v, "Settings copied"); });
			} },
			{ label: "Paste settings", icon: "upload", run: function () {
				textDialog({ title: "Paste settings", area: true, value: "", ok: "Use these settings" }, function (v) {
					var data; try { data = JSON.parse(v); } catch (e) { return "That isn't valid settings text. Copy it again with Copy settings."; }
					if (!data || typeof data !== "object" || Array.isArray(data)) return "That isn't valid settings text. Copy it again with Copy settings.";
					snapshot(); cfg = S.withDefaults(data); changed(); toast("Settings pasted. Press " + MOD + "Z to undo.");
				});
			} },
			"-",
			{ label: "Reset all settings", icon: "reset", danger: true, run: function () {
				askConfirm("Reset all overlay settings?", "Every setting goes back to its default. Your saved looks are kept, and you can undo this.", "Reset settings", function () {
					snapshot(); cfg = S.withDefaults({}); changed(); toast("Settings reset. Press " + MOD + "Z to undo.");
				});
			} }
		]);
	});

	// preview stage
	$("bg-choice").addEventListener("change", function (e) { $("stage").className = "stage bg-" + e.target.value; store("stageBg", e.target.value); });
	$("size-choice").addEventListener("change", function (e) {
		var w = Number(e.target.value);
		$("frame-box").classList.toggle("fill", !w);
		$("frame-box").style.width = w ? w + "px" : "";
	});
	var savedBg = store("stageBg");
	if (savedBg) { $("bg-choice").value = savedBg; $("stage").className = "stage bg-" + savedBg; }
	var demoTimer, demoOn = true;
	function demoTick() {
		clearTimeout(demoTimer);
		if (!demoOn || page !== "editor") return;
		postPreview({ kind: "message", data: demoMessage(Math.random() < 0.12) });
		demoTimer = setTimeout(demoTick, 1400 + Math.random() * 1600);
	}
	$("demo-auto").addEventListener("click", function () {
		demoOn = !demoOn;
		$("demo-auto").setAttribute("aria-checked", demoOn ? "true" : "false");
		demoTick();
	});
	$("demo-more").addEventListener("click", function () {
		openMenu($("demo-more"), [
			{ label: "Add a message", icon: "chat", run: function () { postPreview({ kind: "message", data: demoMessage() }); } },
			{ label: "Add a donation", icon: "plus", run: function () { postPreview({ kind: "message", data: demoMessage(true) }); } },
			{ label: "Clear the preview", icon: "x", run: function () { postPreview({ kind: "clear" }); } }
		]);
	});
	$("demo-obs").addEventListener("click", sendTest);

	var previewLoaded = false;
	preview.addEventListener("load", function () {
		previewLoaded = true;
		postPreview({ kind: "config", data: cfg });
		for (var i = 0; i < 4; i++) postPreview({ kind: "message", data: demoMessage(i === 2) });
		demoTick();
	});
	function editorShown() {
		if (!preview.src) preview.src = "http://127.0.0.1:" + info.port + "/overlay?preview=1";
		else if (previewLoaded) demoTick();
	}

	// ---------------- start ----------------
	buildFields();
	setMode(mode);
	updateUndo();
	// Asks again for a few seconds if the app isn't ready yet, instead of leaving placeholders.
	function appInfo(tries) {
		return invoke("app_info").catch(function (err) {
			if (tries <= 0) throw err;
			return new Promise(function (r) { setTimeout(r, 500); }).then(function () { return appInfo(tries - 1); });
		});
	}
	appInfo(20).then(function (i) {
		info = i;
		document.body.classList.toggle("android", i.platform === "android");
		document.body.classList.toggle("ios", i.platform === "ios");
		if (i.platform === "android") checkBackground();
		showLinks(i);
		checkUpdate();
		setObs(i.obsClients);
		document.querySelectorAll("img[data-icon]").forEach(function (img) { img.src = iconUrl(img.dataset.icon); });
		return invoke("get_overlay_config");
	}).then(function (saved) {
		saved = saved || {};
		userPresets = saved._presets && typeof saved._presets === "object" ? saved._presets : {};
		delete saved._presets;
		// Version 2 shows chat events (follows, subs…) on the overlay by default.
		var upgrade = (saved._v || 1) < 2;
		delete saved._v;
		cfg = S.withDefaults(saved);
		configLoaded = true;
		if (upgrade) { cfg.showEvents = true; saveConfig(); }
		syncFields();
		renderLooks();
	}).catch(toastErr).then(refreshSources).then(function () { return invoke("tiktok_account"); }).then(setTikTok, function () {});
})();
