// Android only, injected before the capture shim. Chat pages there run in plain Android web
// views, which have no Tauri IPC. This gives the shim the invoke() it uses on desktop, carried
// by the app's RealLineBridge object (CapturePlugin.kt) to RealLine's local server.
(function () {
	if (window.top !== window || window.__TAURI_INTERNALS__ || typeof RealLineBridge === "undefined") return;
	var calls = {};
	var next = 0;
	window.__reallineBridgeReply = function (id, reply) {
		var c = calls[id];
		delete calls[id];
		if (!c) return;
		if (reply && reply.ok) c[0](reply.value);
		else c[1](new Error((reply && reply.value) || "failed"));
	};
	window.__TAURI_INTERNALS__ = {
		invoke: function (cmd, args) {
			return new Promise(function (resolve, reject) {
				var id = ++next;
				calls[id] = [resolve, reject];
				try {
					RealLineBridge.invoke(id, String(cmd), JSON.stringify(args || {}));
				} catch (e) {
					delete calls[id];
					reject(e);
				}
			});
		}
	};
})();
