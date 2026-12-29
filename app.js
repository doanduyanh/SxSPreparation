// Logic lịch Sword x Staff. Giờ VN = UTC+7 cố định (không DST).
// Ngày server N bắt đầu lúc 06:00 VN của (ngày mở + N−1); ngày 1 = ngày mở.
/* global SXS */
const DATA = typeof SXS !== 'undefined' ? SXS : require('./data.js');
DATA.seasonOffset = DATA.seasonOffset || 0; // lệch ngày cho Mùa 2 trở đi (theo nhóm gộp server)
const HOUR = 36e5, DAY = 24 * HOUR, TZ = 7 * HOUR;

// 'YYYY-MM-DD' -> ms của 00:00 UTC ngày đó (nhãn ngày, chưa đổi múi giờ)
function dateLabelMs(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
  return m ? Date.UTC(+m[1], m[2] - 1, +m[3]) : NaN;
}
// 'YYYY-MM-DDTHH:MM' hiểu theo giờ VN -> epoch ms
function parseVN(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(s || '');
  return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]) - TZ : NaN;
}
function toVNInput(ms) { return new Date(ms + TZ).toISOString().slice(0, 16); }

function dayStart(openDate, n) {
  return dateLabelMs(openDate) + (n - 1) * DAY + DATA.resetHourVN * HOUR - TZ;
}
// 0 = server chưa mở. Trước 06:00 của ngày mở vẫn tính là ngày 1.
function serverDayAt(openDate, t) {
  if (t < dateLabelMs(openDate) - TZ) return 0;
  return Math.max(1, Math.floor((t - dayStart(openDate, 1)) / DAY) + 1);
}
// Ngày server mùa s bắt đầu; offset áp cho Mùa 2 trở đi (cascade).
const seasonStart = (s) => s.start + (s.n >= 2 ? (DATA.seasonOffset || 0) : 0);
// Giá trị ô offset -> số nguyên trong [-30,30]; rỗng/không phải số nguyên giữ giá trị cũ.
function parseOffset(v, prev) {
  const t = String(v == null ? '' : v).trim();
  if (!/^[+-]?\d+$/.test(t)) return prev;
  return Math.max(-30, Math.min(30, parseInt(t, 10)));
}
function seasonOfDay(n) {
  let s = DATA.seasons[0];
  for (const x of DATA.seasons) if (seasonStart(x) <= n) s = x;
  return s;
}
const seasonByN = (n) => DATA.seasons.find((s) => s.n === n);

function anchorMs(openDate, a) {
  if (a.serverDay != null) return dayStart(openDate, a.serverDay);
  if (a.season != null) return dayStart(openDate, seasonStart(seasonByN(a.season)) + a.seasonDay - 1);
  return dayStart(openDate, seasonStart(seasonByN(a.beforeSeason))) - a.hoursBefore * HOUR;
}
function anchorSeason(a) {
  if (a.season != null) return a.season;
  if (a.beforeSeason != null) return a.beforeSeason;
  return seasonOfDay(a.serverDay).n;
}

// Nhân bản mốc beforeSeason:'each' cho mọi lần đổi mùa (mùa 2..6).
function expandMilestones(list) {
  const out = [];
  for (const m of list) {
    if (m.anchor.beforeSeason !== 'each') { out.push(m); continue; }
    for (const s of DATA.seasons) {
      if (s.n < 2) continue;
      out.push({ ...m, id: m.id + '-s' + s.n, anchor: { beforeSeason: s.n, hoursBefore: m.anchor.hoursBefore },
        title: m.title + ' (trước ' + 'Mùa ' + s.n + ')' });
    }
  }
  return out;
}

function buildTimeline(openDate) {
  return expandMilestones(DATA.milestones)
    .map((m) => ({ ...m, ms: anchorMs(openDate, m.anchor), est: !!seasonByN(anchorSeason(m.anchor)).est }))
    .sort((a, b) => a.ms - b.ms || CAT_ORDER.indexOf(a.category) - CAT_ORDER.indexOf(b.category));
}
const CAT_ORDER = ['season', 'feature', 'dungeon', 'hoard', 'tip'];

const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const p2 = (x) => String(x).padStart(2, '0');
// fmt: 'dmy' = dd/mm/yyyy, 'mdy' = mm/dd/yyyy
function fmtDate(y, m, d, fmt) { return (fmt === 'mdy' ? p2(m) + '/' + p2(d) : p2(d) + '/' + p2(m)) + '/' + y; }
function fmtVN(ms, fmt) {
  const d = new Date(ms + TZ);
  return WD[d.getUTCDay()] + ' ' + fmtDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), fmt);
}
// Chỉ dùng cho ghi chú ngoại lệ (mốc lệch giờ, vd 36 giờ): 'HH:MM ngày DD/MM/YYYY'
function fmtVNTime(ms, fmt) {
  const d = new Date(ms + TZ);
  return p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()) + ' ngày ' + fmtDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), fmt);
}
// Mốc không tròn ngày (hoursBefore % 24 != 0) -> ghi chú giờ chính xác; còn lại ''.
function hourNote(m, fmt) {
  const h = m.anchor && m.anchor.hoursBefore;
  if (typeof h !== 'number' || h % 24 === 0) return '';
  return 'lúc ' + fmtVNTime(m.ms, fmt) + ' (' + h + ' giờ trước khi Mùa ' + m.anchor.beforeSeason + ' mở)';
}
// Các ghi chú giờ khác nhau (mỗi cái 1 lần) của 1 thẻ — thẻ gom nhiều mốc cùng 36 giờ chỉ ra 1 dòng.
const groupHourNotes = (items, fmt) => [...new Set(items.map((m) => hourNote(m, fmt)).filter(Boolean))];
const calDay = (ms) => Math.floor((ms + TZ) / DAY);
// Text 'dd/mm/yyyy' (không giờ -> 12:00 VN, sau reset 06:00 nên ngày server = ngày lịch; hh:mm cuối vẫn nhận) (hoặc mm/dd) -> { iso: 'YYYY-MM-DD', ms: epoch theo giờ VN } | null
function parseUserDate(s, fmt) {
  const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:\s+(\d{1,2}):(\d{2}))?\s*$/.exec(s || '');
  if (!m) return null;
  const [d, mo] = fmt === 'mdy' ? [+m[2], +m[1]] : [+m[1], +m[2]];
  const y = +m[3], hh = m[4] == null ? 12 : +m[4], mi = m[5] == null ? 0 : +m[5];
  const t = Date.UTC(y, mo - 1, d, hh, mi), c = new Date(t);
  if (y < 2000 || y > 2100 || hh > 23 || mi > 59 || c.getUTCMonth() !== mo - 1 || c.getUTCDate() !== d) return null;
  return { iso: y + '-' + p2(mo) + '-' + p2(d), ms: t - TZ };
}
function isoToUser(iso, fmt) { const [y, m, d] = iso.split('-'); return fmtDate(y, +m, +d, fmt); }
function msToUser(ms, fmt) { const d = new Date(ms + TZ); return fmtDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), fmt); }
// Số ngày theo lịch VN (30/12 − 23/12 = 7), không tính giờ.
function countdown(ms, now) {
  const cal = calDay(ms) - calDay(now);
  if (cal === 0) return 'hôm nay';
  return cal > 0 ? 'còn ' + cal + ' ngày' : 'đã qua ' + -cal + ' ngày';
}
// Khoảng cách (ngày lịch VN) từ mốc đến lần chuyển season kế tiếp (tính cả đúng thời điểm chuyển).
function toSeasonText(openDate, ms, fmt) {
  const s = DATA.seasons.find((x) => x.n >= 2 && dayStart(openDate, seasonStart(x)) >= ms);
  if (!s) return '';
  const sm = dayStart(openDate, seasonStart(s)), d = calDay(sm) - calDay(ms);
  if (!d) return 'Chuyển sang Mùa ' + s.n;
  return d + ' ngày trước khi chuyển Mùa ' + s.n + ' (' + fmtVN(sm, fmt) + ')';
}
// Mốc này tính từ đâu: "7 ngày trước khi Mùa 2 mở" / "Ngày 13 của Mùa 1" / "Ngày server 4"
function anchorText(m, fmt) {
  const a = m.anchor;
  if (a.serverDay != null) return 'Ngày server ' + a.serverDay;
  if (a.season != null) return 'Ngày ' + a.seasonDay + ' của Mùa ' + a.season;
  const h = a.hoursBefore, start = fmtVN(m.ms + h * HOUR, fmt);  // ngày mở mùa, không giờ
  if (!h) return 'Đúng lúc Mùa ' + a.beforeSeason + ' mở (' + start + ')';
  return (h % 24 ? h + ' giờ' : h / 24 + ' ngày') + ' trước khi Mùa ' + a.beforeSeason + ' mở (' + start + ')';
}

