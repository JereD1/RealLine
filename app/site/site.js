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
		row.classList.add("yours");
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
			if (v) document.getElementById("dl-version").textContent = ". Version " + v;
		})
		.catch(function () {});
})();

// The page's moving parts: the lines, the sample stream, the looks and the videos.
(function () {
	if (!document.documentElement.classList.contains("home")) return;
	var S = window.REALLINE, $ = function (id) { return document.getElementById(id); };
	var all = function (q, root) { return Array.prototype.slice.call((root || document).querySelectorAll(q)); };
	var still = matchMedia("(prefers-reduced-motion: reduce)").matches, paused = still;
	var PLATFORMS = ["tiktok", "youtube", "twitch", "kick", "facebook", "instagram", "rumble", "x", "discord"];
	var COLORS = ["#12b5ab", "#ff1f3d", "#9146ff", "#2fc80c", "#1f7bf2", "#ee3f86", "#86c232", "#f4f4f7", "#7480ff"];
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
	function svg(tag, attrs, parent) {
		var e = document.createElementNS("http://www.w3.org/2000/svg", tag);
		for (var k in attrs) e.setAttribute(k, attrs[k]);
		if (parent) parent.appendChild(e);
		return e;
	}
	// A line through the points, with rounded corners.
	function route(pts, r) {
		var d = "M" + pts[0];
		for (var i = 1; i < pts.length - 1; i++) {
			var a = pts[i - 1], b = pts[i], c = pts[i + 1];
			var la = Math.hypot(a[0] - b[0], a[1] - b[1]), lc = Math.hypot(c[0] - b[0], c[1] - b[1]);
			if (la < 1 || lc < 1) continue;
			var q = Math.min(r, la / 2, lc / 2);
			d += "L" + [b[0] + (a[0] - b[0]) * q / la, b[1] + (a[1] - b[1]) * q / la] + "Q" + b + " " + [b[0] + (c[0] - b[0]) * q / lc, b[1] + (c[1] - b[1]) * q / lc];
		}
		return d + "L" + pts[pts.length - 1];
	}
	function draw(path, ms, delay) {
		if (still) return;
		var n = path.getTotalLength();
		path.animate([{ strokeDasharray: n + " " + n, strokeDashoffset: n }, { strokeDasharray: n + " " + n, strokeDashoffset: 0 }],
			{ duration: ms, delay: delay, easing: "cubic-bezier(.5,0,.2,1)", fill: "backwards" });
	}

	// ---- The overlay in a frame, sent the same settings and messages the app's editor sends its preview.
	function overlay(frame, maxMessages, scale) {
		var o = { ready: false, next: 0, look: "Purple bubble" };
		function send(packet) { frame.contentWindow.postMessage({ realline: packet }, "*"); }
		function avatar(name, color) {
			return "data:image/svg+xml;charset=utf-8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="' + color + '"/><text x="32" y="42" font-family="Segoe UI,Arial" font-size="28" font-weight="700" text-anchor="middle" fill="#17141f">' + name.charAt(0).toUpperCase() + "</text></svg>");
		}
		o.say = function (m) {
			if (!o.ready) return;
			var msg = { chatname: m[0], type: m[1], chatmessage: m[2], textonly: true, chatimg: avatar(m[0], m[3]), nameColor: m[3] };
			if (m[4]) msg.hasDonation = m[4];
			send({ kind: "message", data: msg });
		};
		o.style = function () {
			if (!o.ready) return;
			var cfg = S.withDefaults(S.PRESETS[o.look]);
			cfg.scale = scale();
			cfg.maxMessages = maxMessages;
			send({ kind: "config", data: cfg });
		};
		o.start = function (first) {
			if (frame.getAttribute("src")) return;
			frame.addEventListener("load", function () {
				o.ready = true;
				o.style();
				for (var i = 0; i < first; i++) o.say(CHAT[o.next++ % CHAT.length]);
			});
			frame.src = "./?preview=1";
		};
		return o;
	}
	var scene = $("scene"), stage = $("stage"), hub = $("hub"), from = $("from"), map = $("map"), trunk = $("trunk");
	// Overlay sizes are made for a full-size stream; shrink them to fit the small one.
	var hero = overlay($("demo-hero"), 6, function () { return Math.max(50, Math.min(100, Math.round(scene.clientWidth / 7.8))); });
	var big = overlay($("demo-stage"), 9, function () { return stage.clientWidth < 721 ? 78 : 100; });

	// ---- The map: nine lines into one.
	var lines = $("lines"), feeds = [], out, began = 0;
	function drawMap() {
		var box = map.getBoundingClientRect(), down = matchMedia("(max-width: 1079px)").matches, small = matchMedia("(max-width: 720px)").matches;
		var h = hub.getBoundingClientRect(), sc = scene.getBoundingClientRect(), pitch = small ? 5.4 : 9, width = small ? 4.2 : 7;
		// u runs with the lines, v across them.
		var at = function (u, v) { return down ? [v - box.left, u - box.top] : [u - box.left, v - box.top]; };
		var hu = down ? h.top + h.height / 2 : h.left + h.width / 2, hv = down ? h.left + h.width / 2 : h.top + h.height / 2;
		var join = hu - h.width / 2 - (down ? (small ? 26 : 34) : 116);
		var src = all("li img", from).map(function (img) { var r = img.getBoundingClientRect(); return down ? { u: r.bottom + 6, v: r.left + r.width / 2 } : { u: r.right + 6, v: r.top + r.height / 2 }; });
		var lane = function (i) { return hv + (i - 4) * pitch; };
		var far = Math.max.apply(null, src.map(function (p, i) { return Math.abs(p.v - lane(i)); }));
		var slope = Math.min(1, (join - src[0].u - (small ? 14 : 30)) / far);
		lines.textContent = ""; feeds = [];
		src.forEach(function (p, i) {
			var k = Math.min(i, 8 - i), end = join - k * pitch * (Math.sqrt(1 + slope * slope) - slope), gap = Math.abs(p.v - lane(i));
			feeds.push(svg("path", { d: route([at(p.u, p.v), at(end - slope * gap, p.v), at(end, lane(i)), at(hu, lane(i))], small ? 10 : 22), stroke: COLORS[i], "stroke-width": width }, lines));
		});
		out = svg("path", { d: "M" + at(hu, hv) + "L" + at((down ? sc.top : sc.left) + 4, hv), stroke: "#5b54f0", "stroke-width": small ? 10 : 14 }, lines);
		// The lines draw themselves in once. If the page measures again meanwhile, they carry on from there.
		var now = performance.now();
		if (!began) {
			began = now;
			if (!still) {
				hub.animate([{ transform: "scale(0)" }, { transform: "scale(1.08)", offset: .7 }, { transform: "scale(1)" }], { duration: 420, delay: 700, easing: "ease-out", fill: "backwards" });
				trunk.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 1000, fill: "backwards" });
			}
		}
		var gone = now - began;
		if (gone < 1300) {
			feeds.forEach(function (p, i) { draw(p, 900, 60 * Math.min(i, 8 - i) - gone); });
			draw(out, 260, 1000 - gone);
		}
	}
	// One message: it leaves its platform, rides the line through RealLine and lands on the stream.
	function ride(path, ms, done) {
		var dot = svg("circle", { "class": "pulse", r: 8, stroke: path.getAttribute("stroke") }, lines), n = path.getTotalLength(), t0;
		requestAnimationFrame(function step(t) {
			t0 = t0 || t;
			var k = Math.min(1, (t - t0) / ms), e = k * k * (3 - 2 * k);
			if (!path.isConnected) { dot.remove(); return done(); }
			var p = path.getPointAtLength(n * e);
			dot.setAttribute("cx", p.x); dot.setAttribute("cy", p.y);
			if (k < 1) requestAnimationFrame(step); else { dot.remove(); done(); }
		});
	}
	function deliver() {
		var m = CHAT[hero.next++ % CHAT.length], i = PLATFORMS.indexOf(m[1]), row = from.children[i];
		row.classList.add("on");
		setTimeout(function () { row.classList.remove("on"); }, 380);
		ride(feeds[i], 950, function () {
			hub.classList.remove("hit"); void hub.offsetWidth; hub.classList.add("hit");
			ride(out, 200, function () { hero.say(m); });
		});
	}

	// ---- The one line down the page. It grows as you scroll.
	var main = $("main"), stops = all(".stop"), ends = [], parts = [], head;
	all(".os").forEach(function (os) { var s = document.createElement("span"); s.className = "end"; os.appendChild(s); ends.push(s); });
	function mid(e, m) { var r = e.getBoundingClientRect(); return [r.left + r.width / 2 - m.left, r.top + r.height / 2 - m.top]; }
	function part(pts, cls) {
		var d = route(pts, 34);
		svg("path", { d: d, "class": "bed " + cls }, trunk);
		var p = svg("path", { d: d, "class": cls }, trunk), n = p.getTotalLength(), marks = [], y = pts[0][1];
		// How far along the line is at each height. Level stretches are spread over a bit of scrolling.
		for (var s = 0; s <= n; s += 6) {
			var q = p.getPointAtLength(s);
			y = q.y > y ? Math.max(q.y, y + 2) : y + (pts.length > 2 ? 2 : 0);
			marks.push([y, s]);
		}
		var o = { path: p, n: n, marks: marks };
		p.style.strokeDasharray = n + " " + (n + 40);
		parts.push(o);
		return o;
	}
	function drawTrunk() {
		var m = main.getBoundingClientRect(), down = matchMedia("(max-width: 1079px)").matches, small = matchMedia("(max-width: 720px)").matches;
		var ph = $("phone").getBoundingClientRect(), first = mid(stops[0], m), x = first[0], sc = scene.getBoundingClientRect(), mp = map.getBoundingClientRect();
		trunk.textContent = ""; parts = [];
		var turn = mp.bottom - m.top + (first[1] - (mp.bottom - m.top)) * .42;
		part(down ? [[x, sc.bottom - m.top - 20], [x, ph.top - m.top + 20]]
			: [mid(hub, m), [mid(hub, m)[0], turn], [x, turn], [x, ph.top - m.top + 20]], "");
		var tips = all(".os .end").map(function (e) { return mid(e, m); });
		if (down) part([[x, ph.bottom - m.top - 20], [x, tips[tips.length - 1][1]]], "");
		else {
			var c = (tips[0][1] + tips[tips.length - 1][1]) / 2, right = Math.min(tips[0][0], tips[1][0]);
			part([[x, ph.bottom - m.top - 20], [x, c]], "");
			var far = Math.abs(tips[0][1] - c) - 14, split = right - 46 - far;
			tips.forEach(function (t, i) {
				var lane = c + (i - 1.5) * 9, gap = Math.abs(t[1] - lane), inner = Math.min(i, 3 - i);
				var a = split + inner * 9 * (Math.SQRT2 - 1);
				var o = part([[x, lane], [a, lane], [a + gap, t[1]], [t[0], t[1]]], "branch");
				o.at = c;
			});
			svg("circle", { cx: x, cy: c, r: 26, fill: "#fff", stroke: "#5b54f0", "stroke-width": 9 }, trunk);
		}
		head = still ? null : svg("circle", { "class": "head", r: 10 }, trunk);
		grow();
	}
	function grow() {
		var m = main.getBoundingClientRect(), y = innerHeight * .74 - m.top, shown = false;
		parts.forEach(function (o) {
			var s = o.n;
			if (!still) {
				if (o.at != null) s = o.n * Math.max(0, Math.min(1, (y - o.at) / 220));
				else {
					var a = 0, b = o.marks.length - 1;
					if (y <= o.marks[0][0]) s = 0;
					else if (y < o.marks[b][0]) { while (b - a > 1) { var c = (a + b) >> 1; if (o.marks[c][0] <= y) a = c; else b = c; } s = o.marks[a][1] + (o.marks[b][1] - o.marks[a][1]) * (y - o.marks[a][0]) / (o.marks[b][0] - o.marks[a][0]); }
					if (s > 0 && s < o.n && head) { var p = o.path.getPointAtLength(s); head.setAttribute("cx", p.x); head.setAttribute("cy", p.y); shown = true; }
				}
			}
			o.path.style.strokeDashoffset = o.n - s;
			o.path.style.visibility = s > 0 ? "" : "hidden";
		});
		if (head) head.style.display = shown ? "" : "none";
	}
	var queued = false;
	addEventListener("scroll", function () { if (!queued && !still) { queued = true; requestAnimationFrame(function () { queued = false; grow(); }); } }, { passive: true });

	// ---- Looks
	var looks = $("looks"), names = Object.keys(S.PRESETS);
	function choose(name, focus) {
		hero.look = big.look = name;
		all(".look", looks).forEach(function (b) {
			var on = b.textContent === name;
			b.setAttribute("aria-checked", on ? "true" : "false");
			b.tabIndex = on ? 0 : -1;
			if (on && focus) b.focus();
		});
		hero.style(); big.style();
	}
	names.forEach(function (name) {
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
		choose(names[(names.indexOf(big.look) + step + names.length) % names.length], true);
	});
	choose("Purple bubble");

	// ---- What runs: only what's on screen, and nothing while paused.
	var seen = {}, beat = {};
	function run() {
		var on = !paused && !document.hidden;
		clearInterval(beat.hero); clearInterval(beat.stage);
		if (on && seen.scene) beat.hero = setInterval(deliver, 2300);
		if (on && seen.stage) beat.stage = setInterval(function () { big.say(CHAT[big.next++ % CHAT.length]); }, 2100);
		all("#home video").forEach(function (v) {
			if (on && seen[v.closest("#stage") ? "stage" : "scene"]) {
				if (!v.src) v.src = v.dataset.src;
				var p = v.play(); if (p) p.catch(function () {});
			} else if (v.src) v.pause();
		});
		all(".pause").forEach(function (b) { b.textContent = paused ? "Play" : "Pause"; });
	}
	all(".pause").forEach(function (b) { b.addEventListener("click", function () { paused = !paused; run(); }); });
	document.addEventListener("visibilitychange", run);
	new IntersectionObserver(function (list) { list.forEach(function (e) { seen[e.target.id] = e.isIntersecting; }); run(); }).observe(scene);
	new IntersectionObserver(function (list) { list.forEach(function (e) { seen[e.target.id] = e.isIntersecting; if (e.isIntersecting) big.start(7); }); run(); }, { rootMargin: "200px" }).observe(stage);
	hero.start(4);

	function layout() { drawMap(); drawTrunk(); }
	layout();
	if (document.fonts && document.fonts.ready) document.fonts.ready.then(layout);
	addEventListener("load", drawTrunk);
	var waiting;
	new ResizeObserver(function () { clearTimeout(waiting); waiting = setTimeout(function () { layout(); hero.style(); big.style(); }, 120); }).observe(main);
})();
