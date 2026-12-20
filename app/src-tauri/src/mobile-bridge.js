// Phones only, injected before the capture shim. Chat pages there run in plain web views,
// which have no Tauri IPC. This gives the shim the invoke() it uses on desktop, carried to
// RealLine's local server by the app's native code: the RealLineBridge object on Android
// (android/CapturePlugin.kt), the "realline" message handler on iPhone
// (ios/Sources/RealLineCapture/CapturePlugin.swift). Replies come back through
// window.__reallineBridgeReply(id, {ok, value}).
(function () {
	if (window.top !== window || window.__TAURI_INTERNALS__) return;
	var send;
	if (typeof RealLineBridge !== "undefined") {
		send = function (id, cmd, args) { RealLineBridge.invoke(id, cmd, args); };
	} else if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.realline) {
		var handler = window.webkit.messageHandlers.realline;
		send = function (id, cmd, args) { handler.postMessage({ id: id, cmd: cmd, args: args }); };
	} else {
		return;
	}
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
					send(id, String(cmd), JSON.stringify(args || {}));
				} catch (e) {
					delete calls[id];
					reject(e);
				}
			});
		}
	};
})();