// Gom mốc theo ngày lịch VN (UTC+7, không phải ranh giới 06:00 server) + loại. Không phụ thuộc định dạng ngày hiển thị.
const vnDateKey = (ms) => new Date(ms + TZ).toISOString().slice(0, 10);
// "Đã qua" tính theo ngày lịch VN: mốc cùng ngày với now vẫn chưa qua, dù giờ đã trôi.
const isPastDay = (ms, now) => vnDateKey(ms) < vnDateKey(now);
function groupMilestones(items) {
  const map = new Map(), out = [];
  for (const m of items) {
    const dateKey = vnDateKey(m.ms), key = dateKey + '|' + m.category;
    let g = map.get(key);
    if (!g) { g = { key, dateKey, cat: m.category, ms: m.ms, maxMs: m.ms, items: [] }; map.set(key, g); out.push(g); }
    g.items.push(m);
    if (m.ms > g.maxMs) g.maxMs = m.ms;
  }
  return out.sort((a, b) => a.ms - b.ms); // sort ổn định: nhóm bằng ms giữ thứ tự gặp
}

// Điều kiện vào PB: [Lv, lực chiến từng độ khó, ghi chú thêm]. tiers viết tắt N/H/NM/Purg được bung ra tên đầy đủ.
const TIER_NAME = { N: 'Normal', H: 'Hard', NM: 'Nightmare', Purg: 'Purgatory' };
function dungeonCond(d) {
  if (!d) return [];
  const out = [];
  if (d.lv) out.push('Cấp nhân vật ≥ Lv.' + d.lv);
  if (d.tiers) out.push('Lực chiến: ' + d.tiers.split('; ').map((t) => t.replace(/^(N|H|NM|Purg)(?= )/, (k) => TIER_NAME[k])).join(' · '));
  if (d.extra) out.push(d.extra);
  return out;
}

