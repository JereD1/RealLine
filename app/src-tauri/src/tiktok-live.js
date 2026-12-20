// Injected into TikTok LIVE pages after the shim. Reads chat and gifts from the page's own
// live data connection (TikTok's webcast WebSocket) instead of the comments on screen.
// TikTok sends this data to viewers who aren't logged in, even when the page hides the
// comments behind "Log in", so RealLine needs no TikTok account.
//
// It doesn't open any connection of its own: it reads the messages the page already
// receives, by watching MessageEvent.data. Each frame is protobuf (WebcastPushFrame), often
// gzipped, holding a list of messages; only the fields used below are decoded.
(function () {
	if (window.top !== window || window.__reallineTikTokLiveHook) return;
	if (!/(^|\.)tiktok\.com$/.test(location.hostname)) return;
	window.__reallineTikTokLiveHook = true;
	var ingest = window.__reallineIngest;
	if (typeof ingest !== "function") return;
	var liveUp = window.__reallineLiveUp || function () {};

	var td = new TextDecoder();
	var startedAt = Date.now();
	var seen = new Set();
	var seenOrder = [];

	// ---- minimal protobuf reader: [[field, wireType, value], ...] ----
	function read(buf) {
		var b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
		var i = 0, out = [];
		function varint() {
			var r = 0, s = 1, x;
			do { x = b[i++]; r += (x & 127) * s; s *= 128; } while (x & 128 && i < b.length);
			return r;
		}
		while (i < b.length) {
			var key = varint(), f = Math.floor(key / 8), t = key & 7;
			if (t === 0) out.push([f, varint()]);
			else if (t === 2) { var len = varint(); out.push([f, b.subarray(i, i + len)]); i += len; }
			else if (t === 1) i += 8;
			else if (t === 5) i += 4;
			else break;
		}
		return out;
	}
	function all(fields, n) { var r = []; for (var k = 0; k < fields.length; k++) if (fields[k][0] === n) r.push(fields[k][1]); return r; }
	function one(fields, n) { for (var k = 0; k < fields.length; k++) if (fields[k][0] === n) return fields[k][1]; return undefined; }
	function str(fields, n) { var v = one(fields, n); return v instanceof Uint8Array ? td.decode(v) : ""; }
	function num(fields, n) { var v = one(fields, n); return typeof v === "number" ? v : 0; }
	function sub(fields, n) { var v = one(fields, n); return v instanceof Uint8Array ? read(v) : []; }
	function image(fields) { var urls = all(fields, 1); return urls.length ? td.decode(urls[0]) : ""; }

	function gunzip(bytes) {
		var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
		return new Response(stream).arrayBuffer().then(function (b) { return new Uint8Array(b); });
	}

	// Common: msgId (2), createTime in ms (4).
	function fresh(common) {
		var id = String(one(common, 2) || "");
		var created = num(common, 4);
		// The first frames include recent history from before RealLine opened the page.
		if (created && created < startedAt - 5000) return false;
		if (id) {
			if (seen.has(id)) return false;
			seen.add(id);
			seenOrder.push(id);
			if (seenOrder.length > 2000) seen.delete(seenOrder.shift());
		}
		return true;
	}

	// User: nickname (3), avatarThumb (9: Image with urlList 1), uniqueId (38).
	function person(user) {
		return { name: str(user, 3) || str(user, 38), id: str(user, 38), img: image(sub(user, 9)) };
	}

	function send(p, text, extra) {
		var data = {
			chatname: p.name,
			username: p.id,
			chatbadges: "",
			backgroundColor: "",
			nameColor: "",
			textColor: "",
			chatmessage: text,
			chatimg: p.img,
			hasDonation: "",
			membership: "",
			contentimg: "",
			textonly: true,
			type: "tiktok"
		};
		for (var k in extra) data[k] = extra[k];
		ingest(data);
	}

	function onMessage(method, body) {
		var m = read(body);
		if (method === "WebcastChatMessage") {
			// common (1), user (2), content (3)
			if (!fresh(sub(m, 1))) return;
			var text = str(m, 3);
			var p = person(sub(m, 2));
			if (!p.name || !text.trim()) return;
			send(p, text, { meta: { messageId: String(one(sub(m, 1), 2) || "") } });
		} else if (method === "WebcastGiftMessage") {
			// giftId (2), groupCount (4), repeatCount (5), user (7), repeatEnd (9), gift (15)
			var gift = sub(m, 15);
			// Gift: combo (10), type (11), diamondCount (12), name (16)
			var combo = num(gift, 10) === 1 || num(gift, 11) === 1;
			// A combo gift arrives again with every tap; report it once, when the combo ends.
			if (combo && num(m, 9) !== 1) return;
			if (!fresh(sub(m, 1))) return;
			var g = person(sub(m, 7));
			var name = str(gift, 16) || "a gift";
			var count = Math.max(1, num(m, 5)) * Math.max(1, num(m, 4));
			var coins = num(gift, 12) * count;
			send(g, "Sent " + name + (count > 1 ? " ×" + count : ""), {
				event: "gift",
				hasDonation: coins ? coins + (coins === 1 ? " coin" : " coins") : count + (count === 1 ? " gift" : " gifts"),
				donoValue: coins ? coins * 0.01 : count * 0.01,
				meta: { giftName: name, giftId: num(m, 2), tiktokGiftCount: count }
			});
		}
	}

	// WebcastPushFrame: headers (5: key 1, value 2), payloadType (7), payload (8).
	// The payload is a list of messages (1), each with method (1) and payload (2).
	function onFrame(data) {
		var frame = read(data);
		if (str(frame, 7) !== "msg") return;
		var payload = one(frame, 8);
		if (!(payload instanceof Uint8Array)) return;
		var gz = payload[0] === 0x1f && payload[1] === 0x8b;
		(gz ? gunzip(payload) : Promise.resolve(payload)).then(function (bytes) {
			var msgs = all(read(bytes), 1);
			for (var k = 0; k < msgs.length; k++) {
				var mf = read(msgs[k]);
				var body = one(mf, 2);
				if (body instanceof Uint8Array) {
					try { onMessage(str(mf, 1), body); } catch (e) {}
				}
			}
		}).catch(function () {});
	}

	// During a live TikTok sends data several times a second (joins, likes, viewer counts, and
	// a heartbeat reply every few seconds). If it goes quiet for 90 seconds after it was flowing,
	// the connection dropped without the page noticing, so reload to reconnect. If the live has
	// ended, the reloaded page gets no data and this stays quiet.
	var lastFrame = 0;
	setInterval(function () {
		if (lastFrame && Date.now() - lastFrame > 90000) {
			lastFrame = 0;
			console.warn("[realline] TikTok live data stopped; reloading to reconnect");
			location.reload();
		}
	}, 10000);

	try {
		var desc = Object.getOwnPropertyDescriptor(MessageEvent.prototype, "data");
		Object.defineProperty(MessageEvent.prototype, "data", {
			configurable: true,
			enumerable: desc.enumerable,
			get: function () {
				var v = desc.get.call(this);
				try {
					var ws = this.target;
					if (ws instanceof WebSocket && v instanceof ArrayBuffer && !this.__reallineRead && /\/webcast\/im\//.test(ws.url)) {
						this.__reallineRead = true; // the page may read .data more than once
						lastFrame = Date.now();
						liveUp();
						onFrame(v.slice(0));
					}
				} catch (e) {}
				return v;
			}
		});
	} catch (e) {
		console.warn("[realline] TikTok live data hook failed", e);
	}
})();
