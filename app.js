// Logic lịch Sword x Staff. Giờ VN = UTC+7 cố định (không DST).
// Ngày server N bắt đầu lúc 06:00 VN của (ngày mở + N−1); ngày 1 = ngày mở.
/* global SXS */
const DATA = typeof SXS !== 'undefined' ? SXS : require('./data.js');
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
function seasonOfDay(n) {
  let s = DATA.seasons[0];
  for (const x of DATA.seasons) if (x.start <= n) s = x;
  return s;
}
const seasonByN = (n) => DATA.seasons.find((s) => s.n === n);

function anchorMs(openDate, a) {
  if (a.serverDay != null) return dayStart(openDate, a.serverDay);
  if (a.season != null) return dayStart(openDate, seasonByN(a.season).start + a.seasonDay - 1);
  return dayStart(openDate, seasonByN(a.beforeSeason).start) - a.hoursBefore * HOUR;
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
  return WD[d.getUTCDay()] + ' ' + fmtDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), fmt) +
    ' ' + p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes());
}
// Text 'dd/mm/yyyy[ hh:mm]' (hoặc mm/dd) -> { iso: 'YYYY-MM-DD', ms: epoch theo giờ VN } | null
function parseUserDate(s, fmt) {
  const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:\s+(\d{1,2}):(\d{2}))?\s*$/.exec(s || '');
  if (!m) return null;
  const [d, mo] = fmt === 'mdy' ? [+m[2], +m[1]] : [+m[1], +m[2]];
  const y = +m[3], hh = m[4] == null ? 0 : +m[4], mi = m[5] == null ? 0 : +m[5];
  const t = Date.UTC(y, mo - 1, d, hh, mi), c = new Date(t);
  if (y < 2000 || y > 2100 || hh > 23 || mi > 59 || c.getUTCMonth() !== mo - 1 || c.getUTCDate() !== d) return null;
  return { iso: y + '-' + p2(mo) + '-' + p2(d), ms: t - TZ };
}
function isoToUser(iso, fmt) { const [y, m, d] = iso.split('-'); return fmtDate(y, +m, +d, fmt); }
function msToUser(ms, fmt) { const d = new Date(ms + TZ); return fmtDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), fmt) + ' ' + p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()); }
function countdown(ms, now) {
  const diff = ms - now;
  if (diff <= 0) return 'đã qua';
  if (diff < 6e4) return 'còn < 1 phút';
  const d = Math.floor(diff / DAY), h = Math.floor((diff % DAY) / HOUR), mi = Math.floor((diff % HOUR) / 6e4);
  const exact = d ? d + ' ngày ' + h + ' giờ' : h + ' giờ ' + mi + ' phút';
  // Số ngày theo lịch VN (30/12 − 23/12 = 7) — cách người dùng đếm; giờ chính xác để trong ngoặc.
  const cal = Math.floor((ms + TZ) / DAY) - Math.floor((now + TZ) / DAY);
  if (cal === 0) return 'hôm nay, còn ' + exact;
  if (cal === d) return 'còn ' + exact;
  return 'còn ' + cal + ' ngày (' + exact + ')';
}
// Khoảng cách từ mốc đến lần chuyển season kế tiếp (tính cả đúng thời điểm chuyển).
function toSeasonText(openDate, ms, fmt) {
  const s = DATA.seasons.find((x) => x.n >= 2 && dayStart(openDate, x.start) >= ms);
  if (!s) return '';
  const sm = dayStart(openDate, s.start), diff = sm - ms;
  if (!diff) return 'Chuyển sang Mùa ' + s.n;
  const d = Math.floor(diff / DAY), h = Math.floor((diff % DAY) / HOUR);
  const dur = (d ? d + ' ngày' : '') + (h ? (d ? ' ' : '') + h + ' giờ' : '');
  return dur + ' trước khi chuyển Mùa ' + s.n + ' (' + fmtVN(sm, fmt) + ')';
}
// Mốc này tính từ đâu: "7 ngày trước khi Mùa 2 mở" / "Ngày 13 của Mùa 1" / "Ngày server 4"
function anchorText(m, fmt) {
  const a = m.anchor;
  if (a.serverDay != null) return 'Ngày server ' + a.serverDay;
  if (a.season != null) return 'Ngày ' + a.seasonDay + ' của Mùa ' + a.season;
  const h = a.hoursBefore, start = fmtVN(m.ms + h * HOUR, fmt);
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

if (typeof module !== 'undefined') {
  module.exports = { dungeonCond, vnDateKey, isPastDay, groupMilestones, dayStart, serverDayAt, seasonOfDay, anchorMs, expandMilestones, buildTimeline, parseVN, toVNInput, fmtVN, countdown, anchorText, toSeasonText, parseUserDate, isoToUser, msToUser };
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
    now: Date.now(),
  };
  const F = (ms) => fmtVN(ms, state.fmt);
  const PH = { dmy: 'dd/mm/yyyy', mdy: 'mm/dd/yyyy' };

  function syncInputs() {
    $('fmt').value = state.fmt;
    $('open').placeholder = PH[state.fmt];
    $('now').placeholder = PH[state.fmt] + ' hh:mm';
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
    const s = seasonOfDay(n), next = DATA.seasons.find((x) => x.start > n);
    let html = '<div><b>Ngày server ' + n + '</b></div><div>' + esc(s.name) + (s.en ? ' (' + esc(s.en) + ')' : '') +
      (s.n ? ' — ngày ' + (n - s.start + 1) + ' của mùa' : '') + (s.est ? ' <span class="est">ước tính</span>' : '') + '</div>';
    if (next) {
      const ms = dayStart(state.open, next.start);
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
        '<ul class="titles">' + g.items.map((m) => '<li><button type="button" class="tbtn" data-id="' + esc(m.id) + '">' + esc(m.title) + '</button></li>').join('') + '</ul>' +
        '</div></li>';
    }
    if (!nowPlaced) html += nowMarker(now);
    $('timeline').innerHTML = (items.length ? '' : '<li class="empty">Không có mốc nào.</li>') + html;
    if ($('detail').open && openId) fillDetail(openId);
    if (focusId) { const b = btnById(focusId); if (b) b.focus(); }
  }
  const nowMarker = (now) => '<li class="now" id="nowMarker"><span>Bây giờ — ' + F(now) + '</span></li>';

  // Popup chi tiết: 1 <dialog> dùng lại; điền theo id mốc.
  let byId = new Map(), openId = null;
  function fillDetail(id) {
    const m = byId.get(id); if (!m) return;
    const c = CAT[m.category], ts = toSeasonText(state.open, m.ms, state.fmt);
    const row = (k, v) => '<dt>' + k + '</dt><dd>' + v + '</dd>';
    const body = $('detailBody'), top = body.scrollTop; // giữ vị trí cuộn khi vẽ lại lúc dialog đang mở
    $('detailTitle').textContent = m.title;
    body.innerHTML = '<dl>' + row('Thời điểm', esc(F(m.ms))) + row('Ngày server', serverDayAt(state.open, m.ms)) +
      row('Mốc', esc(anchorText(m, state.fmt))) + (ts ? row('Đến khi đổi mùa', esc(ts)) : '') +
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
        td('Phó bản', esc(m.title.replace(/^PB /, ''))) + td('Ngày server / mùa', n + (s.n ? ' / ' + (n - s.start + 1) : '')) +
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
  $('now').addEventListener('change', (e) => setErr('now', parseUserDate(e.target.value, state.fmt) ? '' : ERR() + ' hh:mm'));
  $('nowBtn').addEventListener('click', () => { liveNow = true; state.now = Date.now(); syncInputs(); renderAll(); });
  setInterval(() => {
    if (liveNow && document.activeElement !== $('now')) { state.now = Date.now(); $('now').value = msToUser(state.now, state.fmt); renderAll(); }
  }, 60000);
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

  renderStatic();
  renderAll();
}