// ---------------- Skill (thuần, test được) ----------------
// Bỏ dấu + hạ chữ + đ→d: "Hủy Diệt" -> "huy diet".
function normalizeSearch(s) {
  return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/\s+/g, ' ').trim();
}
// "163.52%" / "DMG 43.6%" -> 163.52; không có số -> null
function parseDmg(v) {
  const m = /-?\d+(?:\.\d+)?/.exec(v == null ? '' : String(v));
  return m ? parseFloat(m[0]) : null;
}
// Skill: { s: [[label, [6 giá trị theo phẩm chất]]] }. Giá trị stat "DMG" ở phẩm chất r (null nếu không có).
function skillDmg(sk, r) {
  const st = (sk.s || []).find((x) => x[0] === 'DMG');
  return st ? st[1][r] : null;
}
const skillDmgNum = (sk, r) => parseDmg(skillDmg(sk, r));
// Mọi chỉ số ở phẩm chất r: "DMG 51.45% | Poise break 3"; null nếu skill không có số theo bậc.
function skillStatsText(sk, r) {
  return sk.s && sk.s.length ? sk.s.map((x) => x[0] + ' ' + x[1][r]).join(' | ') : null;
}
const skillName = (sk) => sk.vi || sk.en;
// Nguyên tố liên quan (ea, suy từ từ khóa game như Burn=Lửa) chỉ tính khi skill không có nguyên tố ST rõ ràng (e).
const skillAssoc = (sk) => (sk.e.length ? [] : sk.ea || []);
const skillAllEls = (sk) => sk.e.concat(skillAssoc(sk));
// 'Lửa' hoặc 'Lửa (liên quan)'; '—' khi không có.
const skillElText = (sk, elMap) => sk.e.length ? sk.e.map((e) => elMap.get(e).vi).join(', ') : skillAssoc(sk).length ? skillAssoc(sk).map((e) => elMap.get(e).vi).join(', ') + ' (liên quan)' : '—';
// Đường dẫn icon (tương đối site/) hoặc null khi skill không có file icon.
const skillIcon = (sk) => (sk && typeof sk.i === 'string' && /^[\w.-]+$/.test(sk.i) ? 'img/skills/' + sk.i : null);
// opts: { line, branch, tierMin, tierMax, classId, kind (0|1|undefined), elements:[id] (OR), tags:[id] (AND), q, tagsMeta }
// branch kèm class T1 của dây (tổ tiên chung). Tìm chữ khớp tên VN/EN hoặc tên tag (VN/EN) của skill.
function filterSkills(skills, classes, opts, tagsMeta) {
  const o = opts || {}, cls = new Map(classes.map((c) => [c.id, c]));
  const q = normalizeSearch(o.q), meta = new Map((tagsMeta || o.tagsMeta || []).map((t) => [t.id, normalizeSearch(t.vi + ' ' + t.en)]));
  const lo = o.tierMin || 1, hi = o.tierMax || 99, els = o.elements || [], tg = o.tags || [];
  return skills.filter((sk) => {
    const c = cls.get(sk.c); if (!c) return false;
    if (o.line && c.line !== o.line) return false;
    if (o.branch && c.branch !== o.branch && c.tier !== 1) return false;
    if (c.tier < lo || c.tier > hi) return false;
    if (o.classId && sk.c !== o.classId) return false;
    if (o.kind === 0 || o.kind === 1) { if (sk.k !== o.kind) return false; }
    if (els.length && !els.some((e) => skillAllEls(sk).includes(e))) return false;
    if (tg.length && !tg.every((t) => sk.t.includes(t))) return false;
    if (q) {
      const hay = normalizeSearch(sk.vi) + ' ' + normalizeSearch(sk.en) + ' ' + sk.t.map((t) => meta.get(t) || '').join(' ');
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}
// key: name | class | kind | element | dmg. dir: 1 tăng, -1 giảm. dmg null luôn đứng cuối. Trả mảng mới, sort ổn định.
function sortSkills(skills, key, dir, ctx) {
  const d = dir === -1 ? -1 : 1, cls = new Map(((ctx && ctx.classes) || []).map((c) => [c.id, c])), r = (ctx && ctx.rarity) || 0;
  const cmpS = (a, b) => String(a).localeCompare(String(b), 'vi');
  const cn = (sk) => { const c = cls.get(sk.c); return c ? (c.vi || c.en) : ''; };
  const tier = (sk) => { const c = cls.get(sk.c); return c ? c.tier : 99; };
  const by = {
    name: (a, b) => cmpS(skillName(a), skillName(b)),
    class: (a, b) => tier(a) - tier(b) || cmpS(cn(a), cn(b)) || cmpS(skillName(a), skillName(b)),
    kind: (a, b) => a.k - b.k || cmpS(skillName(a), skillName(b)),
  };
  if (key === 'element') {
    // Theo tên VN hiển thị của nguyên tố đầu tiên (ctx.elements); skill không nguyên tố luôn cuối, cả 2 chiều.
    const en = new Map(((ctx && ctx.elements) || []).map((e) => [e.id, e.vi || e.id]));
    const v = skills.map((sk, i) => ({ sk, i, n: skillAllEls(sk).length ? en.get(skillAllEls(sk)[0]) || skillAllEls(sk)[0] : null }));
    v.sort((a, b) => (a.n == null) - (b.n == null) || (a.n == null ? 0 : cmpS(a.n, b.n) * d) || cmpS(skillName(a.sk), skillName(b.sk)) || a.i - b.i);
    return v.map((x) => x.sk);
  }
  if (key === 'dmg') {
    const v = skills.map((sk, i) => ({ sk, i, n: skillDmgNum(sk, r) }));
    v.sort((a, b) => (a.n == null) - (b.n == null) || (a.n == null ? 0 : (a.n - b.n) * d) || a.i - b.i);
    return v.map((x) => x.sk);
  }
  const f = by[key] || by.name;
  return skills.map((sk, i) => [sk, i]).sort((a, b) => f(a[0], b[0]) * d || a[1] - b[1]).map((x) => x[0]);
}

// Bảng phạm vi/vùng đánh (SVG). Port logic "range and area boards" của purrwikimania (facing/turn/lay): xoay vùng theo hướng nhắm,
// hướng nhắm mặc định = sang phải xa nhất. `sk.ar` = {r: shape nhắm được, h: [[shape, from(0 ô nhắm/1 người dùng/2 ô đáp), unit?]], m: di chuyển, p: [[pool, fromCaster, cells]]}.
// Chưa vẽ: `chain` (trang gốc cũng không vẽ), nhắm tương tác. Trả '' nếu không có dữ liệu hoặc dữ liệu hỏng (thiếu shape).
// Class ô: bd-caster, bd-aim (nhắm được), bd-hit hoặc bd-ally khi `ally` (+bd-unit), bd-rand, bd-move (ô đáp của lao/nhảy). Chỉ số, không chuỗi người dùng.
function boardLayout(ar, shapes) {
  if (!ar || typeof ar !== 'object' || !Array.isArray(shapes)) return null;
  const cellsOf = (i) => {
    const f = shapes[i];
    if (!Number.isInteger(i) || !Array.isArray(f) || f.length % 2 || !f.every(Number.isFinite)) throw new Error('shape');
    const out = []; for (let k = 0; k < f.length; k += 2) out.push([f[k], f[k + 1]]); return out;
  };
  const facing = (x, y) => (!x && !y) ? 'U' : x > 0 ? (y > x ? 'U' : y < -x ? 'D' : 'R') : (y > -x ? 'U' : y < x ? 'D' : 'L');
  const turn = (c, dir, flip) => { const x = flip ? -c[0] : c[0], y = c[1]; return dir === 'U' ? [x, y] : dir === 'D' ? [-x, -y] : dir === 'L' ? [-y, x] : [y, -x]; };
  const VEC = { U: [0, 1], D: [0, -1], L: [-1, 0], R: [1, 0] }, BACK = { U: 'D', D: 'U', L: 'R', R: 'L' };
  try {
    let range = cellsOf(ar.r); if (!range.length) range = [[0, 0]];
    const hits = (ar.h || []).map((h) => ({ cells: cellsOf(h[0]), from: h[1], unit: !!h[2] }));
    const pools = (ar.p || []).map((p) => ({ pool: cellsOf(p[0]), fromCaster: !!p[1], cells: cellsOf(p[2]) }));
    const m = Array.isArray(ar.m) && ar.m.length >= 3 && ar.m.every(Number.isFinite) ? ar.m : null;
    const aimable = range.length > 1;
    const lay = (r) => {
      const dir = facing(r[0], r[1]), flip = r[0] < 0; let land = null;
      if (m) {
        const o = turn([m[0], m[1]], dir, flip), ax = r[0] + o[0], ay = r[1] + o[1];
        if (m[2] < 0) land = [ax, ay];
        else if (m[2] > 0 && !(m.length > 4 && Math.abs(r[0]) + Math.abs(r[1]) > m[4])) {
          const f = facing(ax, ay), v = VEC[m[3] ? f : BACK[f]]; let x = 0, y = 0;
          for (let k = 0; k < m[2]; k++) { if (m[3] && x + v[0] === ax && y + v[1] === ay) break; x += v[0]; y += v[1]; }
          land = [x, y];
        }
      }
      const at = land || [0, 0], area = new Set(), unit = new Set(), rand = new Set();
      for (const h of hits) {
        const from = h.from === 0 ? r : h.from === 2 ? at : [0, 0];
        for (const c of h.cells) { const w = turn(c, dir, flip); (h.unit ? unit : area).add((from[0] + w[0]) + ',' + (from[1] + w[1])); }
      }
      for (const p of pools) {
        const from = p.fromCaster ? [0, 0] : r;
        for (const c of p.pool) { const w = turn(c, dir, flip); for (const s of p.cells) { const t = turn(s, dir, flip); rand.add((from[0] + w[0] + t[0]) + ',' + (from[1] + w[1] + t[1])); } }
      }
      return { area, unit, rand, land: land && (land[0] || land[1]) ? land : null };
    };
    let aim = range[0], best = -1;
    for (const r of range) { const sc = (r[1] === 0 && r[0] > 0) ? 100 + r[0] : r[0] > 0 ? r[0] - Math.abs(r[1]) / 10 : -1; if (sc > best) { best = sc; aim = r; } }
    const L = lay(aim);
    let half = 2; const grow = (x, y) => { half = Math.max(half, Math.abs(x), Math.abs(y)); };
    for (const r of range) {
      const l = lay(r); grow(r[0], r[1]);
      for (const s of [l.area, l.unit, l.rand]) for (const k of s) grow(...k.split(',').map(Number));
      if (l.land) grow(l.land[0], l.land[1]);
    }
    return { range, aimable, L, half };
  } catch (e) { return null; }
}

function skillBoardSvg(sk, shapes) {
  const B = boardLayout(sk && sk.ar, shapes); if (!B) return '';
  const { range, aimable, L, half } = B, size = 2 * half + 1, C = 18, g = C - 2;
  const rect = (cls, x0, y0) => { const x = -y0, y = x0; return '<rect class="' + cls + '" x="' + ((x + half) * C + 1) + '" y="' + ((half - y) * C + 1) + '" width="' + g + '" height="' + g + '" rx="3"/>'; };
  const key = (k) => k.split(',').map(Number);
  let out = '';
  for (let y = half; y >= -half; y--) for (let x = -half; x <= half; x++) out += rect('bd-c', x, y);
  if (aimable) for (const r of range) out += rect('bd-aim', r[0], r[1]);
  for (const k of L.rand) out += rect('bd-rand', ...key(k));
  const hc = sk.ar.ally ? 'bd-ally' : 'bd-hit';
  for (const k of L.area) out += rect(hc, ...key(k));
  for (const k of L.unit) out += rect(hc + ' bd-unit', ...key(k));
  if (L.land) out += rect('bd-move', L.land[0], L.land[1]);
  out += rect('bd-caster', 0, 0);
  const hit = new Set([...L.area, ...L.unit]).size;
  const label = 'Phạm vi: ' + (aimable ? 'nhắm trong ' + range.length + ' ô' : 'không cần nhắm') + (sk.ar.ally ? ', đồng minh được tác động ' : ', trúng ') + hit + ' ô' +
    (L.rand.size ? ', ngẫu nhiên ' + L.rand.size + ' ô' : '') + (L.land ? ', di chuyển tới ô đáp' : '');
  const px = size * C, legend = [['bd-caster', 'Người dùng', 1], ['bd-aim', 'Có thể nhắm', aimable], [sk.ar.ally ? 'bd-ally' : 'bd-hit', sk.ar.ally ? 'Đồng minh được tác động' : 'Trúng đòn', hit], ['bd-rand', 'Ngẫu nhiên', L.rand.size], ['bd-move', 'Di chuyển', L.land]]
    .filter((x) => x[2]).map((x) => x[0] + '|' + x[1]);
  return '<svg class="bd" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + px + ' ' + px + '" width="' + px + '" height="' + px + '" role="img" aria-label="' +
    label.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])) + '">' + out + '</svg><div class="bdleg">' +
    legend.map((l) => { const [c, t] = l.split('|'); return '<span><i class="' + c + '"></i>' + t + '</span>'; }).join('') + '</div>';
}

