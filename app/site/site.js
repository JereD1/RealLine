// The website's downloads: point every button straight at the file in the newest GitHub release.
// Until that answers (or if it can't), the buttons open the release page instead.
(function () {
	if (!document.documentElement.classList.contains("home")) return;
	var MATCH = {
		setup: /-setup-[\d.]+\.exe$/i,
		portable: /portable\.exe$/i,
		"mac-arm": /_mac_v[\d.]+_arm64\.dmg$/i,
		"mac-intel": /_mac_v[\d.]+_x64\.dmg$/i,
		android: /\.apk$/i,
		ios: /\.ipa$/i
	};
	// The first button per device. Without an asset it goes to that device's row: those need a
	// choice or an extra step first (which Mac chip, how to install on iPhone).
	var MINE = {
		windows: { asset: "setup", text: "Download for Windows", more: "Mac, Android and iPhone" },
		mac: { text: "Download for Mac", more: "Windows, Android and iPhone" },
		android: { asset: "android", text: "Download for Android", more: "Windows, Mac and iPhone" },
		ios: { text: "Get the iPhone app", more: "Windows, Mac and Android" }
	};
	var ua = navigator.userAgent, platform = navigator.userAgentData && navigator.userAgentData.platform || navigator.platform || "";
	var os = /Android/i.test(ua) ? "android"
		: /iPhone|iPad|iPod/i.test(ua) || (/Mac/i.test(platform) && navigator.maxTouchPoints > 1) ? "ios"
		: /Mac/i.test(platform) ? "mac"
		: /Win/i.test(platform) ? "windows" : null;
	var mine = MINE[os], main = document.getElementById("dl-main"), mainText = document.getElementById("dl-main-text"), more = document.getElementById("dl-more");
	if (mine) {
		mainText.textContent = mine.text;
		more.textContent = mine.more;
		more.hidden = false;
		// The visitor's own device comes first in the list.
		var row = document.querySelector('.os[data-os="' + os + '"]');
		row.parentNode.insertBefore(row, row.parentNode.firstChild);
		var tag = document.createElement("span");
		tag.className = "mine"; tag.textContent = "Your device";
		row.querySelector("h3").appendChild(tag);
	}

	fetch("https://api.github.com/repos/JereD1/RealLine/releases/latest", { headers: { Accept: "application/vnd.github+json" } })
		.then(function (r) { return r.ok ? r.json() : Promise.reject(r.status); })
		.then(function (rel) {
			var found = {};
			(rel.assets || []).forEach(function (a) {
				Object.keys(MATCH).forEach(function (k) { if (!found[k] && MATCH[k].test(a.name)) found[k] = a; });
			});
			document.querySelectorAll("a[data-asset]").forEach(function (a) {
				var file = found[a.dataset.asset];
				if (file) {
					a.href = file.browser_download_url;
					if (file.size) {
						var size = document.createElement("small");
						size.textContent = (file.size / 1048576).toFixed(1) + " MB";
						a.append(" ", size);
					}
				} else if (a.hasAttribute("data-soon")) {
					var soon = document.createElement("span");
					soon.className = "soon";
					soon.textContent = a.textContent.trim() + ": coming soon";
					a.closest(".os").querySelector(".note").hidden = true;
					a.replaceWith(soon);
				}
			});
			if (mine && mine.asset && found[mine.asset]) main.href = found[mine.asset].browser_download_url;
			var v = String(rel.tag_name || "").replace(/^v/i, "");
			if (v) document.getElementById("dl-version").textContent = "Version " + v;
		})
		.catch(function () {});
})();

