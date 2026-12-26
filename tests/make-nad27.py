#!/usr/bin/env python3
"""Makes docs/assets/js/nad27.js from Natural Resources Canada's NTv2 grid, the official NAD27 to NAD83 shifts.
It hasn't changed since 1995, so this shouldn't need running again.

    curl -LO https://raw.githubusercontent.com/OSGeo/PROJ-data/master/ca_nrc/ca_nrc_ntv2_0.tif
    pip install pyproj numpy
    python3 make-nad27.py . > ../docs/assets/js/nad27.js      (. is the folder the grid is in)
"""
import sys
import numpy as np
from pyproj import Transformer, datadir

datadir.append_data_dir(sys.argv[1])
official = Transformer.from_pipeline('+proj=pipeline +step +proj=unitconvert +xy_in=deg +xy_out=rad +step +proj=hgridshift +grids=ca_nrc_ntv2_0.tif +step +proj=unitconvert +xy_in=rad +xy_out=deg')

def patch(west, south, columns, rows, per_degree):
    lon, lat = np.meshgrid(west + np.arange(columns) / per_degree, south + np.arange(rows) / per_degree)
    x, y = official.transform(lon, lat)
    # A shift of nothing at all, or no answer, is off the edge of the grid
    known = np.isfinite(x) & np.isfinite(y) & (np.abs(x - lon) + np.abs(y - lat) > 1e-12)
    def packed(shift):  # hundredths of a second; each row as differences from the point before. Empty is off the grid
        lines = []
        for row, there in zip(np.round(np.where(known, shift, 0) * 360000).astype(int), known):
            before, line = 0, []
            for value, is_known in zip(row, there):
                line.append(str(value - before) if is_known else '')
                before = value if is_known else before
            lines.append(','.join(line))
        return ';'.join(lines)
    return f"{{ west: {west}, south: {south}, perDegree: {per_degree},\n\t\t\tnorth: '{packed(y - lat)}',\n\t\t\teast: '{packed(x - lon)}' }}"

print(f"""// NAD27 to NAD83. Made by tests/make-nad27.py from Natural Resources Canada's NTv2 grid: don't edit it by hand.
// Contains information licensed under the Open Government Licence - Canada.
//   toNAD83({{ lat, lon }})   the same spot in NAD83, or null where the grid doesn't reach
// Every 5 minutes over Saskatchewan (within about a metre of the official answer), and every half degree over the rest
// of Canada (usually within a metre or so, but over 30 m off in a few spots in the north).
const NAD27 = (function () {{
	const PATCHES = [
		{patch(-110.25, 48.75, 117, 139, 12)},
		{patch(-142, 41, 181, 87, 2)},
	];
	function unpack(text) {{
		return text.split(';').map(line => {{
			let value = 0;
			return line.split(',').map(step => step === '' ? null : (value += Number(step)));
		}});
	}}
	function shift(patch, table, lat, lon) {{  // between the four nearest points
		const x = (lon - patch.west) * patch.perDegree, y = (lat - patch.south) * patch.perDegree, i = Math.floor(x), j = Math.floor(y), across = x - i, up = y - j;
		const corners = [table[j]?.[i], table[j]?.[i + 1], table[j + 1]?.[i], table[j + 1]?.[i + 1]];
		if (corners.some(corner => corner === null || corner === undefined)) return null;
		const [a, b, c, d] = corners;
		return ((a * (1 - across) + b * across) * (1 - up) + (c * (1 - across) + d * across) * up) / 360000;
	}}
	function toNAD83({{ lat, lon }}) {{
		for (const patch of PATCHES) {{
			patch.tables ??= [unpack(patch.north), unpack(patch.east)];
			const [north, east] = patch.tables.map(table => shift(patch, table, lat, lon));
			if (north !== null && east !== null) return {{ lat: lat + north, lon: lon + east }};
		}}
		return null;
	}}
	return {{ toNAD83 }};
}})();""")