if (typeof module !== 'undefined') {
  module.exports = { skillBoardSvg, skillAllEls, skillElText, skillIcon, normalizeSearch, parseDmg, skillDmg, skillDmgNum, skillStatsText, filterSkills, sortSkills, dungeonCond, vnDateKey, isPastDay, groupMilestones, dayStart, serverDayAt, seasonOfDay, seasonStart, parseOffset, anchorMs, expandMilestones, buildTimeline, parseVN, toVNInput, fmtVN, fmtVNTime, hourNote, groupHourNotes, countdown, anchorText, toSeasonText, parseUserDate, isoToUser, msToUser };
}

// ---------------- UI ----------------
if (typeof document !== 'undefined') {
  const CAT = {
    season: { label: 'Mùa giải', icon: '◆' }, hoard: { label: 'Tích trữ', icon: '▣' },
    dungeon: { label: 'Phó bản', icon: '⚔' }, feature: { label: 'Tính năng', icon: '★' }, tip: { label: 'Lưu ý', icon: 'i' },
  };
  const store = {
    get(k, d) { try { const v = localStorage.getItem('sxs-' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('sxs-' + k, JSON.stringify(v)); } catch (e) { /* storage blocked */ } },
  };
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const SRC_RE = /^[a-z0-9.-]+\.[a-z]{2,}(\/[^\s"<>]*)?$/i;
  const srcLinks = (arr) => (arr || []).filter((s) => SRC_RE.test(s))
    .map((s) => '<a href="' + esc('https:/' + '/' + s) + '" target="_blank" rel="noopener noreferrer">' + esc(s) + '</a>').join(' · ');
  const td = (label, html) => '<td data-l="' + label + '">' + html + '</td>';
  const conf = (c) => '<span class="conf conf-' + (c === 'cao' ? 'hi' : c === 'thấp' ? 'lo' : 'mid') + '">' + esc(c) + '</span>';

  const state = {
    open: ((v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '2026-11-04'))(store.get('open')),
    nowOverride: '',
    cats: ((v) => (Array.isArray(v) ? v : Object.keys(CAT)))(store.get('cats')),
    hidePast: store.get('hidePast', false),
    checks: store.get('checks', {}),
    fmt: store.get('fmt') === 'mdy' ? 'mdy' : 'dmy',
    soff: parseOffset(store.get('soff', 0), 0),
    now: Date.now(),
  };
  const F = (ms) => fmtVN(ms, state.fmt);
  const PH = { dmy: 'dd/mm/yyyy', mdy: 'mm/dd/yyyy' };

  function syncInputs() {
    $('fmt').value = state.fmt;
    $('sOff').value = state.soff;
    $('open').placeholder = PH[state.fmt];
    $('now').placeholder = PH[state.fmt];
    $('open').value = isoToUser(state.open, state.fmt);
    $('now').value = msToUser(state.now, state.fmt);
    setErr('open', ''); setErr('now', '');
  }
  function setErr(id, msg) {
    $(id).setAttribute('aria-invalid', msg ? 'true' : 'false');
    $(id + 'Err').textContent = msg;
  }
  syncInputs();
  $('hidePast').checked = state.hidePast;
  $('filters').innerHTML = Object.entries(CAT).map(([k, c]) =>
    '<label class="chip cat-' + k + '"><input type="checkbox" value="' + k + '"' + (state.cats.includes(k) ? ' checked' : '') +
    '> <span aria-hidden="true">' + c.icon + '</span> ' + c.label + '</label>').join('');

  function nowMs() { return state.now; }

  function renderStatus(now) {
    const n = serverDayAt(state.open, now);
    if (!n) { $('status').innerHTML = '<p>Server chưa mở.</p>'; return; }
    const s = seasonOfDay(n), next = DATA.seasons.find((x) => seasonStart(x) > n);
    let html = '<div><b>Ngày server ' + n + '</b></div><div>' + esc(s.name) + (s.en ? ' (' + esc(s.en) + ')' : '') +
      (s.n ? ' — ngày ' + (n - seasonStart(s) + 1) + ' của mùa' : '') + (s.est ? ' <span class="est">ước tính</span>' : '') + '</div>';
    if (next) {
      const ms = dayStart(state.open, seasonStart(next));
      html += '<div>' + esc(next.name) + ': ' + F(ms) + ' — <b>' + countdown(ms, now) + '</b>' +
        (next.est ? ' <span class="est">ước tính</span>' : '') + '</div>';
    }
    $('status').innerHTML = html;
  }

  function renderTimeline(now) {
    const all = buildTimeline(state.open);
    const nextIds = new Set();
    for (const k of Object.keys(CAT)) { const f = all.find((m) => m.category === k && !isPastDay(m.ms, now)); if (f) nextIds.add(f.id); }
    const items = all.filter((m) => state.cats.includes(m.category) && !(state.hidePast && isPastDay(m.ms, now)));
    // Giữ focus nút tiêu đề qua lần vẽ lại (innerHTML thay mọi nút); dialog mở thì focus ở trong dialog nên bỏ qua.
    const fe = document.activeElement, focusId = !$('detail').open && fe && fe.dataset && fe.closest('#timeline') ? fe.dataset.id : null;
    byId = new Map(items.map((m) => [m.id, m]));
    let html = '', nowPlaced = false;
    for (const g of groupMilestones(items)) {
      const past = isPastDay(g.ms, now);
      if (!nowPlaced && !past) { html += nowMarker(now); nowPlaced = true; }
      const c = CAT[g.cat], isNext = g.items.some((m) => nextIds.has(m.id));
      html += '<li class="ev cat-' + g.cat + (past ? ' past' : '') + (isNext ? ' next' : '') + '">' +
        '<div class="dot" aria-hidden="true">' + c.icon + '</div><div class="body">' +
        '<div class="meta"><time datetime="' + g.dateKey + '">' + F(g.ms).slice(0, 13) + '</time> · ' + g.items.length + ' mốc' +
        (isNext ? ' <span class="nexttag">tiếp theo</span>' : '') + '</div>' +
        '<div class="tags"><span class="cat">' + c.label + '</span></div>' +
        '<ul class="titles">' + g.items.map((m) => '<li><button type="button" class="tbtn" data-id="' + esc(m.id) + '">' + esc(m.title) + '</button>' +
'</li>').join('') + '</ul>' +
        groupHourNotes(g.items, state.fmt).map((n) => '<div class="anchor"><small>' + esc(n) + '</small></div>').join('') +
        '</div></li>';
    }
    if (!nowPlaced) html += nowMarker(now);
    $('timeline').innerHTML = (items.length ? '' : '<li class="empty">Không có mốc nào.</li>') + html;
    if ($('detail').open && openId) fillDetail(openId);
    if (focusId) { const b = btnById(focusId); if (b) b.focus(); }
  }
  const nowMarker = (now) => '<li class="now" id="nowMarker"><span>Hôm nay — ' + F(now) + '</span></li>';

  // Popup chi tiết: 1 <dialog> dùng lại; điền theo id mốc.
  let byId = new Map(), openId = null;
  function fillDetail(id) {
    const m = byId.get(id); if (!m) return;
    const c = CAT[m.category], ts = toSeasonText(state.open, m.ms, state.fmt);
    const row = (k, v) => '<dt>' + k + '</dt><dd>' + v + '</dd>';
    const body = $('detailBody'), top = body.scrollTop; // giữ vị trí cuộn khi vẽ lại lúc dialog đang mở
    $('detailTitle').textContent = m.title;
    body.innerHTML = '<dl>' + row('Thời điểm', esc(F(m.ms)) + (hourNote(m, state.fmt) ? '<br><small class="anchor">' + esc(hourNote(m, state.fmt)) + '</small>' : '')) + row('Ngày server', serverDayAt(state.open, m.ms)) +
      (ts ? row('Đến khi đổi mùa', esc(ts)) : '') +
      (m.dungeon ? row('Điều kiện vào', dungeonCond(m.dungeon).map(esc).join('<br>')) : '') +
      row('Loại', esc(c.label)) + row('Độ tin cậy', conf(m.confidence)) + row('Ước tính', m.est ? 'Có' : 'Không') + '</dl>' +
      (m.note ? '<p>' + esc(m.note) + '</p>' : '') +
      (m.sources && m.sources.length ? '<div class="src">Nguồn: ' + srcLinks(m.sources) + '</div>' : '');
    body.scrollTop = top;
  }
  const btnById = (id) => [...$('timeline').querySelectorAll('button[data-id]')].find((x) => x.dataset.id === id);
  $('timeline').addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('button[data-id]'); if (!b) return;
    openId = b.dataset.id; $('detailBody').scrollTop = 0; fillDetail(openId); $('detail').showModal();
  });
  $('detailClose').addEventListener('click', () => $('detail').close());
  $('detail').addEventListener('click', (e) => { if (e.target === $('detail')) $('detail').close(); }); // bấm nền
  $('detail').addEventListener('close', () => {
    const id = openId; openId = null;
    const b = id && btnById(id);
    if (b) b.focus();
  });

  function renderDungeons(now) {
    const rows = buildTimeline(state.open).filter((m) => m.dungeon).map((m) => {
      const n = serverDayAt(state.open, m.ms), s = seasonOfDay(n);
      return '<tr class="' + (isPastDay(m.ms, now) ? 'past' : '') + '">' + td('Mùa', s.n ? 'Mùa ' + s.n : 'Tiền mùa') +
        td('Phó bản', esc(m.title.replace(/^PB /, ''))) + td('Ngày server / mùa', n + (s.n ? ' / ' + (n - seasonStart(s) + 1) : '')) +
        td('Mở lúc', F(m.ms).slice(0, 13) + (m.est ? ' <span class="est">ư.t.</span>' : '') + '<br><small>' + countdown(m.ms, now) + '</small>') +
        td('Điều kiện', dungeonCond(m.dungeon).map(esc).join('<br>')) + td('Tin cậy', conf(m.confidence)) + '</tr>';
    });
    $('dungeonRows').innerHTML = rows.join('');
  }

  function renderStatic() {
    $('dungeonRules').innerHTML = DATA.dungeonRules.map((r) => '<li>' + esc(r) + '</li>').join('');
    $('levelRows').innerHTML = DATA.levelFeatures.map((r) => '<tr>' + td('Lv', esc(r[0])) + td('Tính năng', esc(r[1])) +
      td('Ghi chú', esc(r[2])) + td('Tin cậy', conf(r[3])) + td('Nguồn', '<span class="src">' + srcLinks(r[4]) + '</span>') + '</tr>').join('');
    $('capRows').innerHTML = DATA.levelCaps.map((r) => '<tr>' + r.map((c) => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('');
    const cb = ([id, text]) => '<li><label><input type="checkbox" data-id="' + id + '"' + (state.checks[id] ? ' checked' : '') + '> ' + esc(text) + '</label></li>';
    $('checkEnd').innerHTML = DATA.checklistEnd.map((g) => '<h3>' + esc(g.group) + '</h3><ul class="checks">' + g.items.map(cb).join('') + '</ul>').join('');
    $('checkStart').innerHTML = DATA.checklistStart.map(cb).join('');
  }

  function renderAll() { const now = nowMs(); renderStatus(now); renderTimeline(now); renderDungeons(now); }

  // Áp dụng ngay khi gõ đủ ngày hợp lệ; KHÔNG ghi đè ô đang gõ dở.
  const ERR = () => 'Nhập đủ dạng ' + PH[state.fmt];
  const openParse = (v) => (/^\s*\d{1,2}[/.-]\d{1,2}[/.-]\d{4}\s*$/.test(v) ? parseUserDate(v, state.fmt) : null);
  $('open').addEventListener('input', (e) => {
    const r = openParse(e.target.value);
    if (r) { setErr('open', ''); if (r.iso !== state.open) { state.open = r.iso; store.set('open', state.open); renderAll(); } }
  });
  $('open').addEventListener('change', (e) => setErr('open', openParse(e.target.value) ? '' : ERR()));
  let liveNow = true; // ponytail: auto-refresh only while "now" not hand-edited
  $('now').addEventListener('input', (e) => {
    const r = parseUserDate(e.target.value, state.fmt);
    if (r) { setErr('now', ''); liveNow = false; state.now = r.ms; renderAll(); }
  });
  $('now').addEventListener('change', (e) => setErr('now', parseUserDate(e.target.value, state.fmt) ? '' : ERR()));
  $('nowBtn').addEventListener('click', () => { liveNow = true; state.now = Date.now(); syncInputs(); renderAll(); });
  setInterval(() => {
    if (liveNow && document.activeElement !== $('now')) { state.now = Date.now(); $('now').value = msToUser(state.now, state.fmt); renderAll(); }
  }, 60000);
  DATA.seasonOffset = state.soff;
  const applyOff = (e) => {
    state.soff = parseOffset(e.target.value, state.soff); DATA.seasonOffset = state.soff; store.set('soff', state.soff);
    if (e.type === 'change') $('sOff').value = state.soff; // chuẩn hoá ô khi rời ô; gõ dở không bị ghi đè
    renderAll();
  };
  $('sOff').addEventListener('input', applyOff);
  $('sOff').addEventListener('change', applyOff);
  $('fmt').addEventListener('change', (e) => { state.fmt = e.target.value === 'mdy' ? 'mdy' : 'dmy'; store.set('fmt', state.fmt); syncInputs(); renderAll(); });
  // Nút lịch: mở bộ chọn ngày gốc ẩn, kết quả đổ về ô text.
  $('openPick').addEventListener('click', () => { const p = $('openNative'); p.value = state.open; try { p.showPicker(); } catch (e) { p.click(); } });
  $('openNative').addEventListener('change', (e) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) return;
    state.open = e.target.value; store.set('open', state.open); syncInputs(); renderAll();
  });
  $('hidePast').addEventListener('change', (e) => { state.hidePast = e.target.checked; store.set('hidePast', state.hidePast); renderAll(); });
  $('filters').addEventListener('change', () => {
    state.cats = [...$('filters').querySelectorAll('input:checked')].map((i) => i.value); store.set('cats', state.cats); renderAll();
  });
  $('jumpNow').addEventListener('click', () => { const el = $('nowMarker'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
  document.addEventListener('change', (e) => {
    const id = e.target.dataset && e.target.dataset.id; if (!id) return;
    state.checks[id] = e.target.checked; store.set('checks', state.checks);
  });
  $('resetChecks').addEventListener('click', () => { state.checks = {}; store.set('checks', {}); renderStatic(); });

  // ---------- Tab + trang Skill ----------
  const SK = typeof SXS_SKILLS !== 'undefined' ? SXS_SKILLS : null;
  const TABS = ['timeline', 'skills'];
  let skReady = false;
  function setTab(t, focus) {
    if (!TABS.includes(t) || (t === 'skills' && !SK)) t = 'timeline';
    for (const k of TABS) {
      const b = $('tab-' + k);
      b.setAttribute('aria-selected', k === t ? 'true' : 'false'); b.tabIndex = k === t ? 0 : -1; $('panel-' + k).hidden = k !== t;
    }
    store.set('tab', t);
    try { history.replaceState(null, '', t === 'skills' ? '#skills' : location.pathname + location.search); } catch (e) { /* file:// */ }
    if (focus) $('tab-' + t).focus();
    if (t === 'skills' && !skReady) initSkills();
  }
  document.querySelector('.tabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-tab]'); if (b) setTab(b.dataset.tab); });
  document.querySelector('.tabs').addEventListener('keydown', (e) => {
    const i = TABS.indexOf(document.activeElement && document.activeElement.dataset.tab); if (i < 0) return;
    const j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
    if (j == null) return; e.preventDefault(); setTab(TABS[(j + TABS.length) % TABS.length], true);
  });
  window.addEventListener('hashchange', () => { if (location.hash === '#skills') setTab('skills'); else if (location.hash === '') setTab('timeline'); });

  const KIND_L = ['Kỹ Thuật', 'Bí Thuật'], KIND_EN = ['Technique', 'Charm'];
  const TARGET_L = { enemy_single: '1 địch', enemies_aoe: 'Nhiều địch / vùng', self: 'Bản thân', allies: 'Đồng đội', passive: 'Bị động' };
  const SORTS = [['class', 'Class / tier'], ['name', 'Tên'], ['kind', 'Loại'], ['element', 'Nguyên tố'], ['dmg', 'Sát thương']];
  const LINES = [['warrior', 'Chiến Binh'], ['mage', 'Pháp Sư']];
  const PAGE = 100;
  let skOpenId = null, SKS = null, clsMap, elMap, tagMap;
  const cName = (c) => c.vi || c.en;
  const cFull = (c) => 'T' + c.tier + ' · ' + cName(c) + (c.vi ? ' (' + c.en + ')' : '');
  const opt = (v, t, sel) => '<option value="' + esc(v) + '"' + (sel ? ' selected' : '') + '>' + esc(t) + '</option>';

  function skDefaults() { return { q: '', line: '', branch: '', tmin: 1, tmax: 8, cls: '', kind: '', rar: 0, els: [], tags: [], sort: 'class', dir: 1, shown: PAGE }; }
  // Đọc lại state đã lưu: giá trị lạ → mặc định.
  function skLoad() {
    const v = store.get('sk', {}), d = skDefaults(), ok = v && typeof v === 'object' ? v : {};
    const pick = (k, allowed) => { if (allowed.includes(ok[k])) d[k] = ok[k]; };
    pick('line', ['', ...LINES.map((l) => l[0])]);
    pick('branch', ['', ...SK.classes.filter((c) => c.tier === 2).map((c) => c.branch)]);
    pick('cls', ['', ...SK.classes.map((c) => c.id)]);
    pick('kind', ['', '0', '1']); pick('sort', SORTS.map((s) => s[0]));
    pick('rar', SK.rarities.map((_, i) => i)); pick('dir', [1, -1]);
    pick('tmin', [1, 2, 3, 4, 5, 6, 7, 8]); pick('tmax', [1, 2, 3, 4, 5, 6, 7, 8]);
    if (typeof ok.q === 'string') d.q = ok.q.slice(0, 80);
    if (Array.isArray(ok.els)) d.els = ok.els.filter((e) => elMap.has(e));
    if (Array.isArray(ok.tags)) d.tags = ok.tags.filter((t) => tagMap.has(t));
    if (d.tmin > d.tmax) { d.tmin = 1; d.tmax = 8; }
    return d;
  }
  const skSave = () => { const { shown, ...rest } = SKS; store.set('sk', rest); };
  const skOpts = () => ({ q: SKS.q, line: SKS.line, branch: SKS.branch, tierMin: SKS.tmin, tierMax: SKS.tmax, classId: SKS.cls,
    kind: SKS.kind === '' ? undefined : +SKS.kind, elements: SKS.els, tags: SKS.tags });

  function initSkills() {
    skReady = true;
    clsMap = new Map(SK.classes.map((c) => [c.id, c])); elMap = new Map(SK.elements.map((e) => [e.id, e])); tagMap = new Map(SK.tags.map((t) => [t.id, t]));
    SKS = skLoad();
    const tiers = [1, 2, 3, 4, 5, 6, 7, 8];
    $('sTmin').innerHTML = tiers.map((t) => opt(t, 'T' + t)).join(''); $('sTmax').innerHTML = $('sTmin').innerHTML;
    $('sKind').innerHTML = opt('', 'Tất cả') + KIND_L.map((k, i) => opt(i, k + ' (' + KIND_EN[i] + ')')).join('');
    $('sRar').innerHTML = SK.rarities.map((r, i) => opt(i, r)).join('');
    $('sSort').innerHTML = SORTS.map((s) => opt(s[0], s[1])).join('');
    $('sLine').innerHTML = opt('', 'Tất cả') + LINES.map((l) => opt(l[0], l[1])).join('');
    $('sEl').innerHTML = SK.elements.map((e) =>
      '<label class="chip"><input type="checkbox" value="' + esc(e.id) + '"> ' + esc(e.vi) + '</label>').join('');
    const tg = SK.tags.filter((t) => !t.auto).concat(SK.tags.filter((t) => t.auto));
    $('sTags').innerHTML = tg.map((t) => '<label class="chip" title="' + esc(t.def) + '"><input type="checkbox" value="' + esc(t.id) + '"> ' +
      esc(t.vi) + (t.auto ? ' <small>(tự gán)</small>' : '') + '</label>').join('');
    skSync(); skRender();
  }
  // Đổ state → control; dựng lại option Nhánh/Class theo dây + tier.
  function skSync() {
    const S = SKS;
    if (S.branch && S.line && clsMap.get(S.branch).line !== S.line) S.branch = '';
    const br = SK.classes.filter((c) => c.tier === 2 && (!S.line || c.line === S.line));
    $('sBranch').innerHTML = opt('', 'Tất cả') + br.map((c) => opt(c.branch, cName(c) + (S.line ? '' : ' · ' + (c.line === 'mage' ? 'Pháp Sư' : 'Chiến Binh')), c.branch === S.branch)).join('');
    const cl = filterClassOptions();
    if (S.cls && !cl.some((c) => c.id === S.cls)) S.cls = '';
    $('sClass').innerHTML = opt('', 'Tất cả') + cl.map((c) => opt(c.id, cFull(c), c.id === S.cls)).join('');
    $('sq').value = S.q; $('sLine').value = S.line; $('sTmin').value = S.tmin; $('sTmax').value = S.tmax;
    $('sKind').value = S.kind; $('sRar').value = S.rar; $('sSort').value = S.sort;
    $('sDir').textContent = S.dir === 1 ? '↑ Tăng' : '↓ Giảm';
    for (const [id, arr] of [['sEl', S.els], ['sTags', S.tags]]) {
      for (const i of $(id).querySelectorAll('input')) { i.checked = arr.includes(i.value); i.parentNode.classList.toggle('on', i.checked); }
    }
  }
  function filterClassOptions() {
    const S = SKS;
    return SK.classes.filter((c) => c.tier >= S.tmin && c.tier <= S.tmax && (!S.line || c.line === S.line) && (!S.branch || c.branch === S.branch || c.tier === 1));
  }
  const skStats = (sk) => skillStatsText(sk, SKS.rar);
  // Icon skill: <img> lazy có width/height cố định; không có file / lỗi tải -> ô chữ cái tô màu nguyên tố (xem listener 'error').
  function skIconHtml(sk, px) {
    const src = skillIcon(sk), el = esc(skillAllEls(sk)[0] || 'none');
    const ph = '<span class="ski ph el-' + el + '" style="width:' + px + 'px;height:' + px + 'px" aria-hidden="true">' + esc(Array.from(skillName(sk))[0] || '?').toUpperCase() + '</span>';
    return src ? '<img class="ski el-' + el + '" src="' + esc(src) + '" width="' + px + '" height="' + px + '" loading="lazy" decoding="async" alt="' + esc(skillName(sk)) + '" data-px="' + px + '" data-ph="' + esc(ph) + '">' : ph;
  }
  document.addEventListener('error', (e) => {
    const t = e.target; if (!t || t.tagName !== 'IMG' || !t.classList.contains('ski')) return;
    const w = document.createElement('div'); w.innerHTML = t.dataset.ph || ''; if (w.firstChild) t.replaceWith(w.firstChild);
  }, true);
  function skRender() {
    const S = SKS;
    const list = sortSkills(filterSkills(SK.skills, SK.classes, skOpts(), SK.tags), S.sort, S.dir, { classes: SK.classes, rarity: S.rar, elements: SK.elements });
    $('sCount').textContent = list.length + ' / ' + SK.skills.length + ' skill';
    $('sEmpty').hidden = list.length > 0;
    const heads = [['name', 'Skill'], ['class', 'Class'], ['kind', 'Loại'], ['element', 'Nguyên tố'], [null, 'Hiệu ứng'], ['dmg', 'Sát thương (' + SK.rarities[S.rar] + ')']];
    $('sHead').innerHTML = heads.map((h) => '<th scope="col"' + (h[0] && h[0] === S.sort ? ' aria-sort="' + (S.dir === 1 ? 'ascending' : 'descending') + '"' : '') + '>' +
      (h[0] ? '<button type="button" data-sort="' + h[0] + '">' + esc(h[1]) + (h[0] === S.sort ? (S.dir === 1 ? ' ↑' : ' ↓') : '') + '</button>' : esc(h[1])) + '</th>').join('');
    const rows = list.slice(0, S.shown);
    $('sRows').innerHTML = rows.map((sk) => {
      const c = clsMap.get(sk.c), txt = skStats(sk), dim = sk.sr > S.rar;
      return '<tr><td><div class="skc">' + skIconHtml(sk, 32) + '<span class="skn"><button type="button" class="sn" data-id="' + esc(sk.id) + '">' + esc(skillName(sk)) + '</button>' +
        (sk.vi ? '<span class="en">' + esc(sk.en) + '</span>' : '') + '</span></div></td>' +
        td('Class', esc(cName(c)) + ' · T' + c.tier) + td('Loại', KIND_L[sk.k]) +
        td('Nguyên tố', esc(skillElText(sk, elMap))) +
        td('Hiệu ứng', sk.t.map((t) => { const m = tagMap.get(t); return '<span class="tg' + (m.auto ? ' auto' : '') + '" title="' + esc(m.def) + '">' + esc(m.vi) + '</span>'; }).join('') || '—') +
        td('Sát thương', txt ? '<span' + (dim ? ' class="dim" title="Thấp hơn phẩm chất khởi đầu (' + esc(SK.rarities[sk.sr]) + ')"' : '') + '>' + esc(txt) + '</span>'
          : '<span class="meta" title="Nguồn không có số theo bậc, xem mô tả">—</span>') + '</tr>';
    }).join('');
    $('sMore').hidden = list.length <= rows.length;
    $('sMore').textContent = 'Hiện thêm (' + (list.length - rows.length) + ' skill)';
  }
  // Mọi thay đổi bộ lọc: lưu, đồng bộ control, vẽ lại từ đầu danh sách.
  const skChange = (fn) => { fn(SKS); SKS.shown = PAGE; skSave(); skSync(); skRender(); };
  const bind = (id, ev, fn) => $(id).addEventListener(ev, (e) => skChange((S) => fn(S, e.target)));
  bind('sq', 'input', (S, t) => { S.q = t.value.slice(0, 80); });
  bind('sLine', 'change', (S, t) => { S.line = t.value; });
  bind('sBranch', 'change', (S, t) => { S.branch = t.value; if (t.value) S.line = clsMap.get(t.value).line; });
  bind('sTmin', 'change', (S, t) => { S.tmin = +t.value; if (S.tmax < S.tmin) S.tmax = S.tmin; });
  bind('sTmax', 'change', (S, t) => { S.tmax = +t.value; if (S.tmin > S.tmax) S.tmin = S.tmax; });
  bind('sClass', 'change', (S, t) => { S.cls = t.value; });
  bind('sKind', 'change', (S, t) => { S.kind = t.value; });
  bind('sRar', 'change', (S, t) => { S.rar = +t.value; });
  bind('sSort', 'change', (S, t) => { S.sort = t.value; S.dir = t.value === 'dmg' ? -1 : 1; });
  bind('sDir', 'click', (S) => { S.dir = -S.dir; });
  const chipBind = (id, key) => $(id).addEventListener('change', () => skChange((S) => { S[key] = [...$(id).querySelectorAll('input:checked')].map((i) => i.value); }));
  chipBind('sEl', 'els'); chipBind('sTags', 'tags');
  $('sReset').addEventListener('click', () => skChange((S) => Object.assign(S, skDefaults(), { rar: S.rar })));
  $('sMoreBtn').addEventListener('click', (e) => { const p = $('sPanel'); p.hidden = !p.hidden; e.currentTarget.setAttribute('aria-expanded', String(!p.hidden)); });
  $('sMore').addEventListener('click', () => { SKS.shown += PAGE; skRender(); });
  $('sHead').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-sort]'); if (!b) return;
    const k = b.dataset.sort, again = SKS.sort === k;
    skChange((S) => { S.dir = again ? -S.dir : (k === 'dmg' ? -1 : 1); S.sort = k; });
    const nb = $('sHead').querySelector('button[data-sort="' + k + '"]'); if (nb) nb.focus();
  });

  // Popup skill: dùng lại <dialog id="detail">.
  function fillSkill(id) {
    const sk = SK.skills.find((x) => x.id === id); if (!sk) return;
    const c = clsMap.get(sk.c), row = (k, v) => '<dt>' + k + '</dt><dd>' + v + '</dd>';
    $('detailTitle').textContent = skillName(sk);
    const dmgTbl = sk.s.length
      ? '<div class="tablewrap"><table class="dmgtbl"><thead><tr><th>Phẩm chất</th>' + sk.s.map((x) => '<th>' + esc(x[0]) + '</th>').join('') + '</tr></thead><tbody>' +
        SK.rarities.map((r, i) => '<tr' + (i < sk.sr ? ' class="dim" title="Thấp hơn phẩm chất khởi đầu"' : '') + '><td>' + esc(r) + (i < sk.sr ? ' *' : '') + '</td>' +
          sk.s.map((x) => '<td>' + esc(x[1][i]) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>' +
        '<p class="meta">Các bậc + trong cùng một phẩm chất (Rare +0..+1, Epic +0..+2, Legendary +0..+3, Mythic +0..+5, Divine +0..+7, Immortal +0..+10) có cùng giá trị.' +
        (sk.sr ? ' Dòng * = thấp hơn phẩm chất khởi đầu (' + esc(SK.rarities[sk.sr]) + '), chưa xác minh trong game.' : '') + '</p>'
      : '<p class="meta">Nguồn không có số theo bậc cho skill này; hiệu ứng nằm trong mô tả.</p>';
    $('detailBody').innerHTML = '<div class="skbig">' + skIconHtml(sk, 64) + '</div><dl>' + row('Tên VN', sk.vi ? esc(sk.vi) : '— (chưa có bản dịch)') + row('Tên EN', esc(sk.en)) +
      row('Class', esc(cFull(c))) + row('Loại', KIND_L[sk.k] + ' (' + KIND_EN[sk.k] + ')') +
      row('Nguyên tố', esc(skillElText(sk, elMap))) + (!sk.e.length && sk.eb ? row('Cơ sở nguyên tố', esc(sk.eb)) : '') +
      row('Hồi chiêu (CD)', sk.cd == null ? '—' : esc(sk.cd)) + row('Mục tiêu', esc(TARGET_L[sk.tg] || '—')) +
      row('Phẩm chất khởi đầu', esc(SK.rarities[sk.sr])) + row('Độ tin cậy', conf(sk.cf)) + '</dl>' +
      '<h3>Phạm vi</h3>' + (skillBoardSvg(sk, SK.shapes) || '<p class="meta">Không có dữ liệu phạm vi</p>') +
      (sk.t.length ? '<h3>Hiệu ứng</h3><ul>' + sk.t.map((t) => { const m = tagMap.get(t);
        return '<li><b>' + esc(m.vi) + '</b>' + (m.auto ? ' <i>(tự gán)</i>' : '') + ' — ' + esc(m.def) + '</li>'; }).join('') + '</ul>' : '') +
      '<h3>Mô tả</h3><p>' + (sk.dv ? esc(sk.dv) : '<i>(chưa có bản VN)</i>') + '</p><p class="meta">' + esc(sk.de) + '</p>' +
      '<h3>Sát thương / chỉ số theo phẩm chất</h3>' + dmgTbl +
      '<div class="src">Nguồn: ' + srcLinks(SK.srcs.filter((_, i) => sk.u.includes(i))) + '</div>';
    $('detailBody').scrollTop = 0;
  }
  $('sRows').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-id]'); if (!b) return;
    openId = null; skOpenId = b.dataset.id; fillSkill(skOpenId); $('detail').showModal();
  });
  $('detail').addEventListener('close', () => {
    const id = skOpenId; skOpenId = null; if (!id) return;
    const b = [...$('sRows').querySelectorAll('button[data-id]')].find((x) => x.dataset.id === id);
    (b || $('sq')).focus();
  });

  renderStatic();
  renderAll();
  // Tab ban đầu: #skills thắng, rồi tới tab đã nhớ.
  { const t = location.hash === '#skills' ? 'skills' : store.get('tab'); if (t === 'skills') setTab('skills'); }
}
