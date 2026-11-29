// Weatherow tools (build 47): plot a course, the Sheltered water sums, the shared picture, compare, the crew briefing
// page and the cox sheet. Fetched by the page the first time one is wanted. Keep this file beside index.html.
// ── Plot a course (full-screen map) ── tap the start, each bend and the finish; copy the result into a message
function cmToggleEdit() { cmEdit.on = !cmEdit.on; if (cmEdit.on) { cmSt('-f').tip = null; document.getElementById('cmf-sheet').classList.add('open'); } cmEditSync(); renderCourseMap('-f'); }
function cmEditText() {
const p = cmEdit.pts, loc = LOCATIONS[currentLoc];
if (p.length < 2) return 'Tap the map to drop the start, then each bend, then the finish.' + (p.length ? `\n1 Start: ${p[0][0].toFixed(6)}, ${p[0][1].toFixed(6)}` : '');
const legs = p.slice(1).map((q, i) => ({ m: kmBetween(p[i][0], p[i][1], q[0], q[1]) * 1000, b: hrBearing(p[i], q) })), total = legs.reduce((a, l) => a + l.m, 0);
return [`Weatherow course plot · near ${loc.short} · ${p.length} points`,
...p.map((q, i) => `${i + 1} ${i === 0 ? 'Start' : i === p.length - 1 ? 'Finish' : 'Bend'}: ${q[0].toFixed(6)}, ${q[1].toFixed(6)}`),
`Length ${Math.round(total).toLocaleString('en-AU')} m · start to finish ${deg3(hrBearing(p[0], p[p.length - 1]))}`,
`Legs: ${legs.map((l, i) => `${i + 1}–${i + 2} ${Math.round(l.m).toLocaleString('en-AU')} m on ${deg3(l.b)}`).join(' · ')}`].join('\n');
}
function cmEditSync() {
const box = document.getElementById('cmf-edit'), b = document.getElementById('cm-t-edit-f');
if (b) b.setAttribute('aria-pressed', String(cmEdit.on));
box.hidden = !cmEdit.on;
if (!cmEdit.on) return;
box.innerHTML = `<div class="rw-sub">Plot A Course <span class="rw-legend">tap the map: start, each bend, finish</span></div>
<textarea id="cmf-edit-txt" class="cm-edit-txt" readonly rows="${Math.min(16, Math.max(3, cmEdit.pts.length + 5))}">${esc(cmEditText())}</textarea>
<div class="rw-controls"><button type="button" class="rw-btn" onclick="cmEdit.pts.pop();cmEditSync();renderCourseMap('-f')"${cmEdit.pts.length ? '' : ' disabled'}>Undo</button>
<button type="button" class="rw-btn" onclick="cmEdit.pts=[];cmEditSync();renderCourseMap('-f')"${cmEdit.pts.length ? '' : ' disabled'}>Clear</button>
<button type="button" class="rw-btn active" onclick="cmEditCopy()"${cmEdit.pts.length > 1 ? '' : ' disabled'}>Copy</button><span class="rw-legend" id="cmf-edit-msg"></span></div>`;
}
async function cmEditCopy() {
const msg = document.getElementById('cmf-edit-msg'), ta = document.getElementById('cmf-edit-txt');
try { await navigator.clipboard.writeText(cmEditText()); msg.textContent = 'Copied. Paste it into a message.'; }
catch { try { ta.focus(); ta.select(); msg.textContent = document.execCommand('copy') ? 'Copied. Paste it into a message.' : 'Select the text above and copy it.'; } catch { msg.textContent = 'Select the text above and copy it.'; } }
}

// ── Map tiles the page is allowed to read (for the water outline and for pictures) ──
const cmImgCache = new Map();
function cmTileImage(url) {
let p = cmImgCache.get(url);
if (!p) {
p = fetch(url, { mode: 'cors' }).then(r => { if (!r.ok) throw new Error('tile ' + r.status); return r.blob(); })
.then(b => new Promise((ok, bad) => { const im = new Image(), u = URL.createObjectURL(b); im.onload = () => ok(im); im.onerror = () => { URL.revokeObjectURL(u); bad(new Error('tile image')); }; im.src = u; }));
cmImgCache.set(url, p); p.catch(() => cmImgCache.delete(url));
if (cmImgCache.size > 220) cmImgCache.delete(cmImgCache.keys().next().value);
}
return p;
}

