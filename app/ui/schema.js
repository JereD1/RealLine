// Chat overlay settings: one list drives both the editor's controls and the overlay.
// Served to OBS at /schema.js and loaded by the app's editor.
(function (root) {
	var FONTS = [
		["Segoe UI", "Segoe UI (system)"],
		["Inter", "Inter"],
		["Roboto", "Roboto"],
		["Poppins", "Poppins"],
		["Montserrat", "Montserrat"],
		["Nunito", "Nunito"],
		["Lexend", "Lexend"],
		["Oswald", "Oswald"],
		["Bebas Neue", "Bebas Neue"],
		["Rubik", "Rubik"],
		["Fredoka", "Fredoka"],
		["Comic Neue", "Comic Neue"],
		["Press Start 2P", "Press Start 2P (pixel)"],
		["VT323", "VT323 (terminal)"],
		["JetBrains Mono", "JetBrains Mono"],
		["Georgia", "Georgia (system)"],
		["Arial", "Arial (system)"]
	];
	var SYSTEM_FONTS = ["Segoe UI", "Georgia", "Arial"];

	var SECTIONS = [
		{
			id: "layout", title: "Layout", fields: [
				{ key: "position", label: "New messages appear at", type: "segmented", options: [["bottom", "Bottom"], ["top", "Top"]], def: "bottom" },
				{ key: "align", label: "Alignment", type: "segmented", options: [["left", "Left"], ["center", "Center"], ["right", "Right"]], def: "left" },
				{ key: "width", label: "Message width", type: "range", min: 30, max: 100, step: 1, unit: "%", def: 100 },
				{ key: "maxMessages", label: "Messages on screen", type: "range", min: 1, max: 40, step: 1, def: 10 },
				{ key: "lifetime", label: "Hide after", type: "range", min: 0, max: 120, step: 1, unit: "s", zero: "Never", def: 0 },
				{ key: "gap", label: "Space between", type: "range", min: 0, max: 32, step: 1, unit: "px", def: 8 },
				{ key: "scale", label: "Overall size", type: "range", min: 50, max: 200, step: 5, unit: "%", def: 100 }
			]
		},
		{
			id: "box", title: "Message box", fields: [
				{ key: "theme", label: "Style", type: "select", options: [["bubble", "Bubble"], ["glass", "Frosted glass"], ["card", "Card"], ["minimal", "Minimal (text only)"], ["neon", "Neon"], ["outline", "Outline"], ["stripe", "Side stripe"]], def: "bubble" },
				{ key: "bgColor", label: "Background", type: "color", def: "#1b1830" },
				{ key: "bgOpacity", label: "Background opacity", type: "range", min: 0, max: 100, step: 1, unit: "%", def: 85 },
				{ key: "radius", label: "Corner radius", type: "range", min: 0, max: 40, step: 1, unit: "px", def: 14 },
				{ key: "padding", label: "Padding", type: "range", min: 0, max: 32, step: 1, unit: "px", def: 10 },
				{ key: "borderWidth", label: "Border", type: "range", min: 0, max: 6, step: 1, unit: "px", def: 0 },
				{ key: "borderColor", label: "Border color", type: "color", def: "#7c5cff" },
				{ key: "usePlatformAccent", label: "Tint border/stripe with platform color", type: "toggle", def: true },
				{ key: "shadow", label: "Drop shadow", type: "range", min: 0, max: 40, step: 1, unit: "px", def: 10 }
			]
		},
		{
			id: "text", title: "Text", fields: [
				{ key: "fontFamily", label: "Font", type: "select", options: FONTS, def: "Inter" },
				{ key: "fontSize", label: "Text size", type: "range", min: 10, max: 56, step: 1, unit: "px", def: 20 },
				{ key: "fontWeight", label: "Weight", type: "range", min: 300, max: 900, step: 100, def: 500 },
				{ key: "lineHeight", label: "Line height", type: "range", min: 1, max: 2, step: 0.05, def: 1.35 },
				{ key: "textColor", label: "Text color", type: "color", def: "#ffffff" },
				{ key: "textOutline", label: "Text outline", type: "range", min: 0, max: 4, step: 0.5, unit: "px", def: 0 },
				{ key: "outlineColor", label: "Outline color", type: "color", def: "#000000" },
				{ key: "emoteSize", label: "Emote size", type: "range", min: 100, max: 300, step: 10, unit: "%", def: 140 }
			]
		},
		{
			id: "name", title: "Name & avatar", fields: [
				{ key: "showName", label: "Show name", type: "toggle", def: true },
				{ key: "nameColorMode", label: "Name color", type: "segmented", options: [["user", "Chatter's"], ["platform", "Platform"], ["custom", "Custom"]], def: "user" },
				{ key: "nameColor", label: "Custom name color", type: "color", def: "#c9b8ff", showIf: { nameColorMode: "custom" } },
				{ key: "nameSize", label: "Name size", type: "range", min: 60, max: 160, step: 5, unit: "%", def: 90 },
				{ key: "nameOwnLine", label: "Name on its own line", type: "toggle", def: true },
				{ key: "showAvatar", label: "Show avatar", type: "toggle", def: true },
				{ key: "avatarSize", label: "Avatar size", type: "range", min: 16, max: 96, step: 2, unit: "px", def: 40, showIf: { showAvatar: true } },
				{ key: "avatarShape", label: "Avatar shape", type: "segmented", options: [["circle", "Circle"], ["rounded", "Rounded"], ["square", "Square"]], def: "circle", showIf: { showAvatar: true } },
				{ key: "showPlatformIcon", label: "Show platform icon", type: "toggle", def: true },
				{ key: "showBadges", label: "Show badges", type: "toggle", def: true },
				{ key: "showMembership", label: "Show membership / subtitle", type: "toggle", def: true }
			]
		},
		{
			id: "motion", title: "Animation", fields: [
				{ key: "animIn", label: "Entrance", type: "select", options: [["none", "None"], ["fade", "Fade"], ["slide-left", "Slide from left"], ["slide-right", "Slide from right"], ["slide-up", "Slide up"], ["pop", "Pop"], ["bounce", "Bounce"]], def: "slide-left" },
				{ key: "animOut", label: "Exit", type: "select", options: [["none", "None"], ["fade", "Fade"], ["shrink", "Shrink"], ["slide", "Slide away"]], def: "fade" },
				{ key: "animDuration", label: "Speed", type: "range", min: 100, max: 1500, step: 50, unit: "ms", def: 350 }
			]
		},
		{
			id: "highlight", title: "Highlights", fields: [
				{ key: "highlightDonations", label: "Highlight donations", type: "toggle", def: true },
				{ key: "donationColor", label: "Donation color", type: "color", def: "#ffcf3f", showIf: { highlightDonations: true } },
				{ key: "highlightMembers", label: "Highlight members / subs", type: "toggle", def: false },
				{ key: "memberColor", label: "Member color", type: "color", def: "#3fd6ff", showIf: { highlightMembers: true } },
				{ key: "keywords", label: "Highlight words (comma separated)", type: "text", def: "", placeholder: "hype, gg, lol" },
				{ key: "keywordColor", label: "Highlight word color", type: "color", def: "#ff5fa2" }
			]
		},
		{
			id: "filters", title: "Filters", fields: [
				{ key: "hideCommands", label: "Hide !commands", type: "toggle", def: true },
				{ key: "showEvents", label: "Show follows, subs and other events", type: "toggle", def: true },
				{ key: "showJoins", label: "Also show joins and likes", type: "toggle", def: false, showIf: { showEvents: true } },
				{ key: "hideUsers", label: "Hide these users", type: "text", def: "Nightbot, StreamElements, Streamlabs, Moobot, Fossabot", placeholder: "comma separated" },
				{ key: "onlyPlatforms", label: "Only these platforms", type: "text", def: "", placeholder: "blank = all, e.g. twitch, youtube" },
				{ key: "maxLength", label: "Cut long messages at", type: "range", min: 0, max: 500, step: 10, unit: " chars", zero: "No limit", def: 0 }
			]
		},
		{
			id: "advanced", title: "Custom CSS", fields: [
				{ key: "customCss", label: "Extra CSS (applied last)", type: "textarea", def: "", placeholder: ".msg { letter-spacing: .02em; }\n.name { text-transform: uppercase; }" }
			]
		}
	];

	var DEFAULTS = {};
	SECTIONS.forEach(function (s) { s.fields.forEach(function (f) { DEFAULTS[f.key] = f.def; }); });

	// Built-in looks. Each only lists what it changes from the defaults.
	var PRESETS = {
		"Purple bubble": {},
		"Frosted glass": { theme: "glass", bgColor: "#ffffff", bgOpacity: 14, textColor: "#ffffff", radius: 18, shadow: 18, fontFamily: "Poppins", animIn: "slide-up" },
		"Clean minimal": { theme: "minimal", bgOpacity: 0, textOutline: 1.5, showAvatar: false, nameOwnLine: false, fontFamily: "Lexend", fontWeight: 600, shadow: 0, animIn: "fade" },
		"Neon arcade": { theme: "neon", bgColor: "#0a0612", bgOpacity: 80, borderWidth: 2, borderColor: "#00f0ff", usePlatformAccent: false, fontFamily: "Press Start 2P", fontSize: 13, lineHeight: 1.7, nameColorMode: "custom", nameColor: "#ff2bd6", radius: 4, animIn: "pop" },
		"Paper card": { theme: "card", bgColor: "#fffaf0", bgOpacity: 100, textColor: "#2a2420", radius: 10, shadow: 14, fontFamily: "Nunito", fontWeight: 700, nameColorMode: "platform", animIn: "bounce" },
		"Side stripe": { theme: "stripe", bgColor: "#111318", bgOpacity: 75, radius: 6, borderWidth: 4, fontFamily: "Rubik", showAvatar: false, nameOwnLine: false, animIn: "slide-right" },
		"Big & bold": { fontFamily: "Bebas Neue", fontSize: 34, fontWeight: 400, lineHeight: 1.1, nameSize: 80, avatarSize: 56, radius: 0, theme: "outline", borderWidth: 3, bgOpacity: 60 },
		"Terminal": { theme: "minimal", fontFamily: "VT323", fontSize: 26, textColor: "#7dff8a", nameColorMode: "custom", nameColor: "#d8ffde", showAvatar: false, showPlatformIcon: false, nameOwnLine: false, bgColor: "#000000", bgOpacity: 70, radius: 0, animIn: "none" }
	};

	var PLATFORM_COLORS = {
		twitch: "#9146ff", youtube: "#ff0033", youtubeshorts: "#ff0033", kick: "#53fc18", tiktok: "#fe2c55",
		facebook: "#1877f2", instagram: "#e1306c", instagramlive: "#e1306c", rumble: "#85c742", x: "#e7e9ea",
		discord: "#5865f2", test: "#7c5cff"
	};

	root.REALLINE = {
		SECTIONS: SECTIONS, DEFAULTS: DEFAULTS, PRESETS: PRESETS, FONTS: FONTS,
		SYSTEM_FONTS: SYSTEM_FONTS, PLATFORM_COLORS: PLATFORM_COLORS,
		withDefaults: function (cfg) {
			var out = {};
			for (var k in DEFAULTS) out[k] = DEFAULTS[k];
			if (cfg && typeof cfg === "object") for (var j in cfg) if (j in DEFAULTS) out[j] = cfg[j];
			return out;
		}
	};
})(window);