// "Pick a look": the real overlay in a frame, sent the same settings and messages that the app's
// editor sends its preview. It only runs while it's on screen, and not while paused.
(function () {
	if (!document.documentElement.classList.contains("home")) return;
	var S = window.REALLINE, $ = function (id) { return document.getElementById(id); };
	var stage = $("stage"), frame = $("demo"), tabs = $("tabs"), pause = $("pause"), video = stage.querySelector("video");
	var names = Object.keys(S.PRESETS), look = names[0], ready = false, next = 0, beat = 0, seen = false;
	var paused = matchMedia("(prefers-reduced-motion: reduce)").matches;
	var CHAT = [
		["Jess", "twitch", "Looking good tonight! 🔥", "#ff7ab6"],
		["Marco_Plays", "youtube", "first time catching you live, hi from Lisbon", "#5ec8ff"],
		["Nova", "kick", "that clutch was insane gg", "#53fc18"],
		["Pixel Pete", "tiktok", "LOL the cat again 😂", "#ffb347"],
		["Aurora", "twitch", "Keep up the great streams!", "#b18cff", "$10.00"],
		["DJ Kale", "youtube", "hype hype hype 🎉", "#ff6961"],
		["sam", "discord", "brb grabbing snacks", "#8fa3ff"],
		["Lin Wei", "facebook", "Hello everyone 👋", "#77dd77"],
		["lily.rose", "tiktok", "sent Rose x5 🌹", "#ff8fb1", "5 coins"]
	];
	function send(packet) { frame.contentWindow.postMessage({ realline: packet }, "*"); }
	function avatar(name, color) {
		return "data:image/svg+xml;charset=utf-8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="' + color + '"/><text x="32" y="42" font-family="Segoe UI,Arial" font-size="28" font-weight="700" text-anchor="middle" fill="#17141f">' + name.charAt(0).toUpperCase() + "</text></svg>");
	}
	function say() {
		if (!ready) return;
		var m = CHAT[next++ % CHAT.length], msg = { chatname: m[0], type: m[1], chatmessage: m[2], textonly: true, chatimg: avatar(m[0], m[3]), nameColor: m[3] };
		if (m[4]) msg.hasDonation = m[4];
		send({ kind: "message", data: msg });
	}
	function style() {
		if (!ready) return;
		var cfg = S.withDefaults(S.PRESETS[look]);
		// Looks are made for a full-size stream; the picture here is smaller, most of all on phones.
		cfg.scale = Math.max(68, Math.min(100, Math.round(stage.clientWidth / 7.2)));
		cfg.maxMessages = stage.clientWidth < 560 ? 3 : 7;
		send({ kind: "config", data: cfg });
	}
	function start() {
		if (frame.getAttribute("src")) return;
		// The overlay page says when it's ready; its load event also waits for the look's font.
		window.addEventListener("message", function (e) {
			if (ready || e.source !== frame.contentWindow || !e.data || e.data.realline !== "ready") return;
			ready = true;
			style();
			for (var i = 0; i < 5; i++) say();
		});
		frame.src = "./?preview=1";
	}
	function run() {
		var on = seen && !paused && !document.hidden;
		clearInterval(beat);
		if (on) {
			beat = setInterval(say, 2300);
			if (!video.src) video.src = video.dataset.src;
			var p = video.play(); if (p) p.catch(function () {});
		} else if (video.src) video.pause();
		pause.textContent = paused ? "Play" : "Pause";
	}
	function choose(name, focus) {
		look = name;
		tabs.childNodes.forEach(function (b) {
			var on = b.textContent === name;
			b.setAttribute("aria-checked", on ? "true" : "false");
			b.tabIndex = on ? 0 : -1;
			if (on && focus) {
				b.focus({ preventScroll: true });
				tabs.scrollTo({ left: b.offsetLeft - (tabs.clientWidth - b.offsetWidth) / 2, behavior: "smooth" });
			}
		});
		style();
	}
	names.forEach(function (name) {
		var b = document.createElement("button");
		b.type = "button"; b.className = "look"; b.textContent = name;
		b.setAttribute("role", "radio");
		b.addEventListener("click", function () { choose(name, true); });
		tabs.appendChild(b);
	});
	tabs.addEventListener("keydown", function (e) {
		var step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
		if (!step) return;
		e.preventDefault();
		choose(names[(names.indexOf(look) + step + names.length) % names.length], true);
	});
	choose(look);
	pause.addEventListener("click", function () { paused = !paused; run(); });
	document.addEventListener("visibilitychange", run);
	new IntersectionObserver(function (list) { if (list[0].isIntersecting) start(); }, { rootMargin: "600px" }).observe(stage);
	new IntersectionObserver(function (list) { seen = list[list.length - 1].isIntersecting; run(); }).observe(stage);
	new ResizeObserver(style).observe(stage);
})();
