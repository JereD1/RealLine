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
		var one = mockState.sources.filter(function (x) { return x.id === args.id; })[0];
		switch (cmd) {
			case "background_status": return Promise.resolve({ allowed: !/platform=android/.test(location.search) });
			case "uninstall_info": return Promise.resolve({ kind: "portable", path: "C:\\Users\\you\\Downloads\\RealLine.exe" });
			case "tiktok_account": return Promise.resolve({ loggedIn: !!mockState.tiktok });
			case "tiktok_login": setTimeout(function () { mockState.tiktok = true; emitLocal("tiktok", { loggedIn: true }); }, 1500); return Promise.resolve();
			case "tiktok_logout": mockState.tiktok = false; emitLocal("tiktok", { loggedIn: false }); return Promise.resolve();
			case "app_info": return Promise.resolve(Object.assign({ port: 8789, version: "0.2.0", obsClients: 0, platform: (/platform=(android|ios)/.exec(location.search) || [0, "desktop"])[1] }, mockLinks()));
			case "new_overlay_link": mockState.session = "new" + Date.now().toString(36); return Promise.resolve(mockLinks());
			case "set_online_base":
				if (args.url && !/^https:\/\//.test(args.url)) return Promise.reject("The address must start with https:// so OBS and browsers can load it.");
				mockState.base = args.url ? args.url.replace(/\/?$/, "/") : ""; return Promise.resolve(mockLinks());
			case "list_sources": return Promise.resolve(mockState.sources);
			case "get_overlay_config": return Promise.resolve(mockState.overlay);
			case "set_overlay_config": mockState.overlay = args.config; return Promise.resolve();
			case "youtube_lookup": return new Promise(function (done) { setTimeout(function () { done(mockChannel(decodeURIComponent(args.url).replace(/^.*(?:search_query=|youtube\.com\/@?)/, "").replace(/\/live$/, ""))); }, 600); });
			case "set_channel_streams": one.skip = args.skip; mockStreams(one); return mockChanged();
			case "add_source":
				var s = { id: String(Date.now()), platform: args.platform, label: args.label, url: args.url, visible: false, skip: args.skip || [], status: { messages: 0, capturing: null } };
				mockState.sources.push(s); mockConnect(s); mockChanged();
				return Promise.resolve(s);
			case "remove_source": mockState.sources = mockState.sources.filter(function (x) { return x.id !== args.id && x.parent !== args.id; }); return mockChanged();
			case "rename_source": one.label = args.label; return mockChanged();
			case "set_source_on":
				one.off = !args.on; one.status = { messages: 0, capturing: null }; delete one.channel;
				mockState.sources = mockState.sources.filter(function (x) { return x.parent !== args.id; });
				if (args.on) mockConnect(one);
				return mockChanged();
			case "reload_source": one.status = { messages: 0, capturing: null }; mockConnect(one); return mockChanged();
			case "set_source_visible": one.visible = args.visible; return mockChanged();
			case "send_test_message": emitLocal("chat", args.payload); return Promise.resolve();
			default: return Promise.resolve();
		}
	}
	function mockChanged() { emitLocal("sources", mockState.sources); return Promise.resolve(); }
	function mockConnect(s) { setTimeout(function () { if (s.off) return; s.status = { messages: 0, capturing: true }; if (s.platform === "youtube") mockStreams(s); mockChanged(); }, 1500); }
	// Preview only: "many" has 12 streams, "off" isn't live, "nobody" doesn't exist, others have 2.
	function mockChannel(name) {
		if (/nobody/.test(name)) return { found: null };
		var titles = /off/.test(name) ? [] : /many/.test(name) ? "lofi hip hop radio|jazz lofi radio|sleep lofi radio|synthwave radio|sad lofi radio|asian lofi radio|dark ambient radio|piano radio|guitar radio|rain sounds|fireplace|study with me".split("|") : ["Late night ranked", "Vertical stream"];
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
	var each = function (list, fn) { Array.prototype.forEach.call(typeof list === "string" ? document.querySelectorAll(list) : list, fn); };
	var info = { port: 8789, overlayUrl: "http://127.0.0.1:8789/overlay" };
	function iconUrl(type) { return "http://127.0.0.1:" + info.port + "/icons/" + encodeURIComponent(type) + ".png"; }
	function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
	function icon(name, cls) { return '<svg class="i' + (cls ? " " + cls : "") + '" aria-hidden="true"><use href="#i-' + name + '"/></svg>'; }
	function store(key, v) { try { if (v === undefined) return localStorage.getItem("realline." + key); localStorage.setItem("realline." + key, v); } catch (e) {} return null; }
	// Phones, and very small windows, show one page at a time (the same condition as in style.css).
	var small = window.matchMedia("(max-width: 699px), (orientation: landscape) and (max-height: 500px)");
	function whenChanged(query, fn) { if (query.addEventListener) query.addEventListener("change", fn); else query.addListener(fn); }

	// A short message at the bottom, with one thing to do if there is one: { label, run }.
	var toastTimer;
	function toast(text, doIt, isError) {
		var t = $("toast"), b = $("toast-do");
		$("toast-text").textContent = text;
		b.hidden = !doIt;
		if (doIt) { b.textContent = doIt.label; b.onclick = function () { t.classList.remove("show"); doIt.run(); }; }
		t.classList.toggle("error", !!isError); t.classList.add("show");
		clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove("show"); }, isError || doIt ? 5000 : 2800);
	}
	function toastErr(e) { toast(String(e && e.message || e), null, true); }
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
		var label = btn.querySelector(".label");
		if (btn._orig == null) btn._orig = label.textContent;
		label.textContent = text;
		clearTimeout(btn._t);
		btn._t = setTimeout(function () { label.textContent = btn._orig; }, 1800);
	}

	// ---------------- pages ----------------
	// "chats" and "overlay"; on phones the live chat is a page of its own, "live".
	var page = "chats";
	function go(name) {
		closeAll();
		page = name;
		document.body.dataset.page = name;
		each("[data-go]", function (b) { if (b.dataset.go === name) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
		$("shell").scrollTop = $("middle").scrollTop = 0;
		showStage();
		var h = $(name === "overlay" ? "overlay-h" : name === "live" ? "live-h" : small.matches ? "chats-h" : "chats-page-h");
		h.tabIndex = -1; h.focus({ preventScroll: true });
	}
	each("[data-go]", function (b) { b.addEventListener("click", function () { go(b.dataset.go); }); });
	$("edit-look").addEventListener("click", function () { go("overlay"); });
	$("see-all").addEventListener("click", function () { go("overlay"); $("looks-h").scrollIntoView({ block: "start" }); });
	whenChanged(small, function () {
		closeMenu(); closeAll(); applyMode(); addHints();
		if (!small.matches && page === "live") go("chats"); else showStage();
	});

	// ---------------- menus ----------------
	// An item: { label, icon, run, danger, hint }, a switch { label, on, run }, one of several { label, picked, run },
	// the thing to do first { main, run }, or "-" for a line. On phones a menu comes up from the bottom.
	var menu = $("menu"), menuAnchor = null;
	function openMenu(anchor, items, o) {
		if (menuAnchor === anchor) { closeMenu(); return; }
		closeMenu();
		o = o || {};
		menu.innerHTML = o.head || "";
		menu.setAttribute("aria-label", o.label || anchor.getAttribute("aria-label") || "Options");
		items.forEach(function (it) {
			if (it === "-") { menu.appendChild(document.createElement("hr")); return; }
			var b = document.createElement("button"), box = menu;
			b.type = "button";
			b.setAttribute("role", "on" in it ? "menuitemcheckbox" : "picked" in it ? "menuitemradio" : "menuitem");
			if ("on" in it) b.setAttribute("aria-checked", it.on ? "true" : "false");
			if ("picked" in it) b.setAttribute("aria-checked", it.picked ? "true" : "false");
			if (it.danger) b.className = "danger";
			if (it.main) { box = document.createElement("div"); box.className = "do"; menu.appendChild(box); }
			b.innerHTML = ("picked" in it ? icon("check", "mark") : it.icon ? icon(it.icon) : "") + "<span>" + esc(it.main || it.label) + "</span>" + (it.hint ? "<small>" + esc(it.hint) + "</small>" : "") +
				("on" in it ? '<span class="switch' + (it.on ? " on" : "") + '"><span></span></span>' : "");
			b.addEventListener("click", function () { closeMenu(true); it.run(); });
			box.appendChild(b);
		});
		menu.hidden = $("scrim").hidden = false;
		menu.style.left = menu.style.top = "";
		if (!small.matches) {
			var r = anchor.getBoundingClientRect(), w = menu.offsetWidth, h = menu.offsetHeight;
			var left = o.side ? r.right + 6 : r.right - w, top = o.side ? r.top : r.bottom + 6;
			if (!o.side && top + h > innerHeight - 8) top = r.top - h - 6;
			menu.style.left = Math.max(8, Math.min(left, innerWidth - w - 8)) + "px";
			menu.style.top = Math.max(8, Math.min(top, innerHeight - h - 8)) + "px";
		}
		menuAnchor = anchor; anchor.setAttribute("aria-expanded", "true");
		menu.scrollTop = 0;
		var first = menu.querySelector("button"); if (first) first.focus({ preventScroll: true });
	}
	function closeMenu(refocus) {
		if (!menuAnchor) return;
		var a = menuAnchor;
		menuAnchor = null; openChatId = null;
		menu.hidden = $("scrim").hidden = true; a.setAttribute("aria-expanded", "false");
		if (refocus && document.contains(a)) a.focus({ preventScroll: true });
	}
	document.addEventListener("mousedown", function (e) { if (menuAnchor && !menu.contains(e.target) && !menuAnchor.contains(e.target)) closeMenu(); });
	menu.addEventListener("keydown", function (e) {
		var btns = Array.prototype.slice.call(menu.querySelectorAll("button")), i = btns.indexOf(document.activeElement);
		if (e.key === "Escape") { e.preventDefault(); closeMenu(true); }
		else if (e.key === "ArrowDown") { e.preventDefault(); btns[(i + 1) % btns.length].focus(); }
		else if (e.key === "ArrowUp") { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length].focus(); }
		else if (e.key === "Home" || e.key === "End") { e.preventDefault(); btns[e.key === "Home" ? 0 : btns.length - 1].focus(); }
		else if (e.key === "Tab") { e.preventDefault(); closeMenu(true); }
	});
	window.addEventListener("resize", function () { if (!small.matches) closeMenu(); });

	// ---------------- dialogs ----------------
	each("[data-close]", function (b) { b.addEventListener("click", function () { b.closest("dialog").close(); }); });
	// A click next to these closes them too. (Not where something was typed or ticked.)
	each("#obs-dialog, #help-dialog, #confirm-dialog, #uninstall-dialog", function (d) {
		d.addEventListener("mousedown", function (e) {
			var r = d.getBoundingClientRect();
			if (e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) d.close();
		});
	});

	// In-app confirm: the macOS web view has no handler for window.confirm(), which then always answers "no".
	var confirmCb;
	function askConfirm(title, body, okLabel, cb) {
		confirmCb = cb;
		$("confirm-h").textContent = title;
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
		$("text-h").textContent = o.title;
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
		if (on) store("obsSeen", "1");
		$("obs-status").textContent = on ? (obsClients > 1 ? "OBS connected (" + obsClients + ")" : "OBS connected") : "OBS not connected";
		$("obs-dialog-text").textContent = on ? "OBS is connected. Your chat is on stream." : "Waiting for OBS… This changes as soon as OBS opens the link.";
		each([$("obs-dot"), $("obs-dialog-dot")], function (d) { d.classList.toggle("ok", on); });
		showNotices(); lookLine();
	}
	listen("obs", function (e) { setObs(e.payload); });
	function copyOverlayLink(btn) {
		copyText(info.overlayUrl, "Link copied. Paste it into a Browser source in OBS.");
		flashButton(btn, "Copied");
	}
	each(".copy-link, #obs-dialog-copy", function (b) { b.addEventListener("click", function () { copyOverlayLink(b); }); });
	$("obs-local-copy").addEventListener("click", function () {
		copyText(info.localUrl, "Link copied. It works in OBS on this computer only.");
		flashButton($("obs-local-copy"), "Copied");
	});
	// links: { overlayUrl, onlineUrl (null until a web address is set), localUrl, onlineBase }
	function showLinks(links) {
		info.overlayUrl = links.overlayUrl;
		info.localUrl = links.localUrl;
		var online = !!links.onlineUrl;
		$("obs-link").textContent = links.overlayUrl;
		$("obs-local-link").textContent = links.localUrl;
		$("obs-step1").textContent = online
			? "Copy your overlay link. It's a web page that works in OBS on any computer, and in other streaming apps that can show a web page."
			: "Copy your overlay link. It works in OBS on this computer. To use OBS on another computer, set an overlay web address below.";
		$("obs-private").hidden = !online;
		// The offline link only works in OBS on the same device, so phones don't offer it.
		$("local-link").hidden = !online || isPhoneApp();
		$("obs-step5").textContent = info.platform === "android"
			? "Keep RealLine running while you stream. You can switch apps or lock your phone."
			: info.platform === "ios"
				? "Keep RealLine open on screen while you stream."
				: "Keep RealLine open while you stream. You can minimize it.";
		$("online-setup").open = !online;
		$("online-base").value = links.onlineBase || "";
	}
	function isPhoneApp() { return info.platform === "android" || info.platform === "ios"; }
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
	function openObsHelp() { $("help-dialog").close(); $("obs-dialog").showModal(); $("obs-dialog-copy").focus(); }
	each("#open-obs, #help-obs, #obs-note-open", function (b) { b.addEventListener("click", openObsHelp); });
	$("obs-note-later").addEventListener("click", function () { store("obsSeen", "1"); showNotices(); });

	// ---------------- help, links and updates ----------------
	// Opens one of RealLine's web pages in the browser. Where that isn't possible (iPhone),
	// the link is copied instead.
	function openLink(url) {
		invoke("open_link", { url: url }).catch(function () { copyText(url, "Link copied. Paste it into your browser."); });
	}
	each("[data-link]", function (b) { b.addEventListener("click", function () { openLink(b.dataset.link); }); });
	$("open-help").addEventListener("click", function () {
		$("about-version").textContent = "RealLine " + (info.version || "");
		$("about-updates").hidden = info.platform !== "desktop";
		$("open-uninstall").hidden = !uninstall || uninstall.kind === "other";
		$("help-dialog").showModal();
	});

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
		showNotices();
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
		showNotices();
	});

	// ---------------- uninstall ----------------
	var uninstall = null;
	invoke("uninstall_info").then(function (u) { uninstall = u; }).catch(function () {});
	$("open-uninstall").addEventListener("click", function () {
		var u = uninstall, where = u.path ? " (" + u.path + ")" : "";
		var body, note = "", ok = "Uninstall", askData = true;
		if (u.kind === "installed") {
			body = "RealLine will close and the Windows uninstaller will open. Follow its steps to finish.";
			note = "To also delete your chats, overlay style and chat sign-ins, tick \u201cDelete the application data\u201d in the uninstaller.";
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
		$("help-dialog").close();
		$("uninstall-dialog").showModal();
		$("uninstall-cancel").focus();
	});
	$("uninstall-cancel").onclick = function () { $("uninstall-dialog").close(); };
	$("uninstall-form").addEventListener("submit", function (e) {
		e.preventDefault();
		$("uninstall-ok").disabled = true;
		invoke("uninstall_app", { deleteData: uninstall.kind !== "installed" && $("uninstall-data").checked }).then(function () {
			$("uninstall-dialog").close();
			if (mock) toast("Demo: RealLine would close and uninstall now");
		}).catch(function (err) {
			$("uninstall-error").textContent = String(err && err.message || err);
			$("uninstall-ok").disabled = false;
		});
	});

	// ---------------- platforms ----------------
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
	// ask: what to type, as the list of platforms says it. site: the platform's own addresses.
	// named: a channel is found by its name; the others need a link.
	var PLATFORMS = [
		{ id: "youtube", name: "YouTube", named: true, site: /(^|\.)youtube\.com$|^youtu\.be$/i, ask: "Channel name or live link", placeholder: "YouTube channel name, for example @LofiGirl",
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
		{ id: "twitch", name: "Twitch", named: true, site: /(^|\.)twitch\.tv$/i, at: "twitch.tv/", ask: "Channel name", placeholder: "Twitch channel name, for example shroud",
			hint: "The name at the end of your channel link: twitch.tv/shroud → shroud. Pasting the whole link works too.",
			url: function (v) {
				var c = cleanSlug(v, "twitch.tv");
				if (!c) throw new Error("Enter your Twitch channel name.");
				if (!/^[a-z0-9_]{2,25}$/i.test(c)) throw new Error("That isn't a Twitch channel name. Names use only letters, numbers and underscores.");
				return "https://www.twitch.tv/popout/" + c.toLowerCase() + "/chat?popout=";
			} },
		{ id: "kick", name: "Kick", named: true, site: /(^|\.)kick\.com$/i, at: "kick.com/", ask: "Channel name", placeholder: "Kick channel name, for example xqc",
			hint: "The name at the end of your channel link: kick.com/xqc → xqc.",
			url: function (v) {
				var c = cleanSlug(v, "kick.com");
				if (!c) throw new Error("Enter your Kick channel name.");
				if (!/^[a-z0-9_-]{2,40}$/i.test(c)) throw new Error("That isn't a Kick channel name. Names use only letters, numbers, dashes and underscores.");
				return "https://kick.com/popout/" + c.toLowerCase() + "/chat";
			} },
		{ id: "tiktok", name: "TikTok", named: true, site: /(^|\.)tiktok\.com$/i, at: "tiktok.com/@", ask: "Username", placeholder: "TikTok username, for example @creator",
			hint: "The TikTok account that goes live. The @ is optional.",
			url: function (v) {
				var c = cleanSlug(v, "tiktok.com");
				if (!c) throw new Error("Enter the TikTok username.");
				if (!/^[a-z0-9_.]{2,30}$/i.test(c)) throw new Error("That isn't a TikTok username. Usernames use only letters, numbers, dots and underscores.");
				return "https://www.tiktok.com/@" + c + "/live";
			} },
		{ id: "instagramlive", icon: "instagram", name: "Instagram", named: true, site: /(^|\.)instagram\.com$/i, at: "instagram.com/", ask: "Username", placeholder: "Instagram username, for example @creator",
			hint: "The Instagram account that's live. Instagram wants you to log in: open the chat page from your list and do it there.",
			url: function (v) {
				var c = cleanSlug(v, "instagram.com");
				if (!c) throw new Error("Enter the Instagram username.");
				if (!/^[a-z0-9_.]{1,30}$/i.test(c)) throw new Error("That isn't an Instagram username. Usernames use only letters, numbers, dots and underscores.");
				return "https://www.instagram.com/" + c + "/live/";
			} },
		{ id: "facebook", name: "Facebook", site: /(^|\.)(facebook|workplace)\.com$|(^|\.)fb\.watch$/i, ask: "Live video link", placeholder: "Link of your Facebook live video",
			hint: "Open the live video on Facebook and copy its link. You may need to log in on the chat page.",
			url: function (v) { return needLink(v, this.site, "That isn't a Facebook link. Copy the link of the live video."); } },
		{ id: "rumble", name: "Rumble", site: /(^|\.)rumble\.com$/i, ask: "Live stream link", placeholder: "Link of your Rumble live stream",
			hint: "Copy the link of your Rumble live stream or its chat pop-out.",
			url: function (v) { return needLink(v, this.site, "That isn't a Rumble link. Copy the link of your live stream."); } },
		{ id: "x", name: "X", site: /(^|\.)(x|twitter)\.com$/i, ask: "Broadcast link", placeholder: "Link of your X broadcast",
			hint: "Copy the link of the live broadcast. It looks like x.com/i/broadcasts/…",
			url: function (v) { return needLink(v, this.site, "That isn't an X link. Copy the link of the live broadcast."); } },
		{ id: "discord", name: "Discord", site: /(^|\.)discord\.com$/i, ask: "Channel link", placeholder: "Link of the Discord channel",
			hint: "Open the text channel at discord.com in your browser and copy the link. You'll log in on the chat page.",
			url: function (v) { return needLink(v, this.site, "That isn't a Discord link. Open the channel at discord.com and copy the link."); } },
		{ id: "other", icon: "unknown", name: "Other site", ask: "Chat page link", placeholder: "Link of the chat page",
			hint: "Works with more than 150 chat sites. Paste the link of the chat page and RealLine picks the right reader for it.",
			url: function (v) { return needLink(v, null); } }
	];
	function platformById(id) { return PLATFORMS.filter(function (p) { return p.id === id; })[0]; }
	function platformName(id) { var p = platformById(id); return p ? p.name : id; }
	function platformIcon(id) { var p = platformById(id); return iconUrl((p && p.icon) || id); }
	// The platform of a link, or null when this isn't one. ("nova.live" is a name, "kick.com/nova" a link.)
	function linkPlatform(v) {
		var m = /^(?:https?:\/\/)?([^\/?#\s]+\.[^\/?#\s]+)/i.exec(v);
		if (!m) return null;
		var known = PLATFORMS.filter(function (p) { return p.site && p.site.test(m[1]); })[0];
		return known || (/^https?:\/\//i.test(v) || /^\S+\.\S+\/\S/.test(v) ? platformById("other") : null);
	}
	// What a chat is called in the list until it's renamed.
	function firstName(p, raw) {
		raw = String(raw || "").trim();
		if (p.at) return cleanSlug(raw, p.at.replace(/\/.*$/, "")) || p.name;
		if (p.id === "youtube") {
			var ch = /youtube\.com\/(?:c\/|user\/)?(@?[^\/?#]+)/i.exec(raw);
			if (!/[\/]/.test(raw)) return raw.replace(/^@/, "");
			return ch && !/^(watch|live|live_chat|shorts|embed|channel|results)$/i.test(ch[1]) ? decodeURIComponent(ch[1]).replace(/^@/, "") : "YouTube live";
		}
		if (p.id !== "other") return p.name;
		try { return new URL(/^https?:/i.test(raw) ? raw : "https://" + raw).hostname.replace(/^www\./, ""); } catch (e) { return p.name; }
	}
	function shortUrl(u) { try { u = decodeURI(u); } catch (e) {} return String(u).replace(/^https?:\/\/(www\.)?/, "").replace(/\?.*$/, ""); }

	// ---------------- adding a chat ----------------
	// One box for everything. A name is offered on every platform where chats are found by name,
	// a link on its own platform. Platforms can also be picked first, for those who'd rather be asked.
	var addBox = $("add"), addInput = $("add-input"), addPanel = $("add-panel");
	var picked = null, asked = null, rows = [], problem = "", lookTimer = 0, lookups = {}, lookupPage = false;

	function addHints() {
		addInput.placeholder = picked ? picked.placeholder : small.matches ? "Add a chat by channel name" : "Add a chat: type a channel name or paste a link";
	}
	addHints();
	function openAdd() {
		if (addPanel.hidden) { addPanel.hidden = false; addInput.setAttribute("aria-expanded", "true"); $("add-close").hidden = false; }
		showAdd();
	}
	function closeAdd(keep) {
		clearTimeout(lookTimer);
		addPanel.hidden = true; addInput.setAttribute("aria-expanded", "false"); $("add-close").hidden = true;
		if (!keep || rows.some(function (r) { return r.added; })) { addInput.value = ""; pickPlatform(null); }
		asked = null; rows = []; lookups = {};
		addPanel.innerHTML = ""; $("add-said").textContent = "";
		if (lookupPage) { lookupPage = false; invoke("youtube_lookup_page", { open: false }).catch(function () {}); }
	}
	function pickPlatform(p) {
		picked = p;
		$("add-glass").style.display = p ? "none" : "";
		$("add-picked").hidden = !p;
		if (p) $("add-picked").src = iconUrl(p.icon || p.id);
		addHints();
	}
	function note(html) { var p = document.createElement("p"); p.className = "note"; p.innerHTML = html; addPanel.appendChild(p); return p; }
	function showAdd() {
		var v = addInput.value.trim(), what = (picked ? picked.id : "") + "|" + v;
		if (what === asked) return;
		asked = what; rows = []; problem = "";
		clearTimeout(lookTimer);
		addPanel.innerHTML = "";
		if (!v && picked) { note(esc(picked.hint)); return; }
		var link = linkPlatform(v), list = picked ? [picked] : link ? [link] : PLATFORMS.filter(function (p) { return p.named; });
		if (!v || (!picked && !link && v.length < 2)) { showPlatforms(); return; }
		list.forEach(function (p) {
			var name = p.named && p.id !== "youtube" && !/\//.test(v) ? v.replace(/\s+/g, "") : v;
			try { rows.push(addRow(p, name, p.url(name))); } catch (err) { problem = err.message; }
		});
		if (!rows.length) {
			// A picked platform's rules, until what's typed fits them. Enter says what's wrong.
			note(esc(picked ? picked.hint : problem));
			return;
		}
		if (list.length > 1) note("Streaming on Facebook, Rumble, X, Discord or another site? Paste the link here instead.");
		// Look things up once the typing stops.
		lookTimer = setTimeout(function () { rows.forEach(function (r) { if (r.look) r.look(); }); }, 600);
		if (!lookupPage && rows.some(function (r) { return r.channel; })) { lookupPage = true; invoke("youtube_lookup_page", { open: true }).catch(function () {}); }
	}
	function showPlatforms() {
		var h = document.createElement("h2"), box = document.createElement("div");
		h.textContent = "Where do you stream?"; box.className = "picks";
		PLATFORMS.forEach(function (p) {
			var b = document.createElement("button"); b.type = "button";
			b.innerHTML = '<img alt="" src="' + iconUrl(p.icon || p.id) + '"><span class="two"><b>' + esc(p.name) + "</b><small>" + esc(p.ask) + "</small></span>";
			b.addEventListener("click", function () { pickPlatform(p); addInput.focus(); showAdd(); });
			box.appendChild(b);
		});
		addPanel.appendChild(h); addPanel.appendChild(box);
	}
	function alreadyIn(p, url) { return sources.some(function (s) { return s.platform === p.id && s.url === url; }); }
	// One chat that can be added. For a YouTube channel it first finds the channel and its streams.
	function addRow(p, name, url) {
		var el = document.createElement("div"), more = null, row = { p: p, url: url, label: firstName(p, name) };
		el.className = "found";
		el.innerHTML = '<img alt="' + esc(p.name) + '" src="' + iconUrl(p.icon || p.id) + '"><span class="two"><b></b><small></small></span><button type="button" class="btn"></button>';
		var title = el.querySelector("b"), meta = el.querySelector("small"), b = row.button = el.querySelector("button");
		var where = p.at ? p.at + row.label.replace(/^@/, "") : p.id === "youtube" ? "" : "Opens " + shortUrl(url);
		row.say = function (text, bad) { meta.textContent = text; meta.title = text; meta.classList.toggle("bad", !!bad); };
		row.show = function () {
			title.textContent = row.label;
			row.added = row.added || alreadyIn(p, row.url);
			b.textContent = row.added ? "Added" : "Add";
			b.disabled = row.added || !!row.waiting; b.classList.toggle("done", row.added);
			b.setAttribute("aria-label", (row.added ? "Added " : "Add ") + row.label + " on " + p.name);
			b.classList.toggle("main", !row.added && (!!row.live || rows.length === 1));
			if (row.added && more) { more.remove(); more = null; }
		};
		row.say(where);
		if (p.id === "youtube") {
			if (/\/live_chat\?/.test(url)) row.say("The chat of this one stream");
			else {
				row.channel = row.waiting = true;
				row.say("Looking on YouTube…");
				row.look = function () {
					lookUp(url).then(function (l) {
						if (rows.indexOf(row) < 0) return;
						var c = l.channel, n = c ? c.streams.length : 0;
						row.waiting = false; row.live = n > 0;
						if (l.state === "missing") { row.say("No channel by that name. Check the spelling, or type its @handle."); b.hidden = true; }
						else if (l.state === "offline") row.say("Can't reach YouTube right now. You can still add it; RealLine keeps trying.");
						else {
							// The channel's own address keeps working if a search would find another one later.
							row.url = "https://www.youtube.com" + c.path + "/live"; row.label = c.name || row.label;
							row.say((n > 1 ? n + " streams live now, " : n ? "Live now, " : "Not live right now, ") + "youtube.com" + decodeURI(c.path));
						}
						row.show();
						if (n > 1 && !row.added) {
							more = document.createElement("div"); more.className = "streams";
							row.picker = streamPicker(more, c, null, function (on) { b.disabled = !on; });
							el.parentNode.insertBefore(more, el.nextSibling);
						}
						$("add-said").textContent = row.label + " on YouTube: " + meta.textContent;
						if (row.wanted && !row.picker && !b.hidden) add(row);
					});
				};
			}
		} else if (p.id === "twitch") {
			row.look = function () { twitchLive(row.label.toLowerCase()).then(function (on) { if (!on || rows.indexOf(row) < 0) return; row.live = true; row.say("Live now, " + where); row.show(); }); };
		}
		b.addEventListener("click", function () { add(row); });
		addPanel.appendChild(el);
		setTimeout(row.show); // once all rows are there
		return row;
	}
	function add(row) {
		var b = row.button, focused = document.activeElement === b;
		b.disabled = true; b.textContent = "Adding…";
		invoke("check_source_url", { url: row.url })
			.then(function () { return invoke("add_source", { platform: row.p.id, label: row.label, url: row.url, skip: row.picker ? row.picker.skip() : [] }); })
			.then(function () {
				row.added = true; row.show();
				toast(row.label + " added");
				refreshSources();
				if (rows.length === 1) { closeAdd(); if (small.matches) addInput.blur(); }
				else if (focused) addInput.focus();
			})
			.catch(function (err) { row.show(); row.say(String(err && err.message || err), true); });
	}
	function lookUp(url) {
		var l = lookups[url];
		if (l && l.state !== "offline") return l.done;
		l = lookups[url] = { url: url, state: "looking" };
		l.done = invoke("youtube_lookup", { url: url }).then(function (r) {
			l.channel = r && r.found;
			l.state = r && r.error ? "offline" : l.channel ? "found" : "missing";
		}, function () { l.state = "offline"; }).then(function () { return l; });
		return l.done;
	}
	// Twitch keeps a small picture of every channel that's live, and sends you elsewhere for the others.
	function twitchLive(name) {
		return fetch("https://static-cdn.jtvnw.net/previews-ttv/live_user_" + encodeURIComponent(name) + "-80x45.jpg", { redirect: "manual", cache: "no-store" })
			.then(function (r) { return r.ok; }, function () { return false; });
	}

	addInput.addEventListener("focus", openAdd);
	addInput.addEventListener("click", openAdd);
	addInput.addEventListener("input", openAdd);
	$("add-close").addEventListener("click", function () { closeAdd(); addInput.blur(); });
	addBox.addEventListener("submit", function (e) {
		e.preventDefault();
		openAdd();
		var ready = rows.filter(function (r) { return !r.added && !r.button.hidden && !r.button.disabled; });
		if (rows.length === 1) { if (ready.length) add(rows[0]); else rows[0].wanted = true; }
		else if (ready.length) ready[0].button.focus();
		else if (problem) { addPanel.innerHTML = ""; note(esc(problem)).classList.add("error"); asked = null; }
	});
	addBox.addEventListener("keydown", function (e) {
		var stops = [addInput].concat(Array.prototype.slice.call(addPanel.querySelectorAll("button:not(:disabled), input:not(:disabled)")));
		var i = stops.indexOf(document.activeElement);
		if (e.key === "Escape") {
			e.preventDefault();
			var had = addInput.value || picked;
			closeAdd(); if (had) { addInput.focus(); openAdd(); } else addInput.blur();
		}
		else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !addPanel.hidden && i >= 0) { e.preventDefault(); stops[(i + (e.key === "ArrowDown" ? 1 : stops.length - 1)) % stops.length].focus(); }
		else if (e.key === "Backspace" && document.activeElement === addInput && !addInput.value && picked) { pickPlatform(null); showAdd(); }
	});
	// Clicking or tabbing elsewhere puts the list away; what was typed stays.
	function leftAdd(e) { if (!addPanel.hidden && !addBox.contains(e.target)) closeAdd(true); }
	document.addEventListener("mousedown", leftAdd);
	document.addEventListener("focusin", leftAdd);
	document.addEventListener("keydown", function (e) {
		if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || document.querySelector("dialog[open]")) return;
		e.preventDefault(); startAdding();
	});
	function startAdding() { if (small.matches && page !== "chats") go("chats"); addInput.focus(); }
	$("start-add").addEventListener("click", startAdding);

	// ---- YouTube channels: which of their streams to read ----
	var MAX_STREAMS = 8; // as in lib.rs
	// A list of a channel's streams to tick. Returns which ones aren't ticked.
	function streamPicker(box, channel, skip, changed) {
		var streams = channel.streams || [], many = streams.length > MAX_STREAMS;
		var most = Math.min(streams.length, MAX_STREAMS);
		var bar = document.createElement("div"), all = document.createElement("button");
		var ul = document.createElement("ul"), foot = document.createElement("p"), boxes = [];
		bar.className = "bar";
		bar.innerHTML = "<span>" + (many ? "Tick every stream you want, up to " + MAX_STREAMS : "Tick every stream you want") + "</span>";
		all.type = "button"; all.className = "link"; bar.appendChild(all);
		all.addEventListener("click", function () {
			var clear = on() >= most, room = most - on();
			boxes.forEach(function (c) { if (clear) c.checked = false; else if (!c.checked && room > 0) { c.checked = true; room--; } });
			update();
		});
		ul.setAttribute("role", "group"); ul.setAttribute("aria-label", "Streams to read");
		foot.className = "note";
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
		box.appendChild(bar); box.appendChild(ul); box.appendChild(foot);
		function on() { return boxes.filter(function (c) { return c.checked; }).length; }
		function update() {
			var full = on() >= MAX_STREAMS;
			all.textContent = on() >= most ? "Clear all" : many ? "Select " + most : "Select all";
			boxes.forEach(function (c) { c.disabled = full && !c.checked; });
			foot.textContent = !on() ? "Tick at least one stream." : full && streams.length > MAX_STREAMS ? "That's the most RealLine reads from one channel: " + MAX_STREAMS + " streams."
				: "Streams that start later on this channel join by themselves.";
			if (changed) changed(on());
		}
		update();
		return { skip: function () { return streams.filter(function (s, i) { return !boxes[i].checked; }).map(function (s) { return s.video; }); } };
	}
	function openStreams(id) {
		var s = sourceById(id); if (!s || !s.channel) return;
		var box = document.createElement("div"), n = s.channel.streams.length;
		box.className = "streams"; $("streams-box").innerHTML = ""; $("streams-box").appendChild(box);
		$("streams-h").textContent = s.label + ": choose streams";
		// Show what is being read now, also when that isn't everything because there are so many.
		var on = extrasOf(id).map(function (x) { return x.id.slice(id.length + 1); }).concat(s.channel.reading || []);
		var skip = on.length < n ? s.channel.streams.map(function (v) { return v.video; }).filter(function (v) { return on.indexOf(v) < 0; }) : s.skip;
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

	// ---------------- your chats ----------------
	var sources = [], items = {}, openChatId = null, loaded = false;
	function sourceById(id) { return sources.filter(function (x) { return x.id === id; })[0]; }
	// A YouTube channel's other streams have rows of their own, under the channel.
	function extrasOf(id) { return sources.filter(function (x) { return x.parent === id; }); }
	// When each chat started connecting, so one that never connects stops saying "Connecting…".
	var connectingSince = {};
	setInterval(function () { if (Object.keys(connectingSince).length) renderSources(sources); }, 5000);

	// How a chat is doing. tone: live, wait, warn, error or off. short: for its row, empty while all is
	// well. long: a full sentence. act: what helps: login, window, reload or remove.
	function chatState(s) {
		var st = s.status || {};
		var say = function (tone, short, long, act) { return { tone: tone, short: short, long: long, act: act }; };
		if (s.off) { delete connectingSince[s.id]; return say("off", "Off", "RealLine isn't reading this chat. Turn it on to start again."); }
		// A channel whose own page has no stream of its own right now, while its others go on.
		if (/^waiting for /.test(st.notice || "") && extrasOf(s.id).length) return say("live", "", "Reading the channel's other streams");
		if (st.lastError || st.notice || st.capturing != null || st.messages > 0) delete connectingSince[s.id];
		if (st.lastError) return say("error", "Couldn't read chat", "Couldn't read this chat. Reload it to try again.", "reload");
		if (st.notice) return noticeState(s, st.notice, say);
		if (st.capturing === false) return say("warn", "Can't see the chat", "Can't see the chat yet. Open the chat page to check it.", "window");
		if (st.messages > 0 || st.capturing) return say("live", "", "Reading chat");
		var since = connectingSince[s.id] || (connectingSince[s.id] = Date.now());
		if (Date.now() - since > 20000) return say("warn", "Still connecting", "Still connecting. The stream may not be live yet, or the site wants something. Open the chat page to check.", "window");
		return say("wait", "Connecting…", "Connecting to chat…");
	}
	// What the chat site shows instead of chat, as its capture script reports it, in plain words.
	function noticeState(s, notice, say) {
		var site = platformById(s.platform) ? platformName(s.platform) : "The site";
		if (/^waiting for /.test(notice)) return say("wait", "Not live", "Not live right now. RealLine connects by itself when the stream starts.");
		if (/^no channel called /.test(notice)) return say("warn", "No such channel", "YouTube has " + notice + ". Remove this chat and add it again with the channel's @handle.", "remove");
		if (/^can't reach /.test(notice)) return say("warn", "Can't reach YouTube", "Can't reach YouTube. Check your internet connection; RealLine keeps trying.");
		if (/has ended|not live/i.test(notice)) return say("wait", "Not live", "Not live right now. Reload this chat once the stream starts.", "reload");
		// Logged out, a TikTok log-in prompt that stops chat is TikTok's daily limit for viewers
		// without an account (about 15 minutes of LIVE a day).
		if (/sign in|log in|login/i.test(notice) && s.platform === "tiktok") return say("warn", "Log in to keep chat",
			tiktokIn ? "TikTok logged you out. Log in again to keep reading chat." : "TikTok stopped sending chat: without an account it allows about 15 minutes of LIVE a day. Log in to keep reading.", "login");
		if (/sign in|log in|login/i.test(notice)) return say("warn", "Wants you to log in", site + " wants you to log in. Open the chat page, log in, then close it.", "window");
		if (/verif|captcha|security check/i.test(notice)) return say("warn", "Wants a check", site + " wants a security check. Open the chat page to finish it.", "window");
		if (/comments.*(turned )?off/i.test(notice)) return say("warn", "Comments are off", "Comments are turned off on this live.");
		return say("warn", notice, notice, "window");
	}
	function countText(n) { return n < 10000 ? n.toLocaleString("en-US") : (n / 1000).toFixed(n < 100000 ? 1 : 0) + "K"; }
	// A channel's rows carry the channel's name; what tells them apart is the stream's title.
	function chatNames(s) {
		var parent = s.parent && sourceById(s.parent), c = s.channel;
		if (parent) return { name: parent.label, more: s.label };
		var own = c && c.streams.length > 1 && c.streams.filter(function (v) { return v.video === c.reading; })[0];
		return { name: s.label, more: own && own.title || platformName(s.platform) };
	}

	function buildRow(id) {
		var li = document.createElement("li");
		li.innerHTML = '<button type="button" class="chat" aria-haspopup="menu" aria-expanded="false"><img alt=""><span class="two"><b></b><small></small></span><span class="count"><span class="dot"></span><span></span></span>' + icon("more", "more") + "</button>";
		var b = li.firstChild;
		b.addEventListener("click", function () { openChat(id, b); });
		return li;
	}
	function updateRow(li, s) {
		var b = li.firstChild, st = chatState(s), n = chatNames(s), src = platformIcon(s.platform), count = (s.status || {}).messages || 0;
		var img = b.querySelector("img"), text = function (sel, v) { var el = b.querySelector(sel); if (el.textContent !== v) el.textContent = v; };
		if (img.getAttribute("src") !== src) img.src = src;
		text("b", n.name); text("small", st.short || n.more);
		b.querySelector("small").title = st.short ? st.long : n.more;
		b.querySelector(".dot").classList.toggle("live", st.tone === "live");
		var shown = st.tone === "live" || (count && st.tone !== "off");
		text(".count > span:last-child", shown ? countText(count) : "");
		b.className = "chat " + st.tone;
		b.setAttribute("aria-label", n.name + ", " + n.more + ". " + (st.tone === "live" ? "Reading chat, " + countText(count) + (count === 1 ? " message" : " messages") : st.long));
	}
	function chatHead(s) {
		var st = chatState(s), n = chatNames(s), count = (s.status || {}).messages || 0;
		var parent = s.parent && sourceById(s.parent), where = platformName(s.platform) + (n.more !== platformName(s.platform) ? ", " + n.more : "");
		var c = s.channel; if (!parent && c && c.name && c.name !== s.label) where += ", " + c.name;
		return '<img alt="" src="' + platformIcon(s.platform) + '"><div><b>' + esc(n.name) + "</b><p>" + esc(where) + '</p><p class="' + st.tone + '">' +
			esc(st.tone === "live" ? (st.long === "Reading chat" ? "Reading chat, " + countText(count) + (count === 1 ? " message" : " messages") : st.long) : st.long) + "</p></div>";
	}
	function openChat(id, row) {
		var s = sourceById(id); if (!s) return;
		if (menuAnchor === row) { closeMenu(); return; }
		var st = chatState(s), channel = s.parent ? sourceById(s.parent) : s, list = [];
		if (st.act && !s.visible && st.act !== "remove") list.push({ main: ACT[st.act], run: function () { act(st.act, s.id); } });
		if (s.parent) list.push({ label: "Stop reading this stream", icon: "x", run: function () { stopStream(s); } });
		else list.push({ label: "Read this chat", on: !s.off, run: function () { turn(s, !!s.off); } });
		var streams = channel && channel.channel ? channel.channel.streams.length : 0;
		if (streams > 1) list.push({ label: "Choose streams…", icon: "streams", hint: (extrasOf(channel.id).length + (channel.channel.reading ? 1 : 0)) + " of " + streams, run: function () { openStreams(channel.id); } });
		if (s.platform === "tiktok" && tiktokIn !== null && st.act !== "login") list.push({ label: tiktokIn ? "Log out of TikTok" : "Log in to TikTok", icon: "person", run: tiktokIn ? tiktokLogout : tiktokLogin });
		list.push("-");
		// (What helps right now is already on top.)
		if (!s.off && (s.visible || st.act !== "window")) list.push({ label: s.visible ? "Close chat page" : "Open chat page", icon: s.visible ? "eye-off" : "eye", run: function () { invoke("set_source_visible", { id: id, visible: !s.visible }).catch(toastErr); } });
		if (!s.off && (s.visible || st.act !== "reload")) list.push({ label: "Reload", icon: "refresh", run: function () { act("reload", id); } });
		if (!s.parent) list.push({ label: "Rename…", icon: "edit", run: function () { rename(s); } });
		list.push({ label: "Copy chat page link", icon: "copy", run: function () { copyText(s.url, "Chat page link copied"); } });
		if (!s.parent) list.push("-", { label: "Remove", icon: "trash", danger: true, run: function () { act("remove", id); } });
		openMenu(row, list, { side: true, label: chatNames(s).name, head: '<div class="head" id="chat-head">' + chatHead(s) + "</div>" });
		openChatId = id;
	}
	var ACT = { login: "Log in to TikTok", window: "Open chat page", reload: "Reload", remove: "Remove" };
	function act(what, id) {
		var s = sourceById(id);
		if (what === "login") tiktokLogin();
		else if (!s) return;
		else if (what === "window") invoke("set_source_visible", { id: id, visible: true }).catch(toastErr);
		else if (what === "reload") { delete connectingSince[id]; invoke("reload_source", { id: id }).then(function () { toast("Reloading " + chatNames(s).name + "…"); }, toastErr); }
		else if (what === "remove") askConfirm("Remove " + s.label + "?", "RealLine stops reading this chat and forgets it. You can add it again any time.", "Remove", function () {
			invoke("remove_source", { id: id }).then(function () { toast(s.label + " removed"); }, toastErr);
		});
	}
	function turn(s, on) {
		invoke("set_source_on", { id: s.id, on: on }).then(function () {
			toast(s.label + (on ? " is on" : " is off"), on ? null : { label: "Turn on again", run: function () { turn(s, true); } });
		}, toastErr);
	}
	function rename(s) {
		textDialog({ title: "Rename this chat", input: true, value: s.label, ok: "Rename" }, function (name) {
			name = name.trim();
			if (!name) return "Type a name.";
			invoke("rename_source", { id: s.id, label: name }).catch(toastErr);
		});
	}

	function renderSources(list) {
		var had = sources.length;
		sources = list || [];
		var box = $("chat-list"), seen = {};
		sources.forEach(function (s, i) {
			seen[s.id] = true;
			var li = items[s.id] || (items[s.id] = buildRow(s.id));
			updateRow(li, s);
			if (box.children[i] !== li) box.insertBefore(li, box.children[i] || null);
		});
		Object.keys(items).forEach(function (id) { if (!seen[id]) { items[id].remove(); delete items[id]; } });
		if (openChatId) { var open = sourceById(openChatId); if (open) $("chat-head").innerHTML = chatHead(open); else closeMenu(); }
		$("no-chats").hidden = sources.length > 0;
		$("chats-col").hidden = !sources.length;
		showAttention();
		if (loaded && !had !== !sources.length) { lookLine(); showStage(); }
	}
	function refreshSources() { return invoke("list_sources").then(renderSources, toastErr); }
	listen("sources", function (e) { renderSources(e.payload || []); });

	// ---------------- notices on the Chats page ----------------
	var attentionHtml = "";
	function showAttention() {
		var list = [], login = false;
		sources.forEach(function (s) {
			var st = chatState(s);
			if (!st.act || s.visible || (st.tone !== "warn" && st.tone !== "error") || (st.act === "login" && login)) return;
			login = login || st.act === "login";
			list.push({ id: s.id, act: st.act, html: "<strong>" + esc(chatNames(s).name) + ":</strong> " + esc(st.long) });
		});
		var tiktok = sources.some(function (s) { return s.platform === "tiktok" && !s.off; });
		if (tiktok && tiktokIn === false && !login && !store("tiktokNote")) list.push({ id: "", act: "login", later: true, html: "TikTok stops chat after 15 minutes a day unless you log in." });
		var html = list.map(function (n) {
			return (n.later ? '<li class="later">' : "<li>") + icon("warn") + '<span class="grow">' + n.html + '</span><button type="button" class="btn" data-act="' + n.act + '" data-id="' + esc(n.id) + '">' + (n.act === "login" ? "Log in" : ACT[n.act]) + "</button>" +
				(n.later ? '<button type="button" class="icon-btn" data-act="later" aria-label="Hide this" title="Not now">' + icon("x") + "</button>" : "") + "</li>";
		}).join("");
		// Only when something changed, so a button isn't replaced while someone is on it.
		if (html !== attentionHtml) { attentionHtml = html; $("attention").innerHTML = html; }
		$("attention").hidden = !html;
		showNotices();
	}
	$("attention").addEventListener("click", function (e) {
		var b = e.target.closest("[data-act]"); if (!b) return;
		if (b.dataset.act === "later") { store("tiktokNote", "1"); showAttention(); } else act(b.dataset.act, b.dataset.id);
	});
	function showNotices() {
		$("start-note").hidden = !loaded || sources.length > 0;
		$("obs-note").hidden = !loaded || !sources.length || obsClients > 0 || !!store("obsSeen");
		$("notices").classList.toggle("any", Array.prototype.some.call($("notices").children, function (n) { return !n.hidden; }));
		$("notices").hidden = !$("notices").classList.contains("any");
	}
	// Android limits apps in the background to save battery; this offers to lift that.
	// (iPhones can't be asked: RealLine reads chat there while it is open, as #ios-note says.)
	function checkBackground() {
		invoke("background_status").then(function (r) { $("background-note").hidden = !!(r && r.allowed); showNotices(); }, function () {});
	}
	$("allow-background").addEventListener("click", function () { invoke("allow_background").catch(toastErr); });

	// ---------------- TikTok account ----------------
	// Logging in happens on TikTok's own page in its own window; the app only learns whether
	// there is a login.
	var tiktokIn = null; // null until known
	function tiktokLogin() {
		invoke("tiktok_login").then(function () { toast("Log in on TikTok's page. It closes by itself when you're done."); }, toastErr);
	}
	function tiktokLogout() {
		askConfirm("Log out of TikTok?", "RealLine forgets your TikTok login on this device. Without it, TikTok allows about 15 minutes of LIVE a day.", "Log out", function () {
			invoke("tiktok_logout").catch(toastErr);
		});
	}
	function setTikTok(r) { tiktokIn = !!(r && r.loggedIn); renderSources(sources); }
	listen("tiktok", function (e) {
		setTikTok(e.payload);
		toast(tiktokIn ? "Logged in to TikTok" : "Logged out of TikTok");
	});

	// ---------------- live chat ----------------
	// In a template, so that pictures in it aren't loaded.
	function textOf(html) { var t = document.createElement("template"); t.innerHTML = html || ""; return t.content.textContent || ""; }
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
	// The color of a name: the one the chatter picked, made light enough to read, or one from their name.
	function nameColor(d) {
		var c = String(d.nameColor || "").trim(), m, rgb;
		if ((m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c))) { m = m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1]; rgb = [0, 2, 4].map(function (i) { return parseInt(m.substr(i, 2), 16); }); }
		else if ((m = /^rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)/i.exec(c))) rgb = [+m[1], +m[2], +m[3]];
		if (!rgb) {
			var h = 0, n = String(d.chatname || "");
			for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
			return "hsl(" + (h % 360) + ",85%,72%)";
		}
		var light = function (v) { return rgb.map(function (x) { x /= 255; return x <= .04 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4); }).reduce(function (a, x, i) { return a + x * [.2126, .7152, .0722][i]; }, 0); };
		for (var t = 0; t < 12 && light() < .2; t++) rgb = rgb.map(function (x) { return Math.round(x + (255 - x) * .15); });
		return "rgb(" + rgb.join(",") + ")";
	}
	function msgItem(d) {
		var li = document.createElement("li"), plat = d.type || "unknown", event = d.event ? String(d.event).replace(/_/g, " ") : "";
		li.dataset.who = String(d.chatname || "").toLowerCase();
		li.dataset.platform = plat;
		li.title = new Date(d._at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
		li.innerHTML = '<img class="from" alt="' + esc(platformName(plat)) + '" src="' + iconUrl(plat) + '"><span class="who"></span><span class="text"></span>';
		var who = li.querySelector(".who"), text = li.querySelector(".text");
		who.textContent = d.chatname || "Someone"; who.style.color = nameColor(d);
		if (d.textonly) text.textContent = d.chatmessage || "";
		else if (d.chatmessage) text.appendChild(cleanHtml(d.chatmessage));
		var empty = !text.textContent.trim() && !text.querySelector("img, svg");
		if (empty) text.textContent = event;
		if (d.event) li.className = "event";
		// "Nova subscribed for 3 months" already says who.
		if (d.event && !empty && text.textContent.trim().toLowerCase().indexOf(li.dataset.who) === 0) who.remove();
		else if (text.textContent.trim() || !empty) who.insertAdjacentText("afterend", empty ? " " : ": ");
		if (d.hasDonation) { var g = document.createElement("span"); g.className = "gift"; g.textContent = textOf(d.hasDonation); li.appendChild(g); }
		if (d.contentimg && /^https?:/.test(d.contentimg)) { var ci = document.createElement("img"); ci.className = "content"; ci.src = d.contentimg; ci.alt = ""; li.appendChild(ci); }
		each(li.querySelectorAll("img"), function (im) { im.addEventListener("error", function () { im.style.visibility = "hidden"; }); });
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
	var recent = []; // the last messages as they came, for the picture of the stream
	var later = []; // what came in while RealLine was out of sight; no use drawing it until it's back
	function addFeed(d) {
		if (!d) return;
		// A moderator removed someone's messages: remove them here too, like the chat page does.
		if (d.event === "delete") {
			var m = d.meta || {};
			if (!m.chatname) return;
			var who = String(m.chatname).toLowerCase();
			each(Array.prototype.slice.call($("feed").children), function (li) {
				if (li.dataset.who === who && (!m.type || li.dataset.platform === m.type)) li.remove();
			});
			var stays = function (r) { return String(r.chatname || "").toLowerCase() !== who || (m.type && r.type !== m.type); };
			recent = recent.filter(stays); later = later.filter(stays);
			if (!$("feed").children.length) $("feed-empty").hidden = false;
			return;
		}
		// Notices with no one behind them (pinned messages, highlights) aren't chat lines.
		if (d.event && !d.chatname && !d.hasDonation) return;
		// Show everything else the chat page sent: text, emote-only messages, donations and events.
		if (!textOf(d.chatmessage).trim() && !hasPictures(d.chatmessage) && !d.hasDonation && !d.contentimg && !d.event) return;
		d._at = Date.now();
		recent.push(d);
		if (recent.length > 40) recent.shift();
		if (document.hidden) { later.push(d); if (later.length > 150) later.shift(); }
		else pushTo($("feed"), $("feed-empty"), msgItem(d), 150);
	}
	document.addEventListener("visibilitychange", function () {
		if (document.hidden) { setTimeout(showStage, 3000); return; }
		later.splice(0).forEach(function (d) { pushTo($("feed"), $("feed-empty"), msgItem(d), 150); });
		renderSources(sources); showStage();
		if (info.platform === "android") checkBackground();
	});
	var countTimer = 0;
	listen("chat", function (e) {
		addFeed(e.payload);
		postPreview({ kind: "message", data: e.payload });
		// Keep the number of messages on the chat's row up to date, at most once a second.
		var s = sourceById((e.payload || {})._source);
		if (!s || !s.status) return;
		s.status.messages = (s.status.messages || 0) + 1;
		if (!countTimer) countTimer = setTimeout(function () { countTimer = 0; if (!document.hidden) renderSources(sources); }, 1000);
	});
	function sendTest(message) {
		return invoke("send_test_message", { payload: message || demoMessage() }).then(function () {
			toast(obsClients > 0 ? "Test message sent to OBS" : "Test message sent, but OBS isn't connected yet.");
		}, toastErr);
	}
	each("[data-test]", function (b) { b.addEventListener("click", function () { sendTest(); }); });
	$("test-form").addEventListener("submit", function (e) {
		e.preventDefault();
		var text = $("test-text").value.trim();
		$("test-text").value = "";
		sendTest(text && { chatname: "You", type: "realline", chatmessage: esc(text), chatimg: avatarFor("You", "#5b54f0"), nameColor: "#a5a1ff" });
	});
	$("feed-clear").addEventListener("click", function () { recent = []; postPreview({ kind: "clear" }); invoke("clear_overlay").then(function () { toast("Overlay cleared"); }, toastErr); });

	// ---------------- sample messages ----------------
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

	// ---------------- the overlay's settings ----------------
	var cfg = S.withDefaults({});
	var userPresets = {};
	var history_ = [], future = [];
	var saveTimer;
	var preview = $("preview"), previewState = ""; // "", "loading" or "ready"
	// Settings a look never changes: they are about your chat, not its style.
	var KEEP = ["customCss", "hideUsers", "keywords", "onlyPlatforms", "hideCommands", "showEvents", "maxLength"];
	// The basics, in this order.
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

	function postPreview(packet) { if (previewState === "ready") preview.contentWindow.postMessage({ realline: packet }, "*"); }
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
		history_.push(JSON.stringify(cfg));
		if (history_.length > 100) history_.shift();
		future = [];
		updateUndo();
	}
	function updateUndo() { $("undo").disabled = !history_.length; $("redo").disabled = !future.length; }
	function undo() { if (!history_.length) return; future.push(JSON.stringify(cfg)); cfg = S.withDefaults(JSON.parse(history_.pop())); changed(); updateUndo(); }
	function redo() { if (!future.length) return; history_.push(JSON.stringify(cfg)); cfg = S.withDefaults(JSON.parse(future.pop())); changed(); updateUndo(); }
	var UNDO = { label: "Undo", run: undo };
	$("undo").onclick = undo; $("redo").onclick = redo;
	$("undo").title = "Undo (" + MOD + "Z)";
	$("redo").title = "Redo (" + (IS_MAC ? "⇧⌘Z" : "Ctrl+Y") + ")";
	document.addEventListener("keydown", function (e) {
		if (page !== "overlay" || document.querySelector("dialog[open]")) return;
		if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== "range" && e.target.type !== "color") return;
		var k = e.key.toLowerCase();
		if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); }
		if ((e.ctrlKey || e.metaKey) && k === "y") { e.preventDefault(); redo(); }
	});

	// ---- one row per setting ----
	var fieldEls = {}, groupBoxes = {};
	function fmt(f, v) {
		if (f.zero && Number(v) === 0) return f.zero;
		return v + (f.unit ? (/^(px|ms|s)$/.test(f.unit) ? " " : "") + f.unit : "");
	}
	function setValue(key, v, commit) {
		if (commit) snapshot();
		cfg[key] = v;
		changed({ skipFields: true });
		syncField(key);
		syncVisibility();
	}
	function buildFields() {
		var open = {}; try { open = JSON.parse(store("groups")) || {}; } catch (e) {}
		if (!Object.keys(open).length) open = { box: true };
		S.SECTIONS.forEach(function (sec) {
			var det = document.createElement("details");
			det.className = "group"; det.open = !!open[sec.id]; det.dataset.id = sec.id; det.dataset.search = sec.title.toLowerCase();
			det.innerHTML = "<summary>" + esc(sec.title) + icon("down") + "</summary>" + (INTROS[sec.id] ? '<p class="note">' + esc(INTROS[sec.id]) + "</p>" : "");
			var box = document.createElement("div"); box.className = "fields";
			sec.fields.forEach(function (f) { box.appendChild(buildField(f)); });
			det.appendChild(box);
			// Groups stay the way they were left (searching opens them only for a moment).
			det.querySelector("summary").addEventListener("click", function () { setTimeout(function () {
				if ($("find").value.trim()) return;
				var now = {}; each(".group", function (d) { if (d.open) now[d.dataset.id] = true; }); now._ = true;
				store("groups", JSON.stringify(now));
			}); });
			groupBoxes[sec.id] = box;
			$("groups").appendChild(det);
		});
	}
	// A value you can read, and type into.
	function typedInput(label) {
		var t = document.createElement("input"); t.type = "text"; t.className = "typed"; t.spellcheck = false; t.autocomplete = "off"; t.setAttribute("aria-label", label);
		t.addEventListener("focus", function () { setTimeout(function () { t.select(); }); });
		t.addEventListener("keydown", function (e) { if (e.key === "Enter") t.blur(); });
		return t;
	}
	function buildField(f) {
		var id = "f-" + f.key, wrap = document.createElement("div"), top = document.createElement("div"), ctl = document.createElement("div"), main, typed;
		var grouped = f.type === "segmented" || f.type === "toggle";
		wrap.className = "field " + f.type; wrap.dataset.key = f.key; wrap.dataset.search = (f.label + " " + f.key).toLowerCase();
		top.className = "lab"; ctl.className = "ctl";
		top.innerHTML = (grouped ? '<span id="' + id + '-l">' : '<label for="' + id + '">') + esc(f.label) + (grouped ? "</span>" : "</label>") +
			'<button type="button" class="reset icon-btn" title="Back to ' + esc(plain(f)) + '" aria-label="Reset ' + esc(f.label) + ' to its default">' + icon("reset") + "</button>";
		top.querySelector(".reset").onclick = function (e) { e.stopPropagation(); setValue(f.key, f.def, true); };
		if (f.type === "range") {
			main = document.createElement("input"); main.type = "range"; main.id = id; main.min = f.min; main.max = f.max; main.step = f.step;
			main.addEventListener("pointerdown", snapshot);
			main.addEventListener("keydown", function (e) { if (/Arrow|Page|Home|End/.test(e.key)) snapshot(); });
			main.addEventListener("input", function () { setValue(f.key, Number(main.value)); });
			main.addEventListener("dblclick", function () { setValue(f.key, f.def, true); });
			typed = typedInput(f.label + ", value"); typed.inputMode = "decimal";
			typed.addEventListener("change", function () {
				var n = parseFloat(typed.value.replace(",", "."));
				if (f.zero && typed.value.trim().toLowerCase() === f.zero.toLowerCase()) n = 0;
				if (!isNaN(n)) { n = Math.min(f.max, Math.max(f.min, Math.round(n / f.step) * f.step)); setValue(f.key, +n.toFixed(2), true); }
			});
			typed.addEventListener("focus", function () { typed.value = cfg[f.key]; });
			typed.addEventListener("blur", function () { typed.value = fmt(f, cfg[f.key]); });
			ctl.appendChild(main); ctl.appendChild(typed);
		} else if (f.type === "color") {
			main = document.createElement("input"); main.type = "color"; main.id = id;
			main.addEventListener("click", snapshot);
			main.addEventListener("input", function () { setValue(f.key, main.value); });
			typed = typedInput(f.label + ", color code"); typed.maxLength = 7;
			typed.addEventListener("change", function () {
				var v = typed.value.trim(); if (v.charAt(0) !== "#") v = "#" + v;
				if (/^#[0-9a-f]{3}$/i.test(v)) v = "#" + v.slice(1).split("").map(function (x) { return x + x; }).join("");
				if (/^#[0-9a-f]{6}$/i.test(v)) setValue(f.key, v.toLowerCase(), true);
			});
			typed.addEventListener("blur", function () { typed.value = cfg[f.key]; });
			ctl.appendChild(main); ctl.appendChild(typed);
		} else if (f.type === "toggle") {
			main = document.createElement("button"); main.type = "button"; main.className = "switch"; main.id = id;
			main.setAttribute("role", "switch"); main.setAttribute("aria-labelledby", id + "-l");
			main.innerHTML = "<span></span>";
			// The whole row turns it on and off.
			wrap.addEventListener("click", function () { setValue(f.key, !cfg[f.key], true); });
			ctl.appendChild(main);
		} else if (f.type === "segmented") {
			main = document.createElement("div"); main.className = "seg";
			main.setAttribute("role", "radiogroup"); main.setAttribute("aria-labelledby", id + "-l");
			f.options.forEach(function (o) {
				var b = document.createElement("button"); b.type = "button"; b.textContent = o[1]; b.dataset.v = o[0];
				b.setAttribute("role", "radio");
				b.onclick = function () { setValue(f.key, o[0], true); };
				main.appendChild(b);
			});
			radioKeys(main);
			ctl.appendChild(main);
		} else if (f.type === "select") {
			main = document.createElement("select"); main.id = id;
			f.options.forEach(function (o) { var op = document.createElement("option"); op.value = o[0]; op.textContent = o[1]; main.appendChild(op); });
			main.addEventListener("change", function () { setValue(f.key, main.value, true); });
			ctl.appendChild(main);
		} else {
			main = document.createElement(f.type === "textarea" ? "textarea" : "input"); main.id = id; main.placeholder = f.placeholder || ""; main.spellcheck = false;
			if (f.type === "textarea") main.rows = 6; else { main.type = "text"; main.autocomplete = "off"; }
			main.addEventListener("focus", snapshotOnce);
			main.addEventListener("input", function () { if (main._fresh) { main._fresh = false; snapshot(); } setValue(f.key, main.value); });
			ctl.appendChild(main);
		}
		wrap.appendChild(top); wrap.appendChild(ctl);
		fieldEls[f.key] = { f: f, wrap: wrap, main: main, typed: typed };
		return wrap;
	}
	// Typing in a text box counts as one step to undo, and only if something was typed.
	function snapshotOnce(e) { e.target._fresh = true; }
	function plain(f) {
		if (f.type === "toggle") return f.def ? "on" : "off";
		if (f.options) return f.options.filter(function (o) { return o[0] === f.def; })[0][1];
		return f.type === "range" ? fmt(f, f.def) : f.def ? "the default" : "empty";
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
	function setRadio(group, value) {
		each(group.querySelectorAll('[role="radio"]'), function (b) {
			var on = b.dataset.v === value;
			b.setAttribute("aria-checked", on ? "true" : "false");
			b.tabIndex = on ? 0 : -1;
		});
	}
	function syncField(key) {
		var fe = fieldEls[key]; if (!fe) return;
		var f = fe.f, v = cfg[key], c = fe.main, t = fe.typed, busy = document.activeElement;
		fe.wrap.classList.toggle("changed", JSON.stringify(v) !== JSON.stringify(f.def));
		if (t && busy !== t) t.value = f.type === "range" ? fmt(f, v) : v;
		if (f.type === "range") {
			if (Number(c.value) !== v) c.value = v;
			c.style.setProperty("--at", (v - f.min) / (f.max - f.min) * 100 + "%");
			c.setAttribute("aria-valuetext", fmt(f, v));
		}
		else if (f.type === "toggle") c.setAttribute("aria-checked", v ? "true" : "false");
		else if (f.type === "segmented") setRadio(c, v);
		else if (c.value !== v && (busy !== c || f.type === "color" || f.type === "select")) c.value = v;
		if (key === "fontFamily") c.style.fontFamily = '"' + v + '", Inter, sans-serif';
	}
	function syncVisibility() {
		Object.keys(fieldEls).forEach(function (k) {
			var fe = fieldEls[k], cond = fe.f.showIf, ok = true;
			if (cond) for (var ck in cond) if (cfg[ck] !== cond[ck]) ok = false;
			fe.wrap.classList.toggle("off", !ok);
		});
	}
	function syncFields() { Object.keys(fieldEls).forEach(syncField); syncVisibility(); }

	// ---- all settings, or the basics ----
	// Computers open with all of them, and keep what was chosen. On phones "All settings" is a page
	// of its own, on top of Overlay.
	var shown = store("settingsShown") === "simple" ? "simple" : "all", allOpen = false;
	function applyMode() {
		var simple = small.matches ? !allOpen : shown === "simple", box = $("basics").querySelector(".fields");
		document.body.classList.toggle("simple", simple);
		setRadio($("mode-seg"), shown);
		if (simple) SIMPLE.forEach(function (k) { box.appendChild(fieldEls[k].wrap); });
		else S.SECTIONS.forEach(function (sec) { sec.fields.forEach(function (f) { groupBoxes[sec.id].appendChild(fieldEls[f.key].wrap); }); });
		$("find").value = ""; find("");
	}
	each($("mode-seg").children, function (b) {
		b.addEventListener("click", function () { shown = b.dataset.v; store("settingsShown", shown); applyMode(); $("fields").scrollTop = 0; });
	});
	radioKeys($("mode-seg"));
	$("all-open").addEventListener("click", function () {
		allOpen = true; applyMode(); $("shell").scrollTop = 0; fitStage();
		history.pushState({ all: true }, ""); // so the phone's back button comes back here
		$("settings-h").tabIndex = -1; $("settings-h").focus({ preventScroll: true });
	});
	function closeAll() { if (!allOpen) return; allOpen = false; applyMode(); $("shell").scrollTop = 0; fitStage(); if (history.state && history.state.all) history.back(); }
	$("all-back").addEventListener("click", closeAll);
	window.addEventListener("popstate", closeAll);

	var openBefore = null;
	function find(q) {
		q = q.trim().toLowerCase();
		var any = false;
		if (q && !openBefore) { openBefore = {}; each(".group", function (d) { openBefore[d.dataset.id] = d.open; }); }
		each(".group", function (d) {
			var whole = q && d.dataset.search.indexOf(q) !== -1, hits = 0;
			each(d.querySelectorAll(".field"), function (w) {
				var hit = !q || whole || w.dataset.search.indexOf(q) !== -1;
				w.style.display = hit ? "" : "none";
				if (hit && !w.classList.contains("off")) hits++;
			});
			d.hidden = !hits;
			if (q) d.open = hits > 0; else if (openBefore) d.open = openBefore[d.dataset.id];
			any = any || hits > 0;
		});
		if (!q) openBefore = null;
		$("find-none").hidden = any || document.body.classList.contains("simple");
	}
	$("find").addEventListener("input", function (e) { find(e.target.value); });

	// ---- looks ----
	function rgba(hex, pct) {
		var n = parseInt(String(hex || "#000000").slice(1), 16) || 0;
		return "rgba(" + (n >> 16 & 255) + "," + (n >> 8 & 255) + "," + (n & 255) + "," + (pct / 100) + ")";
	}
	// A small message in a look, by the same rules as overlay.html.
	function chipStyle(values) {
		var c = S.withDefaults(values), b = Math.min(c.borderWidth, 3), tint = "#9146ff", o = c.textOutline, k = c.outlineColor;
		var edge = c.theme === "stripe" || c.usePlatformAccent ? tint : c.theme === "glass" ? "rgba(255,255,255,.28)" : b ? c.borderColor : "transparent";
		var size = { "Press Start 2P": 9, "Bebas Neue": 17, VT323: 17 }[c.fontFamily] || 13;
		return "background:" + rgba(c.bgColor, c.bgOpacity) + ";color:" + c.textColor + ";font:" + c.fontWeight + " " + size + "px/1.25 '" + c.fontFamily + "',sans-serif;border-radius:" + Math.min(c.radius, 14) + "px;border-color:" + edge +
			";border-width:" + (c.theme === "stripe" ? "0 0 0 4px" : c.theme === "card" ? b + "px " + b + "px " + (b + 3) + "px" : b + "px") +
			";box-shadow:" + (c.theme === "outline" ? "3px 3px 0 " + edge : c.theme === "neon" ? "0 0 8px " + edge : "none") +
			";text-shadow:" + (o ? "-1px -1px 0 " + k + ",1px -1px 0 " + k + ",-1px 1px 0 " + k + ",1px 1px 0 " + k : "none");
	}
	function lookMatches(values) {
		var target = S.withDefaults(values);
		for (var k in S.DEFAULTS) {
			if (KEEP.indexOf(k) !== -1) continue;
			if (JSON.stringify(target[k]) !== JSON.stringify(cfg[k])) return false;
		}
		return true;
	}
	var lookEls = [], lookName = "", lookOn = -1;
	function renderLooks() {
		var box = $("look-grid"); box.innerHTML = ""; lookEls = [];
		Object.keys(S.PRESETS).forEach(function (name) { box.appendChild(lookCard(name, S.PRESETS[name], false)); });
		Object.keys(userPresets).forEach(function (name) { box.appendChild(lookCard(name, userPresets[name], true)); });
		var save = document.createElement("div"); save.className = "look save";
		save.innerHTML = '<button type="button"><span class="thumb">' + icon("plus") + '</span><span class="name">Save as a look</span></button>';
		save.firstChild.onclick = saveLook;
		box.appendChild(save);
		markLooks();
	}
	function markLooks() {
		var on = -1;
		lookEls.forEach(function (l, i) {
			var is = lookMatches(l.values);
			if (is && on < 0) on = i;
			l.button.setAttribute("aria-pressed", is ? "true" : "false");
		});
		lookOn = on;
		lookName = on < 0 ? "Your own style" : lookEls[on].name;
		lookLine(); fitLooks();
	}
	// The Chats page shows as many looks as fit in one row, one of them the look in use.
	function fitLooks() {
		var w = $("look-grid").clientWidth, n = Math.max(2, Math.floor((w + 12) / 150)); if (!w) return;
		$("look-grid").style.setProperty("--fit", n);
		lookEls.forEach(function (l, i) { l.el.classList.toggle("first", lookOn >= n ? i < n - 1 || i === lookOn : i < n); });
	}
	if (window.ResizeObserver) new ResizeObserver(fitLooks).observe($("look-grid"));
	function lookLine() {
		$("look-line").textContent = lookName + (!sources.length ? ", with sample messages" : obsClients ? ", showing in OBS now" : ", not showing in OBS");
	}
	function lookCard(name, values, own) {
		var el = document.createElement("div"); el.className = "look";
		el.innerHTML = '<button type="button"><span class="thumb"><span class="chip" aria-hidden="true">gg wp</span><span class="tick">' + icon("check") + '</span></span><span class="name">' + esc(name) + "</span></button>";
		el.querySelector(".chip").style.cssText = chipStyle(values);
		var b = el.firstChild; b.title = name;
		b.onclick = function () {
			if (lookMatches(values)) return;
			snapshot();
			var keep = {}; KEEP.forEach(function (k) { keep[k] = cfg[k]; });
			cfg = S.withDefaults(JSON.parse(JSON.stringify(values)));
			Object.assign(cfg, keep);
			changed();
			toast(name + " is on", UNDO);
		};
		if (own) {
			var del = document.createElement("button"); del.type = "button"; del.className = "del icon-btn";
			del.setAttribute("aria-label", "Delete the look " + name); del.title = "Delete this look";
			del.innerHTML = icon("trash");
			del.onclick = function () {
				askConfirm("Delete the look \u201c" + name + "\u201d?", "Your overlay won't change. This can't be undone.", "Delete look", function () {
					delete userPresets[name]; renderLooks(); saveConfig(); toast("Look deleted");
				});
			};
			el.appendChild(del);
		}
		lookEls.push({ name: name, values: values, el: el, button: b });
		return el;
	}
	function saveLook() {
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
	}

	// ---- copying, pasting and resetting ----
	function styleItems() {
		return [
			{ label: "Copy settings", icon: "copy", run: function () {
				textDialog({ title: "Copy your settings", area: true, value: JSON.stringify(cfg, null, 2), ok: "Copy" }, function (v) { copyText(v, "Settings copied"); });
			} },
			{ label: "Paste settings", icon: "paste", run: function () {
				textDialog({ title: "Paste settings", area: true, value: "", ok: "Use these settings" }, function (v) {
					var data; try { data = JSON.parse(v); } catch (e) {}
					if (!data || typeof data !== "object" || Array.isArray(data)) return "That isn't valid settings text. Copy it again with Copy settings.";
					snapshot(); cfg = S.withDefaults(data); changed(); toast("Settings pasted", UNDO);
				});
			} },
			"-",
			{ label: "Reset all settings", icon: "reset", danger: true, run: function () {
				askConfirm("Reset all overlay settings?", "Every setting goes back to its default. Your saved looks are kept, and you can undo this.", "Reset settings", function () {
					snapshot(); cfg = S.withDefaults({}); changed(); toast("Settings reset", UNDO);
				});
			} }
		];
	}
	$("overlay-more").addEventListener("click", function () { openMenu($("overlay-more"), styleItems()); });

	// ---------------- the picture of the stream ----------------
	// It shows the overlay page itself, with the real chat. On Overlay, sample messages join in; on
	// Chats only while there are no chats yet. The page is part of this one (srcdoc) instead of
	// coming from the overlay server: as a page of its own it takes about 40 MB more.
	var stage = $("stage"), frame = $("frame"), demoTimer, demoOn = true, ready = false;
	function fitStage() {
		var w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return;
		var wide = Number($("size-choice").value) || w, z = Math.min(1, w / wide);
		frame.style.width = wide + "px"; frame.style.height = h / z + "px"; frame.style.transform = z < 1 ? "scale(" + z + ")" : "";
		frame.classList.toggle("edge", wide * z < w - 2 && page === "overlay");
	}
	if (window.ResizeObserver) new ResizeObserver(fitStage).observe(stage);
	function samples() { return page === "overlay" ? demoOn : !sources.length; }
	function showStage() {
		clearTimeout(demoTimer);
		if (!ready) return;
		if (document.hidden || (small.matches && page !== "overlay")) {
			// Out of sight (minimized, or another page on a phone): give its memory back.
			if (previewState) { previewState = ""; preview.removeAttribute("srcdoc"); }
			return;
		}
		fitStage();
		if (previewState === "ready") fillStage();
		if (previewState) return;
		previewState = "loading";
		(mock ? fetch("http://127.0.0.1:8789/overlay").then(function (r) { return r.text(); }) : invoke("overlay_html")).then(function (html) {
			if (previewState === "loading") preview.srcdoc = html.replace("<head>", '<head><base href="http://127.0.0.1:' + info.port + '/">')
				.replace('<script src="schema.js"></script>', "<script>window.REALLINE = parent.REALLINE;</script>");
		}, toastErr);
	}
	function fillStage() {
		postPreview({ kind: "clear" });
		if (samples()) { for (var i = 0; i < 4; i++) postPreview({ kind: "message", data: demoMessage(i === 2 && page === "overlay") }); demoTick(); return; }
		var now = Date.now();
		recent.filter(function (d) { return !cfg.lifetime || now - d._at < cfg.lifetime * 1000; }).slice(-cfg.maxMessages - 5).forEach(function (d) { postPreview({ kind: "message", data: d }); });
	}
	function demoTick() {
		clearTimeout(demoTimer);
		demoTimer = setTimeout(function () {
			if (!samples() || previewState !== "ready") return;
			postPreview({ kind: "message", data: demoMessage(page === "overlay" && Math.random() < 0.12) });
			demoTick();
		}, 1400 + Math.random() * 1600);
	}
	function previewReady() {
		if (!preview.srcdoc || previewState !== "loading") return;
		previewState = "ready";
		postPreview({ kind: "config", data: cfg });
		fillStage();
	}
	// The overlay page says when it's ready. Its load event can come much later: it waits for the font.
	window.addEventListener("message", function (e) { if (e.source === preview.contentWindow && e.data && e.data.realline === "ready") previewReady(); });
	preview.addEventListener("load", previewReady);
	var BACKGROUNDS = $("bg-choice"), WIDTHS = $("size-choice");
	function setBackground(v) { BACKGROUNDS.value = v; stage.className = "stage bg-" + v; store("stageBg", v); }
	function setWidth(v) { WIDTHS.value = v; store("stageWidth", v); fitStage(); }
	BACKGROUNDS.addEventListener("change", function () { setBackground(BACKGROUNDS.value); });
	WIDTHS.addEventListener("change", function () { setWidth(WIDTHS.value); });
	if (store("stageBg")) setBackground(store("stageBg"));
	if (store("stageWidth")) setWidth(store("stageWidth"));
	function setDemo(on) {
		demoOn = on;
		$("demo-auto").setAttribute("aria-checked", on ? "true" : "false");
		if (on) demoTick(); else clearTimeout(demoTimer);
	}
	$("demo-auto").addEventListener("click", function () { setDemo(!demoOn); });
	function demoItems() {
		return [
			{ label: "Add a message", icon: "chat", run: function () { postPreview({ kind: "message", data: demoMessage() }); } },
			{ label: "Add a donation", icon: "gift", run: function () { postPreview({ kind: "message", data: demoMessage(true) }); } },
			{ label: "Clear the preview", icon: "x", run: function () { postPreview({ kind: "clear" }); } }
		];
	}
	$("demo-more").addEventListener("click", function () { openMenu($("demo-more"), demoItems()); });
	// Phones have no room for the row under the picture; its controls are in the menu at the top.
	function choices(select, set) {
		return Array.prototype.map.call(select.options, function (o) { return { label: o.textContent, picked: o.value === select.value, run: function () { set(o.value); } }; });
	}
	$("phone-more").addEventListener("click", function () {
		var b = $("phone-more");
		openMenu(b, [{ label: "Demo chat", on: demoOn, run: function () { setDemo(!demoOn); } }].concat(demoItems(), "-",
			{ label: "Background…", icon: "layers", run: function () { openMenu(b, choices(BACKGROUNDS, setBackground), { label: "Background" }); } },
			{ label: "Overlay width…", icon: "screen", run: function () { openMenu(b, choices(WIDTHS, setWidth), { label: "Overlay width" }); } },
			"-", styleItems()));
	});

	// ---------------- start ----------------
	buildFields();
	applyMode();
	updateUndo();
	showNotices();
	// Asks again for a few seconds if the app isn't ready yet, instead of leaving placeholders.
	function appInfo(tries) {
		return invoke("app_info").catch(function (err) {
			if (tries <= 0) throw err;
			return new Promise(function (r) { setTimeout(r, 500); }).then(function () { return appInfo(tries - 1); });
		});
	}
	appInfo(20).then(function (i) {
		info = i;
		$("ios-note").hidden = i.platform !== "ios";
		if (i.platform === "android") checkBackground();
		showLinks(i);
		checkUpdate();
		setObs(i.obsClients);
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
	}).catch(toastErr).then(refreshSources).then(function () {
		loaded = ready = true;
		showNotices(); lookLine(); showStage();
		// The fonts of the looks, for their small pictures.
		var fonts = document.createElement("link"); fonts.rel = "stylesheet";
		fonts.href = "https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Lexend:wght@600&family=Nunito:wght@700&family=Poppins:wght@500&family=Press+Start+2P&family=Rubik:wght@500&family=VT323&display=swap";
		document.head.appendChild(fonts);
		return invoke("tiktok_account");
	}).then(setTikTok, function () {});
})();