// ── Sheltered water (trial) ── an estimate of SHELTER from the wind, never of the water as it is.
// 1. The water's outline is read from the map itself (the blue the map is drawn in), out to the venue's limit lines and
//    2 km beyond. Names, reserve edges and ferry lines drawn over the water are taken out, and the water is carried on
//    under bridges, so the shading can run from one limit line to the other.
// 2. For every patch of water, the wind's run over open water ("fetch") is measured upwind to the first land.
// 3. The land the wind comes off is looked up in a height model (the open Terrain Tiles set, about 65 m between points). Ground standing well above the water takes wind off the water in its lee: full effect within about 8 times
//    its height, fading to nothing by about 30 times, and at most a 60% cut in the wind.
// 4. Sheltered wind × √fetch (the usual fetch-limited growth rule) is then sorted into five grades, more sheltered →
//    more exposed. The grades are relative: no wave height or wind speed is claimed for any spot.
// It cannot see current against wind, boat wash, shallows, moorings, trees or buildings, and it says nothing
// about where a crew may row: the club traffic pattern decides that.
const cmMasks = {};
let cmW = { wkey: '' };
// Kept on the phone (IndexedDB), so the layer appears at once on the next visit and works with no signal: the water and the
// shaded part as one bit a cell, and the bank heights. Kept for 30 days; a change to the course, the limit lines or the
// method (CM_MASK_VER) starts afresh. With no storage (private browsing) it is simply worked out each time.
const CM_MASK_VER = 4, CM_MASK_DAYS = 30;
const cmDB = { p: null,
open() { if (!this.p) this.p = new Promise((ok, bad) => { try { const r = indexedDB.open('weatherow', 1); r.onupgradeneeded = () => r.result.createObjectStore('water'); r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); r.onblocked = () => bad(new Error('blocked')); } catch (e) { bad(e); } }); return this.p; },
get(k) { return this.open().then(db => new Promise(ok => { try { const q = db.transaction('water').objectStore('water').get(k); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); } catch { ok(null); } })).catch(() => null); },
put(k, v) { return this.open().then(db => new Promise(ok => { try { const t = db.transaction('water', 'readwrite'); t.objectStore('water').put(v, k); t.oncomplete = () => ok(true); t.onerror = t.onabort = () => ok(false); } catch { ok(false); } })).catch(() => false); } };
const cmBits = { pack(a) { const o = new Uint8Array(Math.ceil(a.length / 8)); for (let i = 0; i < a.length; i++) if (a[i]) o[i >> 3] |= 1 << (i & 7); return o; },
unpack(b, n) { const o = new Uint8Array(n); for (let i = 0; i < n; i++) o[i] = (b[i >> 3] >> (i & 7)) & 1; return o; } };
function cmMaskSave(mask, elev) { if (!mask.key) return;
if (elev) mask.savedElev = { sp: elev.sp, gw: elev.gw, gh: elev.gh, level: elev.level, points: elev.points, g: elev.g };
cmDB.put(mask.key, { v: CM_MASK_VER, at: mask.at || (mask.at = Date.now()), zm: mask.zm, cell: mask.cell, X0: mask.X0, Y0: mask.Y0, cols: mask.cols, rows: mask.rows, mpp: mask.mpp, fenced: mask.fenced,
wat: cmBits.pack(mask.wat), show: cmBits.pack(mask.show), elev: mask.savedElev || null }); }
// The limit lines (venue.waterLimit) fence the shading in: [{ pts: [[lat, lon]…], ext: metres each end is carried on
// (default 200, so a line drawn bank to bank is sure to reach both), width: metres thick (default 50), closed: a box }].
// Water beyond a line is still counted for the wind's run; it is just not shaded.
function cmWaterMask(loc) {
const k = venueSlug(loc) + '|' + (loc.courseKey || '');
if (!cmMasks[k]) cmMasks[k] = (async () => {
const zm = 13, lim = loc.waterLimit || [], [la, lo] = cmMid(loc), mpp = 156543.03392 * Math.cos(la * Math.PI / 180) / Math.pow(2, zm);
const course = cmPath(loc) || [cmOffset(la, lo, loc.course.bearing || 0, -(loc.course.length || 2000) / 2), cmOffset(la, lo, loc.course.bearing || 0, (loc.course.length || 2000) / 2)];
// Already worked out and kept on this phone? (the key carries the course and the limit lines, so a change to either starts afresh)
let sig = 0; { const t = JSON.stringify([course, lim]); for (let i = 0; i < t.length; i++) sig = (sig * 31 + t.charCodeAt(i)) >>> 0; }
const key = `${k}|${sig.toString(36)}`, kept = await cmDB.get(key);
if (kept && kept.v === CM_MASK_VER && Date.now() - kept.at < CM_MASK_DAYS * 86400000 && kept.wat && kept.show) { try { const nn = kept.cols * kept.rows;
const m = { zm: kept.zm, cell: kept.cell, X0: kept.X0, Y0: kept.Y0, cols: kept.cols, rows: kept.rows, mpp: kept.mpp, fenced: kept.fenced, wat: cmBits.unpack(kept.wat, nn), show: cmBits.unpack(kept.show, nn), key, at: kept.at, kept: true };
if (kept.elev && kept.elev.g) { m.savedElev = kept.elev; m.elev = Promise.resolve({ sp: kept.elev.sp, gw: kept.elev.gw, gh: kept.elev.gh, level: kept.elev.level, points: kept.elev.points, g: new Float32Array(kept.elev.g) }); }
return m; } catch {} }
// The patch of map to read: the course and the limit lines, with room all round for the wind's run over water
const frame = course.concat(...lim.map(l => l.pts)).map(q => cmProject(q[0], q[1], zm)), pad = (lim.length ? 2000 : 3500) / mpp;
const tx0 = Math.floor((Math.min(...frame.map(p => p.x)) - pad) / 256), tx1 = Math.floor((Math.max(...frame.map(p => p.x)) + pad) / 256);
const ty0 = Math.floor((Math.min(...frame.map(p => p.y)) - pad) / 256), ty1 = Math.floor((Math.max(...frame.map(p => p.y)) + pad) / 256);
if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) > 30) throw new Error('area too large');
const cols = (tx1 - tx0 + 1) * 256, rows = (ty1 - ty0 + 1) * 256, X0 = tx0 * 256, Y0 = ty0 * 256, n = cols * rows, jobs = [];
for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) jobs.push(cmTileImage(CM_TILE(zm, tx, ty)).then(im => ({ im, tx, ty })));
const got = await Promise.all(jobs), cv = document.createElement('canvas'); cv.width = cols; cv.height = rows;
const cx = cv.getContext('2d', { willReadFrequently: true });
got.forEach(t => cx.drawImage(t.im, (t.tx - tx0) * 256, (t.ty - ty0) * 256, 256, 256));
const d = cx.getImageData(0, 0, cols, rows).data; // fails if the tiles came without leave to read them
// What each cell of the map is, told by its colour: water; solid land (light, and neither bluish nor a strong road colour:
// streets, blocks, bare ground, sand; or light green: parks, grass, bush, playing fields); or "may be drawn over the water"
// (names, the edges of reserves, ferry and boundary lines, rail: bluish, teal or dark, never a warm road colour).
const W = new Uint8Array(n), U = new Uint8Array(n), S = new Uint8Array(n);
for (let i = 0, p = 0; i < n; i++, p += 4) { const R = d[p], G = d[p + 1], B = d[p + 2];
if (Math.abs(R - 170) < 16 && Math.abs(G - 211) < 16 && Math.abs(B - 223) < 18) W[i] = 1; // the map's water blue
else if ((Math.min(R, G, B) >= 185 && B - R <= 8 && R - B < 52) || (G - R >= 12 && G - B >= 12 && G >= 180 && R >= 165)) S[i] = 1;
else if (R - B < 25) U[i] = 1; }
// Water takes back what is drawn over it, up to three cells in from the water each side…
let wat = W;
for (let turn = 0; turn < 3; turn++) { const src = wat; wat = Uint8Array.from(src);
for (let y = 0, i = 0; y < rows; y++) for (let x = 0; x < cols; x++, i++) { if (src[i] || !U[i]) continue;
const up = y > 0, dn = y < rows - 1, lf = x > 0, rt = x < cols - 1;
if ((lf && src[i - 1]) || (rt && src[i + 1]) || (up && (src[i - cols] || (lf && src[i - cols - 1]) || (rt && src[i - cols + 1]))) || (dn && (src[i + cols] || (lf && src[i + cols - 1]) || (rt && src[i + cols + 1])))) wat[i] = 1; } }
// …and one-cell gaps close (grow the water a cell, then shrink it back)
const pass = (src, grow) => { const out = new Uint8Array(n);
for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) { let hit = false;
for (let j = -1; j <= 1 && !hit; j++) for (let i = -1; i <= 1; i++) { const yy = y + j, xx = x + i, v = yy < 0 || yy >= rows || xx < 0 || xx >= cols ? (grow ? 0 : 1) : src[yy * cols + xx]; if (grow ? v : !v) { hit = true; break; } }
out[y * cols + x] = grow ? (hit ? 1 : 0) : (hit ? 0 : 1); }
return out; };
wat = pass(pass(wat, true), false);
// The separate pieces a set of cells falls into (cells joined edge to edge), and how big each piece is
const st = new Int32Array(n);
const pieces = m => { const lab = new Int32Array(n), size = [0]; let c = 0;
for (let s = 0; s < n; s++) { if (!m[s] || lab[s]) continue; c++; let top = 0, cnt = 0; st[top++] = s; lab[s] = c;
while (top) { const i = st[--top], x = i % cols; cnt++;
if (i >= cols && m[i - cols] && !lab[i - cols]) { lab[i - cols] = c; st[top++] = i - cols; }
if (i < n - cols && m[i + cols] && !lab[i + cols]) { lab[i + cols] = c; st[top++] = i + cols; }
if (x > 0 && m[i - 1] && !lab[i - 1]) { lab[i - 1] = c; st[top++] = i - 1; }
if (x < cols - 1 && m[i + 1] && !lab[i + 1]) { lab[i + 1] = c; st[top++] = i + 1; } }
size.push(cnt); }
return { lab, size }; };
// Bridges: a short run of cells with a sizeable piece of water at each end is water too, when it is not solid land. Between
// two different pieces (a bridge, or a name written right across a narrow river) up to 16 cells (about 260 m) and at most
// 40% solid land; within one piece (something left lying on the water) up to 12 cells and 15%. Looked for along rows,
// columns and both diagonals. Banks, spits, islands and jetties are solid land and stay.
const P = pieces(wat), big = new Uint8Array(n), fill = new Uint8Array(n);
for (let i = 0; i < n; i++) big[i] = wat[i] && P.size[P.lab[i]] >= 150 ? 1 : 0;
const scan = (i0, step, len, kf) => { let prev = -1, sol = 0;
for (let q = 0, i = i0; q < len; q++, i += step) {
if (!big[i]) { if (S[i] && !wat[i]) sol++; continue; }
const L = q - prev - 1;
if (prev >= 0 && L > 0 && L <= 16 * kf) { const same = P.lab[i0 + prev * step] === P.lab[i], f = sol / L;
if (same ? L <= 12 * kf && f <= 0.15 : f <= 0.4) for (let j = prev + 1, c = i0 + j * step; j < q; j++, c += step) fill[c] = 1; }
prev = q; sol = 0; } };
for (let y = 0; y < rows; y++) scan(y * cols, 1, cols, 1);
for (let x = 0; x < cols; x++) scan(x, cols, rows, 1);
for (let k = -(rows - 1); k < cols; k++) { const y0 = Math.max(0, -k), x0 = Math.max(0, k); scan(y0 * cols + x0, cols + 1, Math.min(rows - y0, cols - x0), 0.7072); }
for (let k = 0; k < rows + cols - 1; k++) { const y0 = Math.min(k, rows - 1), x0 = k - y0; scan(y0 * cols + x0, 1 - cols, Math.min(y0 + 1, cols - x0), 0.7072); }
for (let i = 0; i < n; i++) if (fill[i]) wat[i] = 1;
// Specks left standing in the water (under 30 cells, about three quarters of a hectare) go too
{ const inv = new Uint8Array(n); for (let i = 0; i < n; i++) inv[i] = wat[i] ? 0 : 1;
const L0 = pieces(inv); for (let i = 0; i < n; i++) if (inv[i] && L0.size[L0.lab[i]] <= 30) wat[i] = 1; }
// The limit lines, drawn into the grid as fences
const bar = new Uint8Array(n);
lim.forEach(l => {
let P = l.pts.map(q => { const p = cmProject(q[0], q[1], zm); return [p.x - X0, p.y - Y0]; });
if (!l.closed && P.length > 1) { const e = (l.ext == null ? 200 : l.ext) / mpp, on = (a, b) => { const L = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; return [a[0] + (a[0] - b[0]) / L * e, a[1] + (a[1] - b[1]) / L * e]; };
P = [on(P[0], P[1]), ...P, on(P[P.length - 1], P[P.length - 2])]; }
const r = Math.max(1, Math.round((l.width || 50) / 2 / mpp));
for (let s = 1; s < P.length; s++) { const steps = Math.ceil(Math.hypot(P[s][0] - P[s - 1][0], P[s][1] - P[s - 1][1]) * 2) || 1;
for (let q = 0; q <= steps; q++) { const x = Math.round(P[s - 1][0] + (P[s][0] - P[s - 1][0]) * q / steps), y = Math.round(P[s - 1][1] + (P[s][1] - P[s - 1][1]) * q / steps);
for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const xx = x + i, yy = y + j; if (xx >= 0 && xx < cols && yy >= 0 && yy < rows) bar[yy * cols + xx] = 1; } } }
});
// The water to shade: every piece of water the course line itself runs over, as far as the fences. (Taking it from the
// whole line, not one point, matters: the middle of a course can sit on a name or the tip of a point on the map.)
const ok = new Uint8Array(n); for (let i = 0; i < n; i++) ok[i] = wat[i] && !bar[i] ? 1 : 0;
const Q = pieces(ok), hit = new Set(), cp = course.map(q => { const p = cmProject(q[0], q[1], zm); return [p.x - X0, p.y - Y0]; });
for (let s = 1; s < cp.length; s++) { const steps = Math.max(1, Math.floor(Math.hypot(cp[s][0] - cp[s - 1][0], cp[s][1] - cp[s - 1][1])));
for (let q = 0; q <= steps; q++) { const x = Math.round(cp[s - 1][0] + (cp[s][0] - cp[s - 1][0]) * q / steps), y = Math.round(cp[s - 1][1] + (cp[s][1] - cp[s - 1][1]) * q / steps);
if (x >= 0 && x < cols && y >= 0 && y < rows && Q.lab[y * cols + x]) hit.add(Q.lab[y * cols + x]); } }
let keep = [...hit].filter(c => Q.size[c] >= 40);
if (!keep.length && hit.size) keep = [[...hit].reduce((a, b) => Q.size[b] > Q.size[a] ? b : a)];
if (!keep.length) { // the line touches no water on this map: take the water nearest its middle
const mid = cmProject(la, lo, zm), sx = Math.round(mid.x - X0), sy = Math.round(mid.y - Y0); let best = 1e9;
for (let j = -70; j <= 70; j++) for (let i = -70; i <= 70; i++) { const x = sx + i, y = sy + j, dd = i * i + j * j; if (dd < best && x >= 0 && x < cols && y >= 0 && y < rows && ok[y * cols + x]) { best = dd; keep = [Q.lab[y * cols + x]]; } } }
if (!keep.length) throw new Error('no water found at the course'); // never fall back to shading every piece of water on the map
const show = new Uint8Array(n), K = new Set(keep);
for (let i = 0; i < n; i++) if (ok[i] && K.has(Q.lab[i])) show[i] = 1;
const made = { zm, cell: 1, X0, Y0, cols, rows, wat, show, mpp, fenced: lim.length > 0, key };
cmMaskSave(made);
return made;
})();
cmMasks[k].catch(() => { delete cmMasks[k]; });
return cmMasks[k];
}
// Bank heights: read from the open Terrain Tiles set (Mapzen, on AWS Open Data), where a height is packed into each
// pixel's colour: (red × 256 + green + blue ÷ 256) − 32768 metres. A handful of tiles per venue, fetched like the map
// itself and kept by the browser. Nothing is asked of the weather service for this.
const CM_DEM = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
function cmElev(loc, mask) {
if (mask.elevFail && Date.now() - mask.elevFail < 600000) return Promise.reject(new Error('heights not available')); // tried a moment ago: do not keep asking
if (!mask.elev) mask.elev = (async () => {
const zd = 11, f = Math.pow(2, zd - mask.zm), sp = 4, gw = Math.ceil(mask.cols / sp), gh = Math.ceil(mask.rows / sp), g = new Float32Array(gw * gh).fill(NaN);
const tx0 = Math.floor(mask.X0 * f / 256), tx1 = Math.floor(((mask.X0 + mask.cols * mask.cell) * f - 0.01) / 256), ty0 = Math.floor(mask.Y0 * f / 256), ty1 = Math.floor(((mask.Y0 + mask.rows * mask.cell) * f - 0.01) / 256), jobs = [];
for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) jobs.push(cmTileImage(CM_DEM(zd, tx, ty)).then(im => ({ im, tx, ty })));
const got = await Promise.all(jobs), w = (tx1 - tx0 + 1) * 256, h = (ty1 - ty0 + 1) * 256, cv = document.createElement('canvas'); cv.width = w; cv.height = h;
const cx = cv.getContext('2d', { willReadFrequently: true }); cx.imageSmoothingEnabled = false;
got.forEach(t => cx.drawImage(t.im, (t.tx - tx0) * 256, (t.ty - ty0) * 256));
const d = cx.getImageData(0, 0, w, h).data;
const at = (mx, my) => { const px = Math.max(0, Math.min(w - 1, Math.floor((mask.X0 + mx * mask.cell) * f - tx0 * 256))), py = Math.max(0, Math.min(h - 1, Math.floor((mask.Y0 + my * mask.cell) * f - ty0 * 256))), p = (py * w + px) * 4; return d[p] * 256 + d[p + 1] + d[p + 2] / 256 - 32768; };
const lv = []; let points = 0;
for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
const x = Math.min(mask.cols - 1, gx * sp), y = Math.min(mask.rows - 1, gy * sp), i = y * mask.cols + x;
if (mask.show[i]) { if ((gx * 7 + gy * 13) % 11 === 0) lv.push(at(x, y)); continue; } // on the shaded water: a sample of these gives the water's own level
if (mask.wat[i]) continue;
g[gy * gw + gx] = at(x, y); points++;
}
lv.sort((a, b) => a - b);
const level = lv.length ? lv[Math.floor(lv.length / 2)] : 0;
if (!(level > -500 && level < 6000)) throw new Error('heights unreadable'); // the tiles did not decode to sensible heights
const res = { sp, gw, gh, g, level, points };
cmMaskSave(mask, res); // kept with the water, for the next visit
return res;
})();
mask.elev.catch(() => { delete mask.elev; mask.elevFail = Date.now(); });
return mask.elev;
}
function cmWaterField(mask, dir, kmh, elev) {
const { cols, rows, wat, show } = mask, n = cols * rows, mCell = mask.cell * mask.mpp, maxK = Math.ceil(4000 / mCell), U = kmh / 3.6;
// The wind's run is not taken along one line only: it is averaged over a fan 30° either side of the wind, which is how
// fetch is usually worked out and keeps the shading from streaking
const fan = [-30, -20, -10, 0, 10, 20, 30].map(o => { const a = (dir + o) * Math.PI / 180; return [Math.sin(a), -Math.cos(a), Math.cos(o * Math.PI / 180)]; }), fanW = fan.reduce((s, f) => s + f[2], 0);
const fetchM = new Float32Array(n), idx = new Float32Array(n), grade = new Uint8Array(n), shel = new Float32Array(n), bankH = new Float32Array(n), bankD = new Float32Array(n);
for (let y = 0, i = 0; y < rows; y++) for (let x = 0; x < cols; x++, i++) {
if (!show[i]) continue;
let F = 0, k0 = 0, open0 = false;
for (let q = 0; q < fan.length; q++) { const ux = fan[q][0], uy = fan[q][1]; let k = 1, open = false;
for (; k <= maxK; k++) { const xx = Math.round(x + ux * k), yy = Math.round(y + uy * k); if (xx < 0 || xx >= cols || yy < 0 || yy >= rows) { open = true; break; } if (!wat[yy * cols + xx]) break; }
if (open || k > maxK) k = maxK; // open water as far as was looked: counted as fully open
F += k * mCell * fan[q][2]; if (q === 3) { k0 = k; open0 = k >= maxK; } }
F /= fanW; fetchM[i] = open0 ? -F : F; // negative: open water straight upwind as far as was looked
// The bank the wind comes off: the ground over the next 500 m inland, as an angle seen from this patch of water
let bh = 0, bd = 0;
if (elev && !open0) { const ux = fan[3][0], uy = fan[3][1], far = Math.ceil(490 / mCell);
for (let j = 0; j <= far; j += 2) { const xx = Math.round(x + ux * (k0 + j)), yy = Math.round(y + uy * (k0 + j));
if (xx < 0 || xx >= cols || yy < 0 || yy >= rows) break;
const e = elev.g[Math.min(elev.gh - 1, Math.round(yy / elev.sp)) * elev.gw + Math.min(elev.gw - 1, Math.round(xx / elev.sp))];
if (e !== e) continue; // no height asked for there
const h = e - elev.level, dd = (k0 + j) * mCell;
if (h > 2 && h * (bd || 1e9) > bh * dd) { bh = h; bd = dd; } } }
const sh = bd ? Math.max(0, Math.min(1, (bh / bd - 1 / 30) / (1 / 8 - 1 / 30))) : 0; // full shelter within 8 heights, none beyond 30
idx[i] = 0.0511 * U * (1 - 0.6 * sh) * Math.sqrt(F); shel[i] = sh; bankH[i] = bh; bankD[i] = bd;
}
// Smooth the result a little (each patch with its neighbours on the shaded water), so it grades rather than steps
for (let pass = 0; pass < 2; pass++) { const src = Float32Array.from(idx);
for (let y = 1; y < rows - 1; y++) for (let x = 1, i = y * cols + 1; x < cols - 1; x++, i++) { if (!show[i]) continue; let s = 0, c = 0;
for (let j = -cols; j <= cols; j += cols) for (let q = -1; q <= 1; q++) { const v = i + j + q; if (show[v]) { s += src[v]; c++; } }
idx[i] = s / c; } }
// The picture: only the box the shaded water sits in, at twice the grid. Colours are carried two cells past the water's
// edge and everything is enlarged smoothly; the edge is then cut where the smoothed outline is half covered, so it runs
// in clean diagonals and curves instead of steps.
let bx0 = cols, by0 = rows, bx1 = -1, by1 = -1;
for (let y = 0, i = 0; y < rows; y++) for (let x = 0; x < cols; x++, i++) if (show[i]) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
if (bx1 < 0) { bx0 = by0 = 0; bx1 = by1 = 0; }
const bx = Math.max(0, bx0 - 3), by = Math.max(0, by0 - 3), bw = Math.min(cols, bx1 + 4) - bx, bh = Math.min(rows, by1 + 4) - by, SC = 2;
const colC = document.createElement('canvas'), covC = document.createElement('canvas'); colC.width = covC.width = bw; colC.height = covC.height = bh;
const colX = colC.getContext('2d'), covX = covC.getContext('2d'), colI = colX.createImageData(bw, bh), covI = covX.createImageData(bw, bh), q = colI.data, cq = covI.data;
for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const i = (y + by) * cols + x + bx, p = (y * bw + x) * 4; if (!show[i]) continue; const v = idx[i], c = cmRamp(cmRampT(v));
grade[i] = v < 3 ? 0 : v < 7 ? 1 : v < 12 ? 2 : v < 20 ? 3 : 4; q[p] = c[0]; q[p + 1] = c[1]; q[p + 2] = c[2]; q[p + 3] = 255; cq[p] = cq[p + 1] = cq[p + 2] = cq[p + 3] = 255; }
for (let turn = 0; turn < 2; turn++) { const src = Uint8ClampedArray.from(q); // colour spreads to the cells beside the water
for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const p = (y * bw + x) * 4; if (src[p + 3]) continue; let r = 0, g = 0, b = 0, c = 0;
for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const xx = x + i, yy = y + j; if (xx < 0 || yy < 0 || xx >= bw || yy >= bh) continue; const s = (yy * bw + xx) * 4; if (src[s + 3]) { r += src[s]; g += src[s + 1]; b += src[s + 2]; c++; } }
if (c) { q[p] = r / c; q[p + 1] = g / c; q[p + 2] = b / c; q[p + 3] = 255; } } }
colX.putImageData(colI, 0, 0); covX.putImageData(covI, 0, 0);
const cv = document.createElement('canvas'); cv.width = bw * SC; cv.height = bh * SC;
const cx = cv.getContext('2d', { willReadFrequently: true }); cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
cx.drawImage(covC, 0, 0, cv.width, cv.height); const cov = cx.getImageData(0, 0, cv.width, cv.height).data;
cx.clearRect(0, 0, cv.width, cv.height); cx.drawImage(colC, 0, 0, cv.width, cv.height);
const out = cx.getImageData(0, 0, cv.width, cv.height), o = out.data;
for (let p = 0; p < o.length; p += 4) { const a = (cov[p + 3] / 255 - 0.5) * 4 + 0.5; o[p + 3] = o[p + 3] ? Math.round(Math.max(0, Math.min(1, a)) * 225) : 0; }
cx.putImageData(out, 0, 0);
return { canvas: cv, bx, by, bw, bh, fetchM, U, grade, shel, bankH, bankD };
}
// Called while the map is drawn: starts the sums when they are needed, places the shading when they are ready
function cmWaterLayer(sfx, loc, o) {
const cv = document.getElementById('cm-water' + sfx);
if (!cv) return null;
const kmh = Math.round(o.wind.speed / wk(1)), dir = Math.round(o.wind.dir / 5) * 5 % 360, wkey = `${venueSlug(loc)}|${loc.courseKey || ''}|${dir}|${kmh}|${cmPal}`;
if (cmW.wkey !== wkey) {
const me = cmW = { wkey, state: 'working' };
cmWaterMask(loc).then(mask => cmElev(loc, mask).catch(() => null).then(elev => { // without the heights it still works, on open water alone
if (cmW !== me) return; me.mask = mask; me.elev = elev; me.field = cmWaterField(mask, dir, kmh, elev); me.state = 'ready'; cmRedraw(); }),
() => { if (cmW !== me) return; me.state = 'failed'; cmRedraw(); });
}
const w = cmW, ta = -o.theta * Math.PI / 180, f = w.mask ? Math.pow(2, o.z - w.mask.zm) : 1;
if (w.state !== 'ready') cv.hidden = true;
else {
const m = w.mask, F = w.field, left = (m.X0 + F.bx * m.cell) * f - o.ox, top = (m.Y0 + F.by * m.cell) * f - o.oy;
if (cv.dataset.k !== wkey) { cv.width = F.canvas.width; cv.height = F.canvas.height; cv.getContext('2d').drawImage(F.canvas, 0, 0); cv.dataset.k = wkey; }
cv.style.left = left.toFixed(1) + 'px'; cv.style.top = top.toFixed(1) + 'px'; cv.style.width = (F.bw * m.cell * f).toFixed(1) + 'px'; cv.style.height = (F.bh * m.cell * f).toFixed(1) + 'px';
cv.style.transformOrigin = `${(o.W / 2 - left).toFixed(1)}px ${(o.H / 2 - top).toFixed(1)}px`; cv.style.transform = o.theta ? `rotate(${-o.theta}deg)` : '';
cv.hidden = false;
}
return {
elev: !!w.elev,
lead: 'Sheltered water (trial): an estimate of shelter from the wind, not of the water as it is.',
more: w.state !== 'ready' ? '' : `It is worked out from the map: how far the wind has run over open water${w.elev ? ', and high ground on the bank it comes off' : ''}. It cannot see current against wind, boat wash, shallows or moorings, nor trees and buildings. It does not show where to row: keep to the club traffic pattern. Tap the water to see what a spot is graded on.${w.elev ? ' Bank heights: Terrain Tiles (Mapzen, AWS Open Data).' : ' Bank heights could not be loaded just now, so only open water is counted.'}`,
msg: w.state === 'working' ? 'Sheltered water: working it out…' : w.state === 'failed' ? 'Sheltered water: the map could not be read on this device or connection, so this layer is not available right now.'
: `Sheltered water (trial): an estimate of shelter from the wind, not of the water as it is. It is worked out from the map: how far the wind has run over open water${w.elev ? ', and high ground on the bank it comes off' : ''}. It cannot see current against wind, boat wash, shallows or moorings, nor trees and buildings. It does not show where to row: keep to the club traffic pattern. Tap the water to see what a spot is graded on.${w.elev ? ' Bank heights: Terrain Tiles (Mapzen, AWS Open Data).' : ' Bank heights could not be loaded just now, so only open water is counted.'}`,
at: w.state !== 'ready' ? null : (x, y) => { // a point on the screen → what was worked out there
const m = w.mask, sx = x - o.W / 2, sy = y - o.H / 2, wx = (o.ox + o.W / 2 + sx * Math.cos(ta) + sy * Math.sin(ta)) / f, wy = (o.oy + o.H / 2 - sx * Math.sin(ta) + sy * Math.cos(ta)) / f;
const col = Math.floor((wx - m.X0) / m.cell), row = Math.floor((wy - m.Y0) / m.cell);
if (col < 0 || col >= m.cols || row < 0 || row >= m.rows || !m.show[row * m.cols + col]) return null;
const i = row * m.cols + col, F = w.field.fetchM[i]; return { fetch: Math.abs(F), open: F < 0, grade: w.field.grade[i], shel: w.field.shel[i], bankH: w.field.bankH[i], bankD: w.field.bankD[i] };
}
};
}

