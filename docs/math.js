// ═════════════════════════════════════════════
// The math. Nothing in this part touches the page.
// ═════════════════════════════════════════════
const Geo = (function () {
	const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
	const A = 6378137, F = 1 / 298.257222101, E2 = F * (2 - F);

	// ── UTM (Krüger series, good to well under a millimetre in a zone) ──

	const n = F / (2 - F), R = A / (1 + n) * (1 + n ** 2 / 4 + n ** 4 / 64);
	const alpha = [n / 2 - 2 * n ** 2 / 3 + 5 * n ** 3 / 16 + 41 * n ** 4 / 180, 13 * n ** 2 / 48 - 3 * n ** 3 / 5 + 557 * n ** 4 / 1440, 61 * n ** 3 / 240 - 103 * n ** 4 / 140, 49561 * n ** 4 / 161280];
	const beta = [n / 2 - 2 * n ** 2 / 3 + 37 * n ** 3 / 96 - n ** 4 / 360, n ** 2 / 48 + n ** 3 / 15 - 437 * n ** 4 / 1440, 17 * n ** 3 / 480 - 37 * n ** 4 / 840, 4397 * n ** 4 / 161280];
	const K0 = 0.9996, e = Math.sqrt(E2);
	const BANDS = 'CDEFGHJKLMNPQRSTUVWXX';
	const midLon = zone => zone * 6 - 183;

	function zoneFor(lat, lon) {
		if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) return 32;  // Norway
		if (lat >= 72 && lon >= 0 && lon < 42) return lon < 9 ? 31 : lon < 21 ? 33 : lon < 33 ? 35 : 37;  // Svalbard
		return Math.min(60, Math.floor((lon + 180) / 6) + 1);
	}

	function toUTM(lat, lon, zone) {
		zone = zone || zoneFor(lat, lon);
		const f = rad(lat), l = rad(((lon - midLon(zone) + 540) % 360) - 180);
		const t = Math.sinh(Math.atanh(Math.sin(f)) - e * Math.atanh(e * Math.sin(f)));
		const xi = Math.atan2(t, Math.cos(l)), eta = Math.asinh(Math.sin(l) / Math.hypot(t, Math.cos(l)));
		let x = eta, y = xi;
		alpha.forEach((a, i) => {
			const k = 2 * (i + 1);
			x += a * Math.cos(k * xi) * Math.sinh(k * eta);
			y += a * Math.sin(k * xi) * Math.cosh(k * eta);
		});
		const band = lat < -80 || lat > 84 ? '' : BANDS[Math.floor((lat + 80) / 8)];
		return { zone, band, easting: 500000 + K0 * R * x, northing: K0 * R * y + (lat < 0 ? 10000000 : 0) };
	}

	function fromUTM(zone, easting, northing, south) {
		const xi = (northing - (south ? 10000000 : 0)) / (K0 * R), eta = (easting - 500000) / (K0 * R);
		let x = eta, y = xi;
		beta.forEach((b, i) => {
			const k = 2 * (i + 1);
			x -= b * Math.cos(k * xi) * Math.sinh(k * eta);
			y -= b * Math.sin(k * xi) * Math.cosh(k * eta);
		});
		const t0 = Math.sin(y) / Math.hypot(Math.sinh(x), Math.cos(y));
		let t = t0;
		for (let i = 0; i < 6; i++) {
			const s = Math.sinh(e * Math.atanh(e * t / Math.hypot(1, t)));
			const ti = t * Math.hypot(1, s) - s * Math.hypot(1, t);
			t += (t0 - ti) / Math.hypot(1, ti) * (1 + (1 - E2) * t * t) / ((1 - E2) * Math.hypot(1, t));
		}
		return { lat: deg(Math.atan(t)), lon: midLon(zone) + deg(Math.atan2(Math.sinh(x), Math.cos(y))) };
	}

	// ── The land survey grid, calculated ─────────
	//
	// Distances are in chains (20.1168 m), as the surveyors measured them. A
	// section is 80 × 80. Townships count north from the 49th parallel, ranges
	// count west from a meridian.
	//
	// Usual system: a 1-chain road allowance beside every section going west,
	// and after every second section going north.
	// First system (1871 to 1879): 1.5 chains around every section.

	const CHAIN = 20.1168;
	const MERIDIANS = [null, -(97 + 27 / 60 + 28.41 / 3600), -102, -106, -110, -114, -118];
	// The surveyed meridians aren't exactly where they were meant to be. These
	// are the metres east and north to take off a calculated position.
	const SHIFT = [null, [320, -290], [440, 157], [259, 170], [351, 95], [121, 46], [47, 55]];

	// Townships laid out under the first system
	function isFirst(m, r, t) {
		if (m === 1) return t <= 26 || (t <= 30 && r >= 29);
		if (m === 2) return (t >= 19 && t <= 26 && r <= 12) || (t >= 27 && t <= 30 && r <= 16)
			|| (t === 44 && r === 21) || (t === 45 && (r === 21 || r === 22 || (r >= 26 && r <= 28)))
			|| (t === 46 && r >= 25 && r <= 28) || (t === 47 && r >= 24 && r <= 28) || (t === 48 && r >= 24 && r <= 26);
		return false;
	}

	const Mr = f => A * (1 - E2) / (1 - E2 * Math.sin(f) ** 2) ** 1.5;  // metres per radian, north
	const Pr = f => A / Math.sqrt(1 - E2 * Math.sin(f) ** 2) * Math.cos(f);  // metres per radian, east
	const F0 = rad(49);
	function northOf49(metres) {
		let f = F0 + metres / 6370000;
		for (let i = 0; i < 5; i++) f = F0 + metres / ((Mr(F0) + 4 * Mr((F0 + f) / 2) + Mr(f)) / 6);
		return f;
	}

	// Sections snake: 1 is in the southeast corner, 6 southwest, 7 above 6…
	function sectionCell(s) {
		const row = Math.floor((s - 1) / 6), i = (s - 1) % 6;
		return { row, col: row % 2 ? i : 5 - i };  // col counts from the west
	}
	const sectionAt = (row, col) => row * 6 + (row % 2 ? col : 5 - col) + 1;
	// LSDs snake the same way, 4 × 4
	function lsdCell(l) {
		const row = Math.floor((l - 1) / 4), i = (l - 1) % 4;
		return { row, col: row % 2 ? i : 3 - i };
	}
	const lsdAt = (row, col) => row * 4 + (row % 2 ? col : 3 - col) + 1;

	const QUARTERS = { SE: [1, 2, 7, 8], SW: [3, 4, 5, 6], NW: [11, 12, 13, 14], NE: [9, 10, 15, 16] };
	const quarterOf = l => Object.keys(QUARTERS).find(q => QUARTERS[q].includes(l));

	// Which LSDs a description covers, and its centre inside the section (0 to 1, from the southwest)
	function partOf(d) {
		const lsds = d.lsd ? [d.lsd] : d.quarter ? QUARTERS[d.quarter] : Array.from({ length: 16 }, (_, i) => i + 1);
		const cells = lsds.map(lsdCell), mean = key => cells.reduce((a, c) => a + c[key] + 0.5, 0) / cells.length / 4;
		return { lsds, u: mean('col'), v: mean('row') };
	}

	function sectionCentre(m, r, t, s) {
		const first = isFirst(m, r, t), { row, col } = sectionCell(s);
		const high = first ? 489 : 483, wide = first ? 489 : 486, step = first ? 81.5 : 81;
		const north = (t - 1) * high + (first ? row * 81.5 : row * 80 + Math.floor((row + 1) / 2)) + 40;
		const west = (r - 1) * wide + (5 - col) * step + 40;
		// Widths are measured on the nearest base line, one every four townships
		const base = northOf49(Math.floor((t + 1) / 4) * 4 * high * CHAIN);
		const f = northOf49(north * CHAIN), [dx, dy] = SHIFT[m];
		return { lat: deg(f - dy / Mr(f)), lon: MERIDIANS[m] - deg(west * CHAIN / Pr(base)) - deg(dx / Pr(f)) };
	}

	function calculate(d) {
		const c = sectionCentre(d.meridian, d.range, d.township, d.section), p = partOf(d), f = rad(c.lat);
		return {
			lat: c.lat + deg((p.v - 0.5) * 80 * CHAIN / Mr(f)),
			lon: c.lon + deg((p.u - 0.5) * 80 * CHAIN / Pr(f)),
		};
	}

	// The calculated LSD that holds a point, or null outside the grid
	function calculateLSD(lat, lon) {
		if (lat < 48.99 || lat > 60.01 || lon > -97.45 || lon < -122) return null;
		const f = rad(lat), north = (lat - 49) * 111250 / CHAIN;
		let m = 1;
		while (m < 6 && lon < MERIDIANS[m + 1] - deg(SHIFT[m + 1][0] / Pr(f))) m++;
		const west = rad(MERIDIANS[m] - lon) * Pr(f) / CHAIN;
		let best = null;
		for (const high of [483, 489]) {
			const t0 = Math.floor(north / high) + 1, r0 = Math.floor(west / 486) + 1;
			for (let t = Math.max(1, t0 - 1); t <= Math.min(126, t0 + 1); t++) {
				for (let r = Math.max(1, r0 - 1); r <= Math.min(34, r0 + 1); r++) {
					if (isFirst(m, r, t) !== (high === 489)) continue;
					for (let s = 1; s <= 36; s++) {
						const c = sectionCentre(m, r, t, s);
						const x = rad(lon - c.lon) * Pr(f), y = rad(lat - c.lat) * Mr(f), far = Math.max(Math.abs(x), Math.abs(y));
						if (!best || far < best.far) best = { far, x, y, s, t, r };
					}
				}
			}
		}
		if (!best || best.far > 1300) return null;
		const cell = v => Math.min(3, Math.max(0, Math.floor(v / (20 * CHAIN) + 2)));
		return { lsd: lsdAt(cell(best.y), cell(best.x)), section: best.s, township: best.t, range: best.r, meridian: m };
	}

	// Other LSDs within so many metres of a point
	function neighbours(lat, lon, metres) {
		const here = format(calculateLSD(lat, lon)), found = new Set(), f = rad(lat);
		for (let i = 0; i < 16; i++) {
			const a = i * Math.PI / 8;
			const d = calculateLSD(lat + deg(metres * Math.sin(a) / Mr(f)), lon + deg(metres * Math.cos(a) / Pr(f)));
			if (d && format(d) !== here) found.add(format(d));
		}
		return [...found];
	}

	// ── A township outline, divided by the survey's rules ──

	// The four corners of an outline: the points furthest to each diagonal
	function cornersOf(ring) {
		const k = Math.cos(rad(ring[0][1]));
		const pick = (sx, sy) => ring.reduce((a, b) => b[0] * k * sx + b[1] * sy > a[0] * k * sx + a[1] * sy ? b : a);
		return { sw: pick(-1, -1), se: pick(1, -1), nw: pick(-1, 1), ne: pick(1, 1) };
	}
	const blend = (c, u, v) => [0, 1].map(i => (1 - v) * ((1 - u) * c.sw[i] + u * c.se[i]) + v * ((1 - u) * c.nw[i] + u * c.ne[i]));

	// Chains from the township's southwest corner to a section's, and the township's size
	function layout(c, row, col) {
		const high = rad((c.nw[1] + c.ne[1] - c.sw[1] - c.se[1]) / 2) * Mr(rad(c.sw[1])) / CHAIN;
		const first = high > 486;
		return first
			? { x: col * 81.5 + 1.5, y: row * 81.5, wide: 489, high: 489 }
			: { x: col * 81 + 1, y: row * 80 + Math.floor((row + 1) / 2), wide: 486, high: 483 };
	}

	function inTownship(ring, d) {
		const c = cornersOf(ring), { row, col } = sectionCell(d.section), o = layout(c, row, col), p = partOf(d);
		const [lon, lat] = blend(c, (o.x + p.u * 80) / o.wide, (o.y + p.v * 80) / o.high);
		return { lat, lon };
	}

	function fromTownship(ring, lat, lon) {
		const c = cornersOf(ring);
		let u = 0.5, v = 0.5;
		for (let i = 0; i < 20; i++) {
			const [x, y] = blend(c, u, v);
			u += (lon - x) / (c.se[0] - c.sw[0]);
			v += (lat - y) / (c.nw[1] - c.sw[1]);
		}
		let best = null;
		for (let row = 0; row < 6; row++) for (let col = 0; col < 6; col++) {
			const o = layout(c, row, col), x = u * o.wide - o.x - 40, y = v * o.high - o.y - 40, far = Math.max(Math.abs(x), Math.abs(y));
			if (!best || far < best.far) best = { far, x, y, row, col };
		}
		const cell = a => Math.min(3, Math.max(0, Math.floor(a / 20 + 2)));
		return { lsd: lsdAt(cell(best.y), cell(best.x)), section: sectionAt(best.row, best.col) };
	}

	// ── Reading what was typed ───────────────────

	function parse(text) {
		const s = text.trim().toUpperCase().replace(/[–—−]/g, '-').replace(/[’′‘]/g, "'").replace(/[”″“]|''/g, '"');
		if (!s) throw new Error('Type a location first.');
		return parseLand(s) || parseUTM(s) || parseLatLon(s);
	}

	function parseLand(s) {
		let m = s.match(/^1[A-Z0-9]{2}(\d\d)(\d\d)(\d{3})(\d\d)W(\d)[A-Z0-9]{2}$/);  // UWI with no dashes
		if (!m) {
			const body = s.replace(/^1[A-Z0-9]{2}\s*[\/ ]\s*/, '').replace(/\s*\/\s*[A-Z0-9]{1,2}$/, '').replace(/\b(LSD|LS|SEC|TWP|TP|RGE|RG)\b\.?/g, ' ').trim();
			m = body.match(/^(?:(\d{1,2}|[NS][EW])[-\s]+)?(\d{1,2})[-\s]+(\d{1,3})[-\s]+(\d{1,2})[-\s]*([WE])\s*-?\s*(\d)\s*M?$/);
			if (!m) return null;
			if (m[5] === 'E') throw new Error("Land east of the Principal Meridian isn't covered.");
			m.splice(5, 1);
		}
		const d = { section: +m[2], township: +m[3], range: +m[4], meridian: +m[5] };
		if (/^\d/.test(m[1] || '')) d.lsd = +m[1]; else if (m[1]) d.quarter = m[1];
		const check = (v, max, name) => { if (v < 1 || v > max) throw new Error(`${name} has to be from 1 to ${max}.`); };
		if ('lsd' in d) check(d.lsd, 16, 'LSD');
		check(d.section, 36, 'Section');
		check(d.township, 126, 'Township');
		check(d.range, 34, 'Range');
		check(d.meridian, 6, 'Meridian');
		return { land: d };
	}

	function parseUTM(s) {
		const t = s.replace(/\b(UTM|ZONE|NAD ?83|WGS ?84|EASTING|NORTHING)\b/g, ' ').replace(/(\d),(?=\d{3}(\D|$))/g, '$1');
		const big = [...t.matchAll(/(^|[^\d.])([EN])?\s*:?\s*(\d{6,8}(?:\.\d+)?)\s*(?:M\b)?\s*([EN])?(?![A-Z0-9])/g)];
		if (big.length !== 2) return null;
		const zone = t.slice(0, big[0].index + big[0][1].length).match(/(\d{1,2})\s*([C-HJ-NP-X])?/) || t.slice(big[1].index + big[1][0].length).match(/(\d{1,2})\s*([C-HJ-NP-X])?/);
		if (!zone) throw new Error('Add the UTM zone in front, such as 13U.');
		const tag = b => b[2] || b[4], a = big.map(b => +b[3]);
		const swap = tag(big[0]) === 'N' || tag(big[1]) === 'E' || (!tag(big[0]) && !tag(big[1]) && a[0] >= 1000000);
		const [easting, northing] = swap ? [a[1], a[0]] : a, z = +zone[1];
		if (z < 1 || z > 60) throw new Error('UTM zones go from 1 to 60.');
		if (easting < 100000 || easting >= 1000000 || northing > 10000000) throw new Error("That easting or northing doesn't look right.");
		const p = fromUTM(z, easting, northing, zone[2] ? zone[2] < 'N' : false);
		return { point: p, zone: z };
	}

	function parseLatLon(s) {
		const bad = new Error("I can't read that. The Guide shows what works.");
		const letters = s.match(/[NSEW]/g) || [];
		const t = s.replace(/\b(LAT(ITUDE)?|LON(G(ITUDE)?)?)\b:?/g, ' ');
		if (/[^\d\s.,;:+\-°º'"NSEW]/.test(t)) throw bad;
		const marks = t.match(/[NSEW]/g) || [];
		let parts;
		if (marks.length === 2) {
			const front = /^\s*[NSEW]/.test(t);
			parts = front ? t.trim().split(/(?=[NSEW])/) : t.trim().split(/(?<=[NSEW])/).filter(p => /\d/.test(p));
		} else if (marks.length === 0) {
			parts = t.split(/[,;]/).filter(p => /\d/.test(p));
			if (parts.length !== 2) {
				const nums = t.trim().split(/\s+/);
				if (nums.length % 2 || nums.length > 6) throw bad;
				parts = [nums.slice(0, nums.length / 2).join(' '), nums.slice(nums.length / 2).join(' ')];
			}
		} else throw bad;
		if (parts.length !== 2) throw bad;
		let guessed = false;
		const read = p => {
			const nums = (p.match(/\d+(?:\.\d+)?/g) || []).map(Number), mark = (p.match(/[NSEW]/) || [''])[0];
			if (!nums.length || nums.length > 3 || nums.slice(1).some(x => x >= 60)) throw bad;
			const v = nums[0] + (nums[1] || 0) / 60 + (nums[2] || 0) / 3600;
			return { v: /^\s*[NSEW]?\s*-/.test(p) || mark === 'S' || mark === 'W' ? -v : v, mark };
		};
		let [a, b] = parts.map(read);
		if (a.mark === 'E' || a.mark === 'W' || (!a.mark && Math.abs(a.v) > 90)) [a, b] = [b, a];
		// People often leave the minus off Canadian longitudes
		if (!b.mark && a.v > 41 && a.v < 84 && b.v > 52 && b.v < 142) { b.v = -b.v; guessed = true; }
		if (Math.abs(a.v) > 90 || Math.abs(b.v) > 180) throw new Error('Latitude goes up to 90 and longitude up to 180.');
		return { point: { lat: a.v, lon: b.v }, guessed };
	}

	// ── Writing it out ───────────────────────────

	const pad = (v, size) => String(v).padStart(size, '0');
	function format(d) {
		if (!d) return '';
		const part = d.lsd ? pad(d.lsd, 2) + '-' : d.quarter ? d.quarter + '-' : '';
		return `${part}${pad(d.section, 2)}-${pad(d.township, 3)}-${pad(d.range, 2)}W${d.meridian}`;
	}
	function formatDMS(lat, lon) {
		const one = (v, pos, neg) => {
			const tenths = Math.round(Math.abs(v) * 36000);
			return `${Math.floor(tenths / 36000)}°${pad(Math.floor(tenths / 600) % 60, 2)}'${pad((tenths % 600 / 10).toFixed(1), 4)}"${v < 0 ? neg : pos}`;
		};
		return one(lat, 'N', 'S') + ' ' + one(lon, 'E', 'W');
	}

	return { parse, toUTM, fromUTM, calculate, calculateLSD, neighbours, inTownship, fromTownship, partOf, format, formatDMS, quarterOf };
})();
