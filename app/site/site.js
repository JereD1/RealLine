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
	var MINE = {
		windows: { asset: "setup", text: "Download for Windows" },
		mac: { asset: "mac-arm", text: "Download for Mac" },
		android: { asset: "android", text: "Download for Android" },
		ios: { asset: "ios", text: "Get the iPhone app" }
	};
	var ua = navigator.userAgent, platform = navigator.userAgentData && navigator.userAgentData.platform || navigator.platform || "";
	var os = /Android/i.test(ua) ? "android"
		: /iPhone|iPad|iPod/i.test(ua) || (/Mac/i.test(platform) && navigator.maxTouchPoints > 1) ? "ios"
		: /Mac/i.test(platform) ? "mac"
		: /Win/i.test(platform) ? "windows" : null;
	var main = document.getElementById("dl-main"), mainText = document.getElementById("dl-main-text");
	if (os) {
		mainText.textContent = MINE[os].text;
		// The visitor's own device comes first in the list.
		var row = document.querySelector('.os[data-os="' + os + '"]');
		row.parentNode.insertBefore(row, row.parentNode.firstChild);
		var tag = document.createElement("span");
		tag.className = "mine"; tag.textContent = "Your device";
		row.querySelector("h3").appendChild(tag);
	}
	// These need a choice or an extra step (which Mac chip, how to install on iPhone), so the
	// main button goes to that row instead of starting a download.
	var toRow = os === "mac" || os === "ios";
	if (toRow || !os) main.href = "#download";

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
						a.appendChild(size);
					}
				} else if (a.hasAttribute("data-soon")) {
					var soon = document.createElement("span");
					soon.className = "soon";
					soon.textContent = a.textContent + ": coming soon";
					var note = a.closest(".os").querySelector("p");
					if (note) note.hidden = true;
					a.replaceWith(soon);
				}
			});
			if (os && !toRow) {
				if (found[MINE[os].asset]) main.href = found[MINE[os].asset].browser_download_url;
				else { main.href = "#download"; mainText.textContent = "Download RealLine"; }
			}
			var v = String(rel.tag_name || "").replace(/^v/i, "");
			if (v) document.getElementById("dl-version").textContent = "Version " + v;
		})
		.catch(function () {});
})();

// The looks demo: the real overlay page in a frame, sent the same settings and messages the
// app's editor sends its preview.
(function () {
	if (!document.documentElement.classList.contains("home")) return;
	var S = window.REALLINE, frame = document.getElementById("demo-frame"), scene = document.getElementById("scene");
	var looks = document.getElementById("looks"), pause = document.getElementById("demo-pause");
	var CHAT = [
		["Jess", "twitch", "Looking good tonight! 🔥", "#ff7ab6"],
		["Marco_Plays", "youtube", "hi from Lisbon!", "#5ec8ff"],
		["Nova", "kick", "that clutch was insane gg", "#53fc18"],
		["Pixel Pete", "tiktok", "LOL the cat again 😂", "#ffb347"],
		["Aurora", "twitch", "Keep up the great streams!", "#b18cff", "$10.00"],
		["DJ Kale", "youtube", "hype hype hype 🎉", "#ff6961"],
		["sam", "discord", "brb grabbing snacks", "#8fa3ff"],
		["Lin Wei", "facebook", "Hello everyone 👋", "#77dd77"],
		["lily.rose", "tiktok", "sent Rose x5 🌹", "#ff8fb1", "5 coins"]
	];
	var next = 0, timer = 0, ready = false, seen = true, look = "Purple bubble";
	var paused = matchMedia("(prefers-reduced-motion: reduce)").matches;

	function send(packet) { frame.contentWindow.postMessage({ realline: packet }, "*"); }
	function avatar(name, color) {
		return "data:image/svg+xml;charset=utf-8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="' + color + '"/><text x="32" y="42" font-family="Segoe UI,Arial" font-size="28" font-weight="700" text-anchor="middle" fill="#17141f">' + name.charAt(0).toUpperCase() + "</text></svg>");
	}
	function say() {
		var m = CHAT[next++ % CHAT.length];
		var msg = { chatname: m[0], type: m[1], chatmessage: m[2], textonly: true, chatimg: avatar(m[0], m[3]), nameColor: m[3] };
		if (m[4]) msg.hasDonation = m[4];
		send({ kind: "message", data: msg });
	}
	function style() {
		var cfg = S.withDefaults(S.PRESETS[look]);
		// Overlay sizes are made for a full-size stream; shrink them to fit this small one.
		cfg.scale = Math.max(50, Math.min(100, Math.round(scene.clientWidth / 7.6)));
		cfg.maxMessages = 7;
		send({ kind: "config", data: cfg });
	}
	function run() {
		clearInterval(timer);
		if (ready && seen && !paused && !document.hidden) timer = setInterval(say, 2200);
		pause.textContent = paused ? "Play chat" : "Pause chat";
	}
	function choose(name, focus) {
		look = name;
		Array.prototype.forEach.call(looks.children, function (b) {
			var on = b.textContent === name;
			b.setAttribute("aria-checked", on ? "true" : "false");
			b.tabIndex = on ? 0 : -1;
			if (on && focus) b.focus();
		});
		if (ready) style();
	}

	Object.keys(S.PRESETS).forEach(function (name) {
		var b = document.createElement("button");
		b.type = "button"; b.className = "look"; b.textContent = name;
		b.setAttribute("role", "radio");
		b.addEventListener("click", function () { choose(name); });
		looks.appendChild(b);
	});
	looks.addEventListener("keydown", function (e) {
		var step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
		if (!step) return;
		e.preventDefault();
		var names = Object.keys(S.PRESETS);
		choose(names[(names.indexOf(look) + step + names.length) % names.length], true);
	});
	choose(look);
	pause.addEventListener("click", function () { paused = !paused; if (!paused) say(); run(); });
	document.addEventListener("visibilitychange", run);
	new IntersectionObserver(function (list) { seen = list[list.length - 1].isIntersecting; run(); }).observe(scene);
	var resized;
	addEventListener("resize", function () { clearTimeout(resized); resized = setTimeout(function () { if (ready) style(); }, 150); });
	frame.addEventListener("load", function () {
		ready = true;
		style();
		for (var i = 0; i < 5; i++) say();
		run();
	});
	frame.src = "./?preview=1";
})();