// ── Share the map as a picture ── drawn on the phone: the map, the course and layers, and a caption
const cmPic = { blob: null, url: '', name: '' };
function cmPicClose() { document.getElementById('cm-pic').hidden = true; if (cmPic.url) { URL.revokeObjectURL(cmPic.url); cmPic.url = ''; } cmPic.blob = null; }
async function cmPicShare() {
const msg = document.getElementById('cm-pic-msg');
try { await navigator.share({ files: [new File([cmPic.blob], cmPic.name, { type: 'image/png' })], title: 'Weatherow' }); }
catch (e) { if (!e || e.name !== 'AbortError') msg.textContent = 'Sharing isn’t available here. Use Save, or press and hold the picture.'; }
}
async function cmSharePicture(sfx) {
const st = cmSt(sfx), el = id => document.getElementById(id + sfx), map = el('cm-map'), loc = st.loc;
if (!map || !st.view || !loc) return;
const dlg = document.getElementById('cm-pic'), msg = document.getElementById('cm-pic-msg'), pic = document.getElementById('cm-pic-img');
dlg.hidden = false; pic.hidden = true; document.getElementById('cm-pic-btns').hidden = true; msg.textContent = 'Making the picture…';
const wcv = el('cm-water'), shWater = !!(wcv && !wcv.hidden), shLee = !shWater && /More sheltered side/.test((el('cm-legend') || {}).textContent || ''); // a shelter layer is in the picture: it must say what it is
const W = map.clientWidth, H = map.clientHeight, theta = st.view.theta, S = 2, ink = '#0b1726';
const capNote = shWater ? 'Sheltered water (trial): an estimate of shelter from the wind, not of the water as it is. It does not show where to row.' + (cmPal === 'rag' ? ' Green to red is not a go or stop signal.' : '')
: shLee ? 'Sheltered side: read from the wind’s angle to the course only. It does not show where to row.' + (cmPal === 'rag' ? ' Green to red is not a go or stop signal.' : '') : '';
const capLines = []; if (capNote) { const m = document.createElement('canvas').getContext('2d'); m.font = '500 10.5px Barlow, sans-serif'; let ln = '';
capNote.split(' ').forEach(wd => { const t = ln ? ln + ' ' + wd : wd; if (m.measureText(t).width > W - 16 && ln) { capLines.push(ln); ln = wd; } else ln = t; }); if (ln) capLines.push(ln); }
const cap = 46 + (capNote ? 22 + capLines.length * 13 + 4 : 0);
const cv = document.createElement('canvas'); cv.width = W * S; cv.height = (H + cap) * S;
const x = cv.getContext('2d'); x.scale(S, S); x.fillStyle = '#e9ece6'; x.fillRect(0, 0, W, H);
let base = true;
x.save(); x.beginPath(); x.rect(0, 0, W, H); x.clip(); x.translate(W / 2, H / 2); x.rotate(-theta * Math.PI / 180); x.translate(-W / 2, -H / 2);
try {
const tiles = st.tiles || [], imgs = await Promise.all(tiles.map(t => cmTileImage(t.url)));
tiles.forEach((t, i) => x.drawImage(imgs[i], t.x, t.y, t.s + 0.5, t.s + 0.5));
const wc = el('cm-water'); if (wc && !wc.hidden) x.drawImage(wc, parseFloat(wc.style.left), parseFloat(wc.style.top), parseFloat(wc.style.width), parseFloat(wc.style.height));
} catch { base = false; }
x.restore();
const layer = node => new Promise((ok, bad) => { const c = node.cloneNode(true); c.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); c.setAttribute('width', W); c.setAttribute('height', H);
const im = new Image(); im.onload = () => ok(im); im.onerror = () => bad(new Error('layer')); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(c)); });
for (const id of ['cm-svg', 'cm-hud']) { try { x.drawImage(await layer(el(id)), 0, 0, W, H); } catch {} }
x.save(); x.translate(W - 24, 26); x.fillStyle = '#fff'; x.strokeStyle = ink; x.lineWidth = 1; x.beginPath(); x.arc(0, 0, 16, 0, 7); x.fill(); x.stroke(); x.rotate(-theta * Math.PI / 180); // north
x.fillStyle = ink; x.beginPath(); x.moveTo(0, -11); x.lineTo(5, 4); x.lineTo(0, 1); x.lineTo(-5, 4); x.closePath(); x.fill(); x.font = '700 8px Barlow, sans-serif'; x.textAlign = 'center'; x.fillText('N', 0, 13); x.restore();
x.fillStyle = ink; x.fillRect(0, H, W, cap); x.fillStyle = '#fff'; x.textBaseline = 'alphabetic'; x.textAlign = 'left';
const when = new Date().toLocaleString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: loc.tz });
x.font = '700 14px Barlow, sans-serif'; x.fillText(`${loc.short}${loc.courseName ? ' · ' + loc.courseName : ''}`, 8, H + 18, W - 16);
x.font = '500 11px Barlow, sans-serif'; x.fillStyle = '#c6d6ea';
x.fillText(`${when} at the venue · Weatherow · map © OpenStreetMap${isHead(loc) ? ' · provisional course, not for navigation' : ''}`, 8, H + 36, W - 16);
if (capNote) { // the scale, and one plain line on what the colours are
x.font = '600 11px Barlow, sans-serif'; x.fillStyle = '#fff'; const a = 'More sheltered', b = 'More exposed', wa = x.measureText(a).width, y0 = H + 46;
x.fillText(a, 8, y0 + 12); const gx = 8 + wa + 8, gw = 96, gr = x.createLinearGradient(gx, 0, gx + gw, 0); CM_STOPS.forEach((c, i) => gr.addColorStop(i / (CM_STOPS.length - 1), `rgb(${c.join(',')})`));
x.fillStyle = gr; x.fillRect(gx, y0 + 3, gw, 10); x.fillStyle = '#fff'; x.fillText(b, gx + gw + 8, y0 + 12);
x.font = '500 10.5px Barlow, sans-serif'; x.fillStyle = '#c6d6ea'; capLines.forEach((t, i) => x.fillText(t, 8, y0 + 22 + 11 + i * 13)); }
try {
const blob = await new Promise((ok, bad) => cv.toBlob(b => b ? ok(b) : bad(new Error('no picture')), 'image/png'));
if (cmPic.url) URL.revokeObjectURL(cmPic.url);
cmPic.blob = blob; cmPic.url = URL.createObjectURL(blob); cmPic.name = `weatherow-${venueSlug(loc)}.png`;
pic.src = cmPic.url; pic.hidden = false;
const save = document.getElementById('cm-pic-save'); save.href = cmPic.url; save.download = cmPic.name;
let can = false; try { can = !!navigator.canShare && navigator.canShare({ files: [new File([blob], cmPic.name, { type: 'image/png' })] }); } catch {}
document.getElementById('cm-pic-share').hidden = !can; document.getElementById('cm-pic-btns').hidden = false;
msg.textContent = base ? '' : 'The base map could not be added on this device or connection, so the picture shows the course on a plain background.';
} catch { msg.textContent = 'A picture could not be made on this device.'; document.getElementById('cm-pic-btns').hidden = false; document.getElementById('cm-pic-share').hidden = true; document.getElementById('cm-pic-save').hidden = true; }
}

