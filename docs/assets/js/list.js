// ═════════════════════════════════════════════
// Reading a pasted list, and writing it out. Nothing in this part touches the page.
//
// Each line can hold a name, a location and anything else, separated by tabs (Excel), commas,
// semicolons or spaces. What a number is comes from the number itself, not from the commas:
//   7 digits is a northing, 6 digits an easting, and anything up to 180 a latitude or longitude.
// What one line can't settle (is that 13 a zone or a row number?), the whole list usually does.
// What the list can't settle is pointed out, never guessed.
// ═════════════════════════════════════════════
const List = (function () {
	// The same thing between every part, so a hole number in front isn't taken for the LSD
	const LAND = /(?<![A-Z0-9.-])(?:(?:\d{1,2}|[NS][EW])(-| |\t)\d{1,2}\1\d{1,3}\1|\d{1,2}(-| |\t)\d{1,3}\2)\d{1,2}[-\s]*[WE]\s*-?\s*\d(?!\d)/;
	const UWI = /\b1[A-Z0-9]{2}\/(?:\d{2}-)\d{2}-\d{3}-\d{2}W\d(?:\/[A-Z0-9]{1,2})?|\b1[A-Z0-9]{2}\d{9}W\d[A-Z0-9]{2}\b/;
	const ANGLE = /(?:\b[NSEW]\s*)?-?\d{1,3}(?:\.\d+)?\s*°(?:\s*\d{1,2}(?:\.\d+)?\s*')?(?:\s*\d{1,2}(?:\.\d+)?\s*")?(?:\s*[NSEW]\b)?|-?\b\d{1,3}\.\d+\s*[NSEW]\b|\b[NSEW]\s*\d{1,3}\.\d+/g;
	const NUMBER = /^[+-]?\d+(?:\.\d+)?$/;

	// What a heading says its column is
	const HEADINGS = [
		['easting', /^(utm[ _]?)?(e|x|east|easting)([ _]?(utm|m|\(?nad[ _]?(?:27|83)\)?|coord\w*|\(m\)))*$/],
		['northing', /^(utm[ _]?)?(n|y|north|northing)([ _]?(utm|m|\(?nad[ _]?(?:27|83)\)?|coord\w*|\(m\)))*$/],
		['lat', /^lat(itude)?\b/],
		['lon', /^(lon|long|longitude|lng)\b/],
		['zone', /^(utm[ _]?)?zone$/],
		['lsd', /^(lsd|ls|quarter|qtr)$/],
		['section', /^(sec|section)$/],
		['township', /^(twp|tp|township)$/],
		['range', /^(rge|rg|range)$/],
		['meridian', /^(mer|meridian|m)$/],
		['name', /^(name|id|hole|hole ?id|drill ?hole|ddh|bhid|collar|site|station|sample|well|label|point)\b/],
	];

	const tidy = s => s.replace(/[–—−]/g, '-').replace(/[’′‘]/g, "'").replace(/[”″“]|''/g, '"').replace(/\u00a0/g, ' ').replace(/º/g, '°');
	// 5,588,240 and 527,060 are one number each
	const joinThousands = s => s.replace(/(^|[^\d.])(\d),(\d{3}),(\d{3})(?!\d)/g, '$1$2$3$4').replace(/(^|[^\d.])(\d{3}),(\d{3})(?!\d)/g, '$1$2$3');

	function cellsOf(line) {
		const unquote = c => /^".*"$/.test(c.trim()) ? c.trim().slice(1, -1).replace(/""/g, '"') : c.trim();
		if (line.includes('\t')) return line.split('\t').map(c => joinThousands(unquote(c)));
		if (line.includes(';')) return line.split(';').map(c => joinThousands(unquote(c)));
		return (joinThousands(line).match(/(?:^|,)(?:\s*"(?:[^"]|"")*"\s*(?=,|$)|[^,]*)/g) || []).map(c => unquote(c.replace(/^,/, '')));
	}

	function headingsOf(cells) {
		const roles = {};
		cells.forEach((cell, i) => {
			const found = HEADINGS.find(([, words]) => words.test(cell.toLowerCase().trim()));
			if (found && !(found[0] in roles)) roles[found[0]] = i;
		});
		const whole = (...names) => names.every(n => n in roles);
		return whole('easting', 'northing') || whole('lat', 'lon') || whole('section', 'township', 'range') ? roles : null;
	}

	// ── One line ─────────────────────────────────

	// What's left of a line once the location is taken out: its name (a plain number only if it comes first, so an elevation isn't one)
	const nameFrom = cells => (cells.map(c => c.trim()).find(c => c && !NUMBER.test(c)) || (cells[0] || '').trim()).replace(/^[-:\s]+|[-:\s]+$/g, '');

	function readByHeadings(cells, roles) {
		const at = role => role in roles ? (cells[roles[role]] || '').trim() : '';
		const row = { name: at('name') };
		if ('section' in roles) {
			const meridian = at('meridian').replace(/\D/g, ''), range = at('range').replace(/\s/g, '');
			const text = [at('lsd'), at('section'), at('township'), /W/i.test(range) ? range : `${range}W${meridian}`].filter(Boolean).join('-');
			return { ...row, land: text };
		}
		const [a, b] = 'easting' in roles ? [at('easting'), at('northing')] : [at('lat'), at('lon')];
		if (!a && !b) return { ...row, error: 'No location on this line.' };
		if (!NUMBER.test(a) || !NUMBER.test(b)) return 'lat' in roles && a && b ? { ...row, angles: [a, b] } : { ...row, error: "Can't read these numbers." };
		// Columns called X and Y can hold either kind
		if ('easting' in roles && Math.abs(a) <= 180 && Math.abs(b) <= 90) return { ...row, pair: [+b, +a], known: true };
		return 'easting' in roles ? { ...row, utm: [+a, +b], zone: at('zone') } : { ...row, pair: [+a, +b], known: true };
	}

	function readFreely(cells) {
		if (/\b(SEC|TWP|RGE)\b/i.test(cells.join(' '))) cells = cells.map(c => c.replace(/\b(LSD|LS|SEC|TWP|TP|RGE|RG)\b\.?/gi, ' ').replace(/\s+/g, ' ').trim());
		cells = cells.map(c => c.replace(/\b(?:[EN]\s?)?(\d{6,7}(?:\.\d+)?)\s*(?:m\s*[EN]?|[EN])\b/gi, '$1'));  // 527060mE is 527060
		const line = cells.join('\t').toUpperCase();
		const without = (...pieces) => {
			let rest = cells.join('\t');
			for (const p of pieces) { const i = rest.toUpperCase().indexOf(p); rest = rest.slice(0, i) + '\t' + rest.slice(i + p.length); }
			return rest.split('\t');
		};

		const land = line.match(UWI) || line.match(LAND);
		if (land) return { name: nameFrom(without(land[0])), land: land[0].replace(/\s+/g, ' ') };

		const angles = line.match(ANGLE) || [];
		if (angles.length === 2) return { name: nameFrom(without(...angles)), angles: angles.map(a => a.trim()) };

		// Words and numbers, remembering which cell each was in
		const words = cells.flatMap((c, cell) => c.split(/\s+/).filter(Boolean).map(text => ({ text, cell })));
		const value = w => w && NUMBER.test(w.text) ? +w.text : NaN;
		const nameWithout = used => nameFrom(cells.map((c, cell) => words.filter(w => w.cell === cell && !used.includes(w)).map(w => w.text).join(' ')));
		const isEasting = v => v >= 100000 && v < 1000000, isNorthing = v => v >= 1000000 && v < 10000000;

		for (let i = 0; i + 1 < words.length; i++) {
			const a = value(words[i]), b = value(words[i + 1]);
			if (!(isEasting(a) && isNorthing(b)) && !(isNorthing(a) && isEasting(b))) continue;
			const row = { utm: isEasting(a) ? [a, b] : [b, a] };
			let used = [words[i], words[i + 1]];
			// The zone, before or after: 13U is certain; a plain 13 is checked against the rest of the list
			for (const [w, side] of [[words[i - 1], -1], [words[i + 2], 1]]) {
				if (!w || row.zone) continue;
				const before = words[i - 2], label = before && /^(ZONE|UTM|NAD ?83|Z)$/i.test(before.text);
				const inName = side < 0 && before && before.cell === w.cell && !label;
				if (/^\d{1,2}[C-HJ-NP-X]$/i.test(w.text) || (label && side < 0 && /^\d{1,2}$/.test(w.text))) {
					row.zone = w.text;
					used = [...used, w, ...(label && side < 0 ? [before] : [])];
				} else if (/^\d{1,2}$/.test(w.text) && !inName) {
					row.maybe = row.maybe || { side, zone: +w.text, name: nameWithout([...used, w]) };
				}
			}
			row.name = nameWithout(used);
			return row;
		}

		const small = i => Math.abs(value(words[i])) <= 180;
		const exact = i => small(i) && /\.\d{3,}$/.test(words[i].text);
		const numbers = words.filter(w => !isNaN(value(w))).length;
		for (const good of [exact, small]) {
			if (good === small && numbers !== 2) break;
			for (let i = 0; i + 1 < words.length; i++) {
				if (good(i) && good(i + 1)) return { name: nameWithout([words[i], words[i + 1]]), pair: [value(words[i]), value(words[i + 1])] };
			}
		}
		return { name: nameFrom(cells.filter(c => !NUMBER.test(c))), error: /(^|\t)\s*-?\d{1,3}\t\d{4,}\t\s*-?\d{1,3}\t\d{4,}/.test(cells.join('\t')) ? 'Use a point for decimals, not a comma.' : "Can't find a location on this line." };
	}

	// ── The whole list ───────────────────────────

	const inCanada = p => p.lat > 41 && p.lat < 84 && p.lon > -142 && p.lon < -52;

	// isNAD27 is what to take the list as, unless a heading or a line says otherwise
	function read(text, zoneForAll, isNAD27 = false) {
		const lines = tidy(text).split(/\r?\n/).map((line, i) => ({ line, number: i + 1 })).filter(l => l.line.trim());
		if (!lines.length) return { rows: [], needsZone: 0 };
		const roles = headingsOf(cellsOf(lines[0].line));
		if (roles) {
			const headings = cellsOf(lines.shift().line), said = Geo.datumIn(headings['easting' in roles ? roles.easting : roles.lat] || '') || Geo.datumIn(headings.join(' '));
			if (said) isNAD27 = said === '27';
		}
		const rows = lines.map(({ line, number }) => {
			const said = Geo.datumIn(line), cells = cellsOf(line).map(c => c.replace(/\(?\bNAD[\s_-]?(19)?(27|83)(?!\d)\)?/gi, ' ').trim());
			return { isNAD27: said ? said === '27' : isNAD27, number, text: line.trim().replace(/\t+/g, '  '), ...(roles ? readByHeadings(cells, roles) : readFreely(cells)) };
		});

		// A plain number beside the easting is the zone if it stays the same down the list, not if it counts up
		const maybes = rows.filter(r => r.maybe && !r.zone);
		for (const side of [-1, 1]) {
			const those = maybes.filter(r => r.maybe.side === side), different = new Set(those.map(r => r.maybe.zone));
			const steady = different.size === 1 || (those.length >= 4 && different.size <= 3 && different.size <= those.length / 2);
			if (steady && [...different].every(z => z >= 7 && z <= 22)) those.forEach(r => { r.zone = String(r.maybe.zone); r.name = r.maybe.name; });
		}

		// Latitude or longitude first? Over 90 has to be a longitude, and one such line answers for them all
		const pairs = rows.filter(r => r.pair && !r.known);
		const first = pairs.some(r => Math.abs(r.pair[0]) > 90), second = pairs.some(r => Math.abs(r.pair[1]) > 90);
		const longitudeFirst = first !== second ? first : !first && pairs.length > 0 && pairs.every(r => r.pair[0] < 0 && r.pair[1] > 0);

		let needsZone = 0;
		for (const r of rows) {
			if (r.error) continue;
			try {
				if (r.land) {
					const asked = Geo.parse(r.land);
					if (!asked.land) throw new Error("Can't read this land location.");
					r.land = asked.land;
					r.point = Geo.calculate(r.land);
				} else if (r.angles) {
					const asked = Geo.parse(r.angles.join(', '));
					r.point = asked.point;
					r.west = asked.guessed;
				} else if (r.pair) {
					let [lat, lon] = r.pair;
					if (!r.known && (Math.abs(lat) > 90 || (longitudeFirst && Math.abs(lon) <= 90))) [lat, lon] = [lon, lat];
					if (Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error('Latitude goes up to 90 and longitude up to 180.');
					if (lat > 41 && lat < 84 && lon > 52 && lon < 142) { lon = -lon; r.west = true; }
					r.point = { lat, lon };
				} else {
					const [easting, northing] = r.utm;
					const zone = (r.zone || '').toUpperCase().match(/^(\d{1,2})\s*([C-HJ-NP-X])?$/);
					if (r.zone && !zone) throw new Error("Can't read the UTM zone.");
					if (!zone) needsZone++;
					if (!zone && !zoneForAll) throw new Error('Needs a UTM zone.');
					r.utmZone = zone ? +zone[1] : zoneForAll;
					if (r.utmZone < 1 || r.utmZone > 60) throw new Error('UTM zones go from 1 to 60.');
					if (!(easting >= 100000 && easting < 1000000 && northing >= 0 && northing <= 10000000)) throw new Error("That easting or northing doesn't look right.");
					r.point = Geo.fromUTM(r.utmZone, easting, northing, zone && zone[2] ? zone[2] < 'N' : false, r.isNAD27);
				}
				if (r.isNAD27 && !r.land) r.point = Geo.fromNAD27(r.point);
			} catch (e) {
				r.error = e.message;
				delete r.point;
			}
		}
		for (const r of rows) if (r.point) finish(r);
		return { rows, needsZone };
	}

	// Everything the table shows about a point
	function finish(r) {
		const { lat, lon } = r.point, u = Geo.toUTM(lat, lon, r.utmZone);
		r.lsd = Geo.format(r.land || Geo.calculateLSD(lat, lon));
		r.lat = lat.toFixed(6);
		r.lon = lon.toFixed(6);
		r.zoneOut = `${u.zone}${u.band}`;
		r.easting = String(Math.round(u.easting));
		r.northing = String(Math.round(u.northing));
		r.note = [!inCanada(r.point) ? 'Outside Canada. Check it.' : r.west ? 'No minus sign or W, so read as west.' : '', r.isNAD27 && !r.land ? 'Changed from NAD27 to NAD83.' : ''].filter(Boolean).join(' ');
	}

	// ── Writing it out ───────────────────────────

	const COLUMNS = [['Name', 'name'], ['LSD', 'lsd'], ['Latitude', 'lat'], ['Longitude', 'lon'], ['Zone', 'zoneOut'], ['Easting', 'easting'], ['Northing', 'northing'], ['Note', 'note']];
	const cell = (r, key) => key === 'note' ? r.error ? `${r.error} (${r.text})` : r.note : r[key] || '';
	const safe = s => /^[=+@]/.test(s) ? "'" + s : s;  // so Excel never runs a name as a formula
	const table = rows => [COLUMNS.map(c => c[0]), ...rows.map(r => COLUMNS.map(([, key]) => safe(cell(r, key))))];
	const toTabs = rows => table(rows).map(line => line.map(c => c.replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');
	const toCSV = rows => '\ufeff' + table(rows).map(line => line.map(c => /[",\r\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c).join(',')).join('\r\n') + '\r\n';

	const xml = s => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
	const label = r => xml(r.name || r.lsd || `Line ${r.number}`);
	const about = r => xml([r.lsd, `${r.zoneOut} ${r.easting} ${r.northing}`].filter(Boolean).join(', '));
	const toKML = rows => `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Locations</name>\n${rows.filter(r => r.point).map(r => `<Placemark><name>${label(r)}</name><description>${about(r)}</description><Point><coordinates>${r.lon},${r.lat}</coordinates></Point></Placemark>`).join('\n')}\n</Document></kml>\n`;
	const toGPX = rows => `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="raiwet.ca" xmlns="http://www.topografix.com/GPX/1/1">\n${rows.filter(r => r.point).map(r => `<wpt lat="${r.lat}" lon="${r.lon}"><name>${label(r)}</name><desc>${about(r)}</desc></wpt>`).join('\n')}\n</gpx>\n`;

	return { read, finish, COLUMNS, toTabs, toCSV, toKML, toGPX };
})();