// ── CREW BRIEFING PAGE ────────────────────────────────────────────────────
// One plain page to show or send to a crew: verdict, the numbers, wind on the course (stretch by stretch where
// the course bends), the next few hours and the course map. Print it, save it as a PDF, or share the text.
function openBriefing() {
if (!lastForecast) return;
const s = buildShare(), loc = s.loc, course = loc.course || {};
const t = id => (document.getElementById(id)?.textContent || '').replace(/\s+/g, ' ').trim();
const when = new Date().toLocaleString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: loc.tz });
const st = document.querySelector('#status-text > span:last-child');
let verdict = s.lines[1], limits = '';
if (st) { const c = st.cloneNode(true), sm = c.querySelector('small'); if (sm) { limits = sm.textContent.replace(/\s+/g, ' ').trim(); sm.remove(); } verdict = c.textContent.replace(/\s+/g, ' ').trim(); }
const cell = (label, id, subId) => `<div class="bf-cell"><span>${label}</span><b>${esc(t(id) || '—')}</b>${subId && t(subId) ? `<small>${esc(t(subId))}</small>` : ''}</div>`;
// wind on the course
const fc = rwState.loc === loc ? rwState.fc : null, hd = effectiveHeading(loc), ch = getHeadingChoice(loc);
const live = rwState.live && rwState.live.loc === loc && RowingWind.isNum(rwState.live.speed) ? rwState.live : null, w = live || fc;
const back = ch.mode === 'reverse' || ((ch.mode === 'custom' || ch.mode === 'preset') && !!ch.rev);
const along = c => Math.abs(c.head) < 0.5 ? '—' : `${c.head > 0 ? 'Head' : 'Tail'} ${Math.round(Math.abs(c.head))}`;
const cross = c => Math.abs(c.cross) < 0.5 ? '—' : `${c.agg && c.agg.side === 'both' ? 'Each side' : c.cross > 0 ? 'From right' : 'From left'} ${Math.round(Math.abs(c.cross))}`;
let courseHtml = '';
if (w && hd) {
const a = rwA(w.dir, w.speed, hd), d = a ? rwDescribe(a.comps) : null, headRace = isHead(loc);
courseHtml = `<h2>Wind on the course</h2>
<div><b>${d ? esc(d.text) : 'No wind reading'}</b> · ${live ? `live reading at ${esc(live.station)}` : 'forecast for now'}: ${esc(fmtWind(w.speed, w.dir, w.dirTxt))}</div>
<div class="bf-note">${hd.segs ? `${esc(hd.label)}, averaged by distance over the mapped course` : `${esc(hd.label || 'Crew heading')}: ${compassLong(hd.bearing)} (${deg3(hd.bearing)})`}${a ? ` · ${along(a.comps).toLowerCase()} · crosswind ${cross(a.comps).toLowerCase()} ${WU()}` : ''}</div>`;
const sts = Array.isArray(course.stretches) && course.stretches.length > 1 ? course.stretches : null;
if (sts) {
const list = sts.map((x, i) => ({ x, i })); if (back) list.reverse();
courseHtml += `<table class="bf-table" style="margin-top:8px"><thead><tr><th>${headRace ? 'Section' : 'Stretch'}</th><th class="n">Heading</th><th class="n">Along</th><th class="n">Across</th></tr></thead><tbody>${list.map(({ x, i }) => {
const hdg = RowingWind.norm(x.bearing + (back ? 180 : 0)), r = headRace ? RowingWind.analyseSegs(w.dir, w.speed, hrSecSegs(course, x, back)) : RowingWind.analyse(w.dir, w.speed, hdg), c = r ? r.comps : { head: 0, cross: 0 };
return `<tr><td>${i + 1}. ${esc(x.label)}</td><td class="n">${deg3(hdg)}</td><td class="n">${along(c)}</td><td class="n">${cross(c)}</td></tr>`; }).join('')}</tbody></table>
<div class="bf-note">${WU()}, ${esc(back ? (course.reverseLabel || 'reverse direction') : (course.raceLabel || 'race direction')).toLowerCase()}. ${headRace ? 'Each section is averaged by distance over its mapped segments; the numbers match the map. Provisional course: not surveyed, not for navigation.' : 'Each stretch uses its straight-line direction; the numbers match the map.'}</div>`;
}
}
// the next few hours
let hoursHtml = '';
const h = lastHourly;
if (h && h.time) {
const rows = [];
for (let i = lastHIdx; i < Math.min(lastHIdx + 7, h.time.length); i++) {
const r = rwA(h.wind_direction_10m[i], h.wind_speed_10m[i], hd);
rows.push(`<tr><td>${i === lastHIdx ? 'Now' : fmtLocalIso(h.time[i])}</td><td class="n">${deg2comp(h.wind_direction_10m[i])} ${Math.round(h.wind_speed_10m[i])}</td><td class="n">${Math.round(h.wind_gusts_10m[i])}</td><td>${r ? esc(r.cls.plain) : '—'}</td><td class="n">${h.precipitation_probability ? Math.round(h.precipitation_probability[i] ?? 0) + '%' : '—'}</td></tr>`);
}
hoursHtml = `<h2>Next hours (forecast)</h2><table class="bf-table"><thead><tr><th>Time</th><th class="n">Wind ${WU()}</th><th class="n">Gust</th><th>On the course</th><th class="n">Rain</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
}
// session, regatta, tide
const extra = [];
const ses = document.querySelector('#session-card .ss-when');
if (ses) { const dd = [...document.querySelectorAll('#session-card .ss-grid dd')].map(e => e.textContent.replace(/\s+/g, ' ').trim());
extra.push(`<div><b>Next session ${esc(ses.textContent.replace(/\s+/g, ' ').trim())}:</b> ${esc((document.querySelector('#session-card .ss-head .chip')?.textContent || '').replace(/[✓▲✕]/g, '').trim())} · wind ${esc(dd[0] || '—')}, gusts ${esc(dd[1] || '—')}</div>`); }
const ev = nextEvent(loc);
if (ev) extra.push(`<div><b>⚑ ${esc(ev.name || 'Regatta')}:</b> ${eventDateText(ev.date)} · ${countdownText(dayGap(venueToday(loc), ev.date)).toLowerCase()}</div>`);
if (loc.tidal && tideData) { const { nextHigh, nextLow } = nextExtrema(), now = tideHeight(Date.now());
extra.push(`<div><b>Sea level off ${esc(TIDE_PLACES[tidePlace].name)}:</b> now ${now === null ? '—' : fmtTideH(now) + ' m'}${nextHigh ? ` · next high ${fmtPerthTime(nextHigh.ms)}` : ''}${nextLow ? ` · next low ${fmtPerthTime(nextLow.ms)}` : ''} <span style="color:#4f6680">(model forecast, vs mean sea level)</span></div>`); }
const light = [...document.querySelectorAll('#daylight .dl-cell')].map(e => `${e.querySelector('.dl-label')?.textContent.trim().toLowerCase()} ${e.querySelector('.dl-time')?.textContent.trim()}`).join(' · ') +
(document.querySelector('#daylight .dl-note') ? ' (tomorrow)' : '');
if (light.trim()) extra.push(`<div><b>Daylight:</b> ${esc(light)}</div>`);
const hasLine = RowingWind.isNum(course.bearing) || !!cmPath(loc);
document.getElementById('bf-page').innerHTML = `
<h1>${esc(loc.name)}</h1>
<div class="bf-sub">${loc.courseName ? esc(loc.courseName) + ' · ' : ''}Crew briefing · ${esc(when)} (venue time)</div>
<div class="bf-verdict ${s.level}">${esc(verdict)}${limits ? `<small>${esc(limits)}</small>` : ''}</div>
<div class="bf-grid">${cell('Wind', 'r-wind', 'r-wind-sub')}${cell('Gusts', 'r-gust', 'r-gust-sub')}${cell('Temperature', 'r-heat', 'r-heat-sub')}${cell('Rain chance', 'r-rain', 'r-rain-sub')}${cell('UV index', 'r-uv')}${cell('Storm risk', 'r-storm')}</div>
${courseHtml}${hoursHtml}
${extra.length ? `<h2>Also</h2>${extra.join('')}` : ''}
${hasLine ? `<h2>Course map</h2><div class="bf-map" id="cm-map-b"><div class="bf-tiles" id="cm-tiles-b"></div><svg id="cm-svg-b" aria-hidden="true"></svg><div class="cm-attr">© OpenStreetMap</div></div><div class="bf-note" id="cm-note-b"></div>` : ''}
<div class="bf-foot">Forecast: Open-Meteo${live ? ` · live reading: ${esc(live.src === 'airport report' ? 'airport report, ' : 'BOM ')}${esc(live.station)}` : ''}. Wind direction labels describe the wind only, not whether it is safe to row. Check conditions yourself before going on the water.${location.protocol === 'https:' ? '<br>' + esc(location.origin + location.pathname) : ''}</div>`;
closeShare();
const bf = document.getElementById('briefing');
bf.hidden = false; bf.scrollTop = 0;
delete cmStates['-b'];
try { renderCourseMap('-b'); } catch (e) { console.warn('briefing map', e); }
document.getElementById('bf-close').focus();
}
// ── COX SHEET (head races) ── a printable section-by-section sheet: the course, the wind on each section, room for calls
function openCoxSheet() {
const loc = LOCATIONS[currentLoc];
if (!isHead(loc)) return;
const c = loc.course, h = c.hr, hd = hrHeading(loc, { mode: 'race' });
const live = rwState.live && rwState.live.loc === loc && RowingWind.isNum(rwState.live.speed) ? rwState.live : null, fc = rwState.loc === loc ? rwState.fc : null;
const hs = rwState.loc === loc && rwSel !== null && rwState.hourly && rwState.hourly.time[rwSel] ? rwState.hourly : null;
const w = hs ? { speed: hs.wind_speed_10m[rwSel], dir: hs.wind_direction_10m[rwSel] } : live || fc;
const wLabel = hs ? `forecast for ${fmtLocalIso(hs.time[rwSel])}` : live ? `live reading at ${live.station}` : 'forecast for now';
const when = new Date().toLocaleString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: loc.tz });
const along = k => Math.abs(k.head) < 0.5 ? '—' : `${k.head > 0 ? 'Head' : 'Tail'} ${Math.round(Math.abs(k.head))}`;
const across = k => Math.abs(k.cross) < 0.5 ? '—' : `${k.agg && k.agg.side === 'both' ? 'Each side' : k.cross > 0 ? 'From right' : 'From left'} ${Math.round(Math.abs(k.cross))}`;
const len = m => m >= 1000 ? (m / 1000).toFixed(1) + ' km' : m + ' m';
const a = w ? rwA(w.dir, w.speed, hd) : null, d = a ? rwDescribe(a.comps) : null;
const info = [['Start', h.start], ['Finish', h.finish], ['Direction', `${h.type} · ${h.flow}`],
c.turns ? ['Turn', 'The turn zone is marked on the map. The buoy position is not published: follow the marshals.'] : null,
['Bridges', h.bridges + ' (in the order the register lists them)'], ['Restrictions', h.restrict]].filter(Boolean);
document.getElementById('bf-page').innerHTML = `
<h1>${esc(h.name)}</h1>
<div class="bf-sub">Cox sheet · ${esc(c.kmText)} · ${esc(h.water)} · ${esc(h.place)} · ${esc(when)} (venue time)</div>
<div class="bf-note" style="border:1px solid #999;border-radius:6px;padding:6px 8px;margin:8px 0"><b>Provisional course${h.historical ? ' (historical, not raced in 2026)' : ''}.</b> The line is estimated from maps and is not surveyed. Follow the organiser’s course map, rules and marshals.</div>
<h2>The course</h2>
<table class="bf-table"><tbody>${info.map(r => `<tr><td style="white-space:nowrap"><b>${r[0]}</b></td><td>${esc(r[1])}</td></tr>`).join('')}</tbody></table>
<h2>Wind by section</h2>
<div><b>${d ? esc(d.text) : 'No wind reading'}</b> over the whole course · ${esc(wLabel)}${w ? ': ' + esc(fmtWind(w.speed, w.dir, w.dirTxt)) : ''}</div>
<div style="overflow-x:auto"><table class="bf-table" style="margin-top:8px"><thead><tr><th>#</th><th>Section</th><th class="n">Length</th><th class="n">Heading</th><th class="n">Along</th><th class="n">Across</th><th>Calls and notes</th></tr></thead><tbody>${c.stretches.map((st, i) => {
const r = w ? RowingWind.analyseSegs(w.dir, w.speed, hrSecSegs(c, st, false)) : null, k = r ? r.comps : null;
return `<tr><td>${i + 1}</td><td>${esc(st.label)}${st.leg ? ` <small>${st.leg === 'R' ? 'return' : 'outbound'}</small>` : ''}</td><td class="n">${len(st.length)}</td><td class="n">${deg2comp(st.bearing)} ${deg3(st.bearing)}</td><td class="n">${k ? along(k) : '—'}</td><td class="n">${k ? across(k) : '—'}</td><td style="min-width:90px"></td></tr>`; }).join('')}</tbody></table></div>
<div class="bf-note">${WU()}. Sections are named by their distance from the start along the mapped line, and the numbers match the map. Each figure is averaged by distance over its section. Left and right are as the boat travels.</div>
<h2>Course map</h2><div class="bf-map" id="cm-map-b"><div class="bf-tiles" id="cm-tiles-b"></div><svg id="cm-svg-b" aria-hidden="true"></svg><div class="cm-attr">© OpenStreetMap</div></div><div class="bf-note" id="cm-note-b"></div>
<h2>Notes</h2><div class="bf-lines"></div>
<div class="bf-foot">Forecast: Open-Meteo${live ? ` · live reading: ${esc(live.src === 'airport report' ? 'airport report, ' : 'BOM ')}${esc(live.station)}` : ''}. Wind labels describe the wind only, not whether it is safe to row. No current speeds are shown: none are published for the course. Check conditions yourself before going on the water.</div>`;
closeShare();
const bf = document.getElementById('briefing');
bf.hidden = false; bf.scrollTop = 0;
delete cmStates['-b'];
try { renderCourseMap('-b'); } catch (e) { console.warn('cox sheet map', e); }
document.getElementById('bf-close').focus();
}


// ── COMPARE TWO VENUES ── the same twelve hours side by side: wind, gusts, the verdict under your limits, and the wind on each course
const cmpState = { run: 0, data: {} };
function openCompare() {
closeVenueSheet();
const opts = VENUE_TABS.filter(t => t[0] !== 'fav').map(([k, label]) => `<optgroup label="${label}">${venueTabList(k).map(i => `<option value="${i}">${esc(LOCATIONS[i].short)}</option>`).join('')}</optgroup>`).join('');
const a = document.getElementById('cmp-a'), b = document.getElementById('cmp-b');
a.innerHTML = opts; b.innerHTML = opts;
const last = LOCATIONS.findIndex(l => l.short === store.get('cmpB', '')), favs = venueTabList('fav').filter(i => i !== currentLoc), same = venueTabList(venueGroup(currentLoc)).filter(i => i !== currentLoc);
a.value = currentLoc; b.value = last >= 0 && last !== currentLoc ? last : favs.length ? favs[0] : same.length ? same[0] : (currentLoc ? 0 : 1);
const el = document.getElementById('compare'); el.hidden = false; el.scrollTop = 0;
cmpState.mode = 'venues'; cmpMode('venues'); document.getElementById('cmp-close').focus();
}
// Two times at the venue on screen, side by side (the same forecast the page shows)
function cmpMode(m) {
cmpState.mode = m; const t = m === 'times';
document.getElementById('cmp-m-venues').classList.toggle('active', !t); document.getElementById('cmp-m-times').classList.toggle('active', t);
document.getElementById('cmp-picks-v').hidden = t; document.getElementById('cmp-picks-t').hidden = !t;
document.getElementById('cmp-title').textContent = t ? `Compare Two Times · ${LOCATIONS[currentLoc].short}` : 'Compare Two Venues';
if (!t) return cmpPick();
cmpState.run++; document.getElementById('cmp-body').innerHTML = '<div class="cmp-note">Loading the forecast…</div>';
cmpLoad(currentLoc).then(X => { if (cmpState.mode !== 'times') return; cmpState.T = X;
const day0 = X.h.time[X.k].slice(0, 10), opt = j => { const iso = X.h.time[X.k + j], d = iso.slice(0, 10); return `<option value="${j}">${j ? `${d === day0 ? 'Today' : new Date(d + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', timeZone: 'UTC' })} ${fmtLocalIso(iso)}` : 'Now'}</option>`; };
const n = Math.min(72, X.h.time.length - X.k), opts = Array.from({ length: n }, (_, j) => opt(j)).join(''), a = document.getElementById('cmp-ta'), b = document.getElementById('cmp-tb');
a.innerHTML = opts; b.innerHTML = opts; a.value = 0; b.value = Math.min(n - 1, 12); cmpTimes(); },
() => { if (cmpState.mode === 'times') document.getElementById('cmp-body').innerHTML = '<div class="cmp-note">The forecast could not be loaded. Check your connection and try again.</div>'; });
}
function cmpTimes() {
const X = cmpState.T, body = document.getElementById('cmp-body'); if (!X) return;
const loc = LOCATIONS[currentLoc], h = X.h, hd = effectiveHeading(loc), ja = +document.getElementById('cmp-ta').value, jb = +document.getElementById('cmp-tb').value;
if (ja === jb) { body.innerHTML = '<div class="cmp-note">Choose two different times.</div>'; return; }
const col = j => { const i = X.k + j, sp = wk(h.wind_speed_10m[i]), wind = Math.round(sp), gust = Math.round(wk(h.wind_gusts_10m[i])), dir = h.wind_direction_10m[i], r = rwA(dir, sp, hd);
const lv = assess({ wind, gust, code: h.weathercode ? h.weathercode[i] : 0, cape: h.cape ? h.cape[i] : 0 }, { ignoreUV: true }).level, tt = h.temperature_2m ? h.temperature_2m[i] : null, pp = h.precipitation_probability ? h.precipitation_probability[i] : null;
return { i, wind, gust, dir, r, lv, temp: typeof tt === 'number' ? Math.round(tk(tt)) : null, pp, when: document.getElementById(j === ja ? 'cmp-ta' : 'cmp-tb').selectedOptions[0].textContent }; };
const A = col(ja), B = col(jb), lo = (a, b) => a < b ? ' class="cmp-lo"' : '', row = (t, a, b) => `<tr><th scope="row">${t}</th>${a}${b}</tr>`;
const dot = c => `<span class="cmp-dot ${c.lv}" role="img" aria-label="${c.lv === 'ok' ? 'Within your limits' : c.lv === 'warn' ? 'Caution under your limits' : 'Over your limits'}"></span>${chipHTML(c.lv)}`;
const turn = Math.round(Math.abs(((B.dir - A.dir + 540) % 360) - 180));
body.innerHTML = `<table class="cmp-table"><thead><tr><th></th><th scope="col">${esc(A.when)}</th><th scope="col">${esc(B.when)}</th></tr></thead><tbody>` +
row('Verdict', `<td>${dot(A)}</td>`, `<td>${dot(B)}</td>`) +
row(`Wind (${WU()})`, `<td${lo(A.wind, B.wind)}><b>${A.wind}</b></td>`, `<td${lo(B.wind, A.wind)}><b>${B.wind}</b></td>`) +
row(`Gusts (${WU()})`, `<td${lo(A.gust, B.gust)}><b>${A.gust}</b></td>`, `<td${lo(B.gust, A.gust)}><b>${B.gust}</b></td>`) +
row('From', `<td>${deg2comp(A.dir)} ${Math.round(A.dir)}°</td>`, `<td>${deg2comp(B.dir)} ${Math.round(B.dir)}°</td>`) +
(A.r || B.r ? row('On the course', `<td${A.r ? ` class="rw-k-${A.r.cls.kind}"` : ''}>${A.r ? esc(A.r.cls.plain) : '—'}</td>`, `<td${B.r ? ` class="rw-k-${B.r.cls.kind}"` : ''}>${B.r ? esc(B.r.cls.plain) : '—'}</td>`) : '') +
(A.temp !== null && B.temp !== null ? row(`Temperature (${TU()})`, `<td>${A.temp}</td>`, `<td>${B.temp}</td>`) : '') +
(A.pp !== null && B.pp !== null ? row('Chance of rain', `<td>${A.pp ?? 0}%</td>`, `<td>${B.pp ?? 0}%</td>`) : '') + `</tbody></table>
<div class="cmp-note"><strong style="color:var(--text)">${A.gust === B.gust && A.wind === B.wind ? 'Level on wind and gusts.' : `Less wind: ${esc((A.wind + A.gust / 2 <= B.wind + B.gust / 2 ? A : B).when)}.`}</strong> The wind turns ${turn}° between the two.</div>
<div class="cmp-note">The same forecast as the page, for ${esc(loc.short)}. The verdict is under your current limits; “On the course” is for the heading set in Rowing Wind. The lower wind and gust figures are highlighted.</div>`;
}

async function cmpLoad(i) { // a venue's hourly forecast (the copy already on the page if it is fresh) and where "now" is in it
const t = cmpState.data[i];
let raw = isFresh(i) && cache[i].data.hourly && cache[i].data.current ? cache[i].data : t && Date.now() - t.at < REFRESH_MS ? t.raw : null;
if (!raw) { raw = await fetchJSON(forecastUrls(i).live); cmpState.data[i] = { at: Date.now(), raw }; }
const h = raw.hourly, cur = ((raw.current && raw.current.time) || '').slice(0, 13);
let k = h.time.findIndex(x => x.startsWith(cur)); if (k < 0) k = 0;
return { h, k };
}
async function cmpPick() {
const ia = +document.getElementById('cmp-a').value, ib = +document.getElementById('cmp-b').value, body = document.getElementById('cmp-body'), run = ++cmpState.run;
const la = LOCATIONS[ia], lb = LOCATIONS[ib];
store.set('cmpB', lb.short);
body.innerHTML = '<div class="cmp-note">Loading both forecasts…</div>';
try {
const [A, B] = await Promise.all([cmpLoad(ia), cmpLoad(ib), headNeeds(la) || headNeeds(lb) ? headLoad() : null]);
if (run !== cmpState.run) return;
const hda = effectiveHeading(la), hdb = effectiveHeading(lb), sameClock = tzOffsetMin(la.tz) === tzOffsetMin(lb.tz);
const cell = (X, hd, j, there) => { const h = X.h, i = X.k + j;
if (i >= h.time.length) return null;
const sp = wk(h.wind_speed_10m[i]), wind = Math.round(sp), gust = Math.round(wk(h.wind_gusts_10m[i])), dir = h.wind_direction_10m[i];
const lv = assess({ wind, gust, code: h.weathercode ? h.weathercode[i] : 0, cape: h.cape ? h.cape[i] : 0 }, { ignoreUV: true }).level, r = rwA(dir, sp, hd);
return { gust, html: `<td><span class="cmp-dot ${lv}" role="img" aria-label="${lv === 'ok' ? 'Within your limits' : lv === 'warn' ? 'Caution under your limits' : 'Over your limits'}"></span><b>${wind}</b> / ${gust} ${deg2comp(dir)}<small${r ? ` class="rw-k-${r.cls.kind}"` : ''}>${r ? esc(r.cls.plain) : ''}${there ? `${r ? ' · ' : ''}${fmtLocalIso(h.time[i])} there` : ''}</small></td>` }; };
let rows = '', lowA = 0, lowB = 0, n = 0;
for (let j = 0; j < 12; j++) { const ca = cell(A, hda, j, false), cb = cell(B, hdb, j, !sameClock); if (!ca || !cb) break;
n++; if (ca.gust < cb.gust) lowA++; else if (cb.gust < ca.gust) lowB++;
rows += `<tr><th scope="row">${j ? fmtLocalIso(A.h.time[A.k + j]) : 'Now'}</th>${ca.html}${cb.html}</tr>`; }
body.innerHTML = ia === ib ? '<div class="cmp-note">Choose two different venues.</div>' : `<table class="cmp-table"><thead><tr><th></th><th scope="col">${esc(la.short)}</th><th scope="col">${esc(lb.short)}</th></tr></thead><tbody>${rows}</tbody></table>
<div class="cmp-note"><strong style="color:var(--text)">Lower gusts:</strong> ${esc(la.short)} in ${lowA} of the ${n} hours, ${esc(lb.short)} in ${lowB}${n - lowA - lowB ? `, level in ${n - lowA - lowB}` : ''}.</div>
<div class="cmp-note">Wind / gust in ${WU()}, then the direction it comes from. The dot is the verdict under your current limits. The small print is the wind on each venue’s course, for the heading set in Rowing Wind. Times down the side are ${esc(la.short)}’s${sameClock ? '' : `; ${esc(lb.short)} shows its own clock for the same moment`}. These describe the wind only, not whether it is safe to row.</div>
<div class="rw-controls"><button type="button" class="rw-btn" onclick="closeCompare();selectLocation(${ia})">Open ${esc(la.short)}</button><button type="button" class="rw-btn" onclick="closeCompare();selectLocation(${ib})">Open ${esc(lb.short)}</button></div>`;
} catch (e) { if (run === cmpState.run) body.innerHTML = '<div class="cmp-note">One of the forecasts could not be loaded. Check your connection and try again.</div>'; }
}

function printBriefing() { try { window.print(); } catch {} }
async function shareBriefing() {
const text = buildShare().lines.join('\n');
try { if (navigator.share) { await navigator.share({ title: 'Weatherow', text }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
try { await navigator.clipboard.writeText(text); alertMsg('Copied. Paste it into a message.'); } catch { alertMsg('Sharing isn’t available here.'); }
}
function alertMsg(m) { const b = document.querySelector('.bf-bar'); let n = document.getElementById('bf-msg'); if (!n) { n = document.createElement('span'); n.id = 'bf-msg'; n.style.cssText = 'color:#cfe0f3;font-size:13px;align-self:center'; b.appendChild(n); } n.textContent = m; setTimeout(() => { n.textContent = ''; }, 4000); }

window.__tools = 47;
