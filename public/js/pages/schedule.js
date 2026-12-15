// Trang Lịch có 2 tab, cùng khung lịch tháng kiểu "calendar + cột bên phải" (tuần bắt đầu Thứ 2, bấm một ngày xem chi tiết bên dưới):
//  • Lịch khai giảng: ngày khai giảng = START DATE của lớp (classes.start_date); ca theo openingShift()
//    (chữ S/T trong DAYS OF WEEK, lớp ngày thường = tối, còn lại theo Sub 4 của mã lớp). Cột phải: lớp chưa có ngày khai giảng.
//  • Lịch giảng dạy: từng buổi học (/api/schedule/teaching): trước 1/2027 lấy từ bảng "Calendar" trên Google Sheet, từ 1/2027 nhập ngay
//    trong webapp (popup schedule-form.js). Cột phải: lịch dự kiến chưa chốt + GHI CHÚ của tháng.
// Mỗi người chỉ thấy lớp mình có quyền (máy chủ lọc).
import { get } from '../api.js';
import { openScheduleForm, openNotesForm } from './schedule-form.js';
import { openMultiForm } from './schedule-multi.js';
import { h, icon, setChildren, toast } from '../ui.js';
import { classDisplayName, SHIFT_LABEL, PROGRAM_NAMES, formatDays, openingShift } from '../class-filter.mjs';

const DOW_LONG = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
const DOW_HEAD = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];
const SHIFT_ORDER = { morning: 0, full_day: 1, afternoon: 2, evening: 3 };
const SHIFT_NOTE = { days_letter: 'theo chữ S/T trong thứ học', weekdays: 'lớp học ngày thường', sub4: 'theo mã lớp (Sub 4)' };
const SHIFT_KEYS = ['morning', 'afternoon', 'evening', 'full_day'];
// Khung giờ học chuẩn theo chương trình (chủ dự án cung cấp 15/12/2026) — hiện ở cột phải của Lịch giảng dạy
const TIME_SLOTS = [
  ['BIE tối', '19h – 21h30', '2 buổi/tuần'],
  ['BIH tối', '19h – 21h', '2 buổi/tuần'],
  ['BIH sáng T7–CN', '9h – 11h', '2 buổi/tuần'],
  ['BIH chiều T7 hoặc CN', '13h30 – 17h30', '1 buổi/tuần'],
  ['EBA tối', '20h – 22h', '2 buổi/tuần'],
  ['EBA chiều T7 hoặc CN', '14h – 16h30', '2 buổi/tuần'],
  ['AIM tối', '19h – 21h', '2 buổi/tuần'],
];
const MAX_CARDS = 2;   // thẻ hiện trong một ô ngày, còn lại vào "Xem thêm"

// Ngày làm việc bằng chuỗi yyyy-mm-dd theo UTC để không lệch múi giờ.
const iso = (d) => d.toISOString().slice(0, 10);
const parse = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s ?? '')); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null; };
const addDays = (d, n) => new Date(d.getTime() + n * 864e5);
const todayVN = () => parse(new Date(Date.now() + 7 * 3600 * 1000).toISOString());
const mondayOf = (d) => addDays(d, -((d.getUTCDay() + 6) % 7));
const monthStart = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
const fmt = (d) => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
const segLabel = (c) => [c.is_b2c && 'B2C', c.is_b2b && 'B2B'].filter(Boolean).join(' + ') || '—';

// Thẻ sự kiện nhỏ trong ô lịch: thanh màu bên trái + nền nhạt theo loại, dòng 1 = ca (+ nhãn), dòng 2 = tiêu đề, dòng 3 = nội dung.
function miniCard({ cls = '', time, chip, title, sub, tip }) {
  return h('div', { class: `cal2-ev ${cls}`, title: tip },
    h('div', { class: 'cal2-ev-top' }, h('span', { class: 'cal2-time' }, icon('clock'), time), chip ? h('span', { class: 'cal2-chip' }, chip) : null),
    h('div', { class: 'cal2-ev-title' }, title),
    sub ? h('div', { class: 'cal2-ev-sub' }, sub) : null);
}

// Khung lịch tháng dùng chung. opts:
//   title, programs[], eventsOn(date, program) → mảng sự kiện đã sắp xếp, countIn('yyyy-mm', program) → số sự kiện trong tháng,
//   textOf(ev) → chữ để tìm kiếm, miniOf(ev) → thẻ trong ô, cardOf(ev) → thẻ chi tiết, countWord, detailWord, moreWord, legend[], emptyNote,
//   onExport({ ym, program }) → nút "Xuất Excel"; onAdd() → nút "+ Thêm lịch"; onAddOn(date) → nút "+ Thêm" hiện khi rê chuột vào ô ngày;
//   multi (bool) + onAdd(dates[]) → giữ Ctrl (hoặc ⌘) + bấm để chọn nhiều ngày, rồi "Thêm lịch" nhận danh sách ngày đã chọn;
//   detailExtra(date) → nút trong phần chi tiết ngày; sidebarOf(ym, program) → mảng khối cột bên phải.
// Trả về phần tử gốc có thêm root.goto('yyyy-mm-dd') và root.repaint().
function monthCalendar(opts) {
  const today = todayVN();
  let month = monthStart(today);
  let selected = today;
  let program = '';
  let query = '';
  let pickerYear = today.getUTCFullYear();
  let morePop = null;
  const picks = new Set();   // các ngày chọn nhiều (Ctrl + bấm), dạng yyyy-mm-dd

  const monthLabel = h('span', {});
  const grid = h('div', { class: 'cal2-grid' });
  const detail = h('div', { class: 'cal-detail' });
  const pickbar = h('div', { class: 'cal2-pickbar', hidden: true, role: 'status' });
  const side = h('aside', { class: 'cal2-side', 'aria-label': 'Thông tin thêm' });
  const progSel = h('select', { 'aria-label': 'Lọc chương trình', class: 'cal2-select' },
    h('option', { value: '' }, 'Mọi chương trình'), opts.programs.map((p) => h('option', { value: p }, p)));
  progSel.addEventListener('change', () => { program = progSel.value; paint(); });
  const search = h('input', { type: 'search', class: 'cal2-search', placeholder: 'Tìm lớp, nội dung…', 'aria-label': 'Tìm trong lịch', autocomplete: 'off' });
  search.addEventListener('input', () => { query = search.value.trim().toLowerCase(); paint(); });
  const evsOn = (d) => opts.eventsOn(d, program).filter((e) => !query || String(opts.textOf(e)).toLowerCase().includes(query));

  // ---- Ô chọn tháng (12 tháng của một năm)
  const pop = h('div', { class: 'cal-pop', hidden: true, role: 'dialog', 'aria-label': 'Chọn tháng' });
  const pickBtn = h('button', { type: 'button', class: 'cal2-title', 'aria-haspopup': 'dialog', title: 'Chọn tháng' }, monthLabel, icon('chevron'));
  function paintPicker() {
    const y = pickerYear;
    pop.replaceChildren(
      h('div', { class: 'cal-pop-head' },
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Năm trước', onclick: () => { pickerYear--; paintPicker(); } }, '‹'),
        h('b', {}, `Năm ${y}`),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Năm sau', onclick: () => { pickerYear++; paintPicker(); } }, '›')),
      h('div', { class: 'cal-pop-months' }, Array.from({ length: 12 }, (_, m) => {
        const cur = month.getUTCFullYear() === y && month.getUTCMonth() === m;
        const isNow = today.getUTCFullYear() === y && today.getUTCMonth() === m;
        const n = opts.countIn(`${y}-${String(m + 1).padStart(2, '0')}`, program);
        return h('button', { type: 'button', class: `cal-mo${cur ? ' cur' : ''}${isNow ? ' now' : ''}`,
          onclick: () => { month = new Date(Date.UTC(y, m, 1)); selected = isNow ? today : month; pop.hidden = true; paint(); } },
          h('span', {}, `Tháng ${m + 1}`), n ? h('small', {}, `${n} ${opts.countWord}`) : null);
      })));
  }
  pickBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    pop.hidden = !pop.hidden;
    if (!pop.hidden) { pickerYear = month.getUTCFullYear(); paintPicker(); }
  });
  const closePop = (e) => {
    if (!root.isConnected) { document.removeEventListener('click', closePop); document.removeEventListener('keydown', closePop); closeMore(); return; }
    if (e.type === 'keydown') { if (e.key === 'Escape') { pop.hidden = true; closeMore(); } return; }
    if (!pop.contains(e.target)) pop.hidden = true;
    if (morePop && !morePop.contains(e.target)) closeMore();
  };
  document.addEventListener('click', closePop);
  document.addEventListener('keydown', closePop);

  // ---- "Xem thêm": hộp nhỏ liệt kê mọi buổi của ngày, đặt cạnh ô được bấm
  function closeMore() { if (morePop) { morePop.remove(); morePop = null; } }
  function showMore(d, evs, anchor) {
    closeMore();
    const r = anchor.getBoundingClientRect();
    morePop = h('div', { class: 'cal2-morepop', role: 'dialog', 'aria-label': `Các ${opts.detailWord} ngày ${fmt(d)}` },
      h('div', { class: 'cal2-morepop-head' }, h('b', {}, `${DOW_LONG[d.getUTCDay()]}, ${fmt(d)}`),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Đóng', onclick: closeMore }, '×')),
      h('div', { class: 'cal2-morepop-list' }, evs.map(opts.miniOf)));
    document.body.append(morePop);
    const w = morePop.offsetWidth; const hgt = morePop.offsetHeight;
    morePop.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - w - 8))}px`;
    morePop.style.top = `${Math.max(8, Math.min(r.bottom + 4, window.innerHeight - hgt - 8))}px`;
  }

  function paintDetail() {
    const evs = evsOn(selected);
    setChildren(detail,
      h('div', { class: 'cal-detail-head' },
        h('b', {}, `${DOW_LONG[selected.getUTCDay()]}, ${fmt(selected)}`),
        h('span', { class: 'muted small' }, evs.length ? `${evs.length} ${opts.detailWord}` : `Không có ${opts.detailWord}`),
        opts.detailExtra ? opts.detailExtra(selected) : null),
      evs.length ? h('div', { class: 'cal-detail-list' }, evs.map(opts.cardOf)) : null);
  }

  function paintPickbar() {
    const list = [...picks].sort();
    pickbar.hidden = !list.length;
    if (!list.length) return;
    pickbar.replaceChildren(
      h('span', {}, h('b', {}, `Đã chọn ${list.length} ngày`), ` · ${list.map((k) => `${k.slice(8, 10)}/${k.slice(5, 7)}`).join(', ')}`),
      h('span', { class: 'cal2-spacer' }),
      h('button', { type: 'button', class: 'primary', onclick: () => opts.onAdd(list) }, `Thêm lịch cho ${list.length} ngày`),
      h('button', { type: 'button', onclick: () => { picks.clear(); paint(); } }, 'Bỏ chọn'));
  }

  function paint() {
    closeMore();
    const y = month.getUTCFullYear(); const mo = month.getUTCMonth();
    const ym = `${y}-${String(mo + 1).padStart(2, '0')}`;
    monthLabel.textContent = `Tháng ${mo + 1} ${y}`;
    const start = mondayOf(month);
    const next = new Date(Date.UTC(y, mo + 1, 1));
    const weeks = Math.ceil((next - start) / (7 * 864e5));
    const todayCol = iso(today) >= iso(start) && iso(today) < iso(addDays(start, weeks * 7)) ? (today.getUTCDay() + 6) % 7 : -1;
    const cells = [];
    for (let i = 0; i < weeks * 7; i++) {
      const d = addDays(start, i);
      const inMonth = d.getUTCMonth() === mo;
      const isToday = iso(d) === iso(today);
      const isSel = iso(d) === iso(selected);
      const evs = inMonth ? evsOn(d) : [];
      const pick = () => { selected = d; picks.clear(); paint(); };
      const toggle = () => { const k = iso(d); if (picks.has(k)) picks.delete(k); else picks.add(k); selected = d; paint(); };
      const act = (e) => (opts.multi && (e.ctrlKey || e.metaKey) ? toggle() : pick());
      cells.push(h('div', { class: `cal2-cell${inMonth ? '' : ' out'}${isToday ? ' today' : ''}${isSel ? ' sel' : ''}${evs.length ? ' has' : ''}${picks.has(iso(d)) ? ' picked' : ''}`,
        role: 'button', tabindex: inMonth ? 0 : -1, 'aria-label': `${DOW_LONG[d.getUTCDay()]} ${fmt(d)}${picks.has(iso(d)) ? ', đã chọn' : ''}${evs.length ? `, ${evs.length} ${opts.detailWord}` : ''}`,
        onclick: inMonth ? act : null, onkeydown: inMonth ? (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); act(e); } } : null },
        h('div', { class: 'cal2-cellhead' },
          h('span', { class: 'cal2-date' }, String(d.getUTCDate())),
          inMonth && opts.onAddOn ? h('button', { type: 'button', class: 'cal2-add', 'aria-label': `Thêm buổi ngày ${fmt(d)}`, onclick: (e) => { e.stopPropagation(); opts.onAddOn(d); } }, '+ Thêm') : null),
        evs.slice(0, MAX_CARDS).map(opts.miniOf),
        evs.length > MAX_CARDS ? h('button', { type: 'button', class: 'cal2-more', onclick: (e) => { e.stopPropagation(); showMore(d, evs, e.currentTarget); } },
          `Xem thêm ${evs.length - MAX_CARDS} ${opts.moreWord ?? 'lớp'}`) : null));
    }
    grid.replaceChildren(...DOW_HEAD.map((x, i) => h('div', { class: `cal2-dowh${i === todayCol ? ' today' : ''}` }, x)), ...cells);
    paintDetail();
    paintPickbar();
    side.replaceChildren(...(opts.sidebarOf?.(ym, program) ?? []));
  }

  const exportBtn = opts.onExport ? h('button', { type: 'button', class: 'cal-export', title: 'Tải lịch tháng đang xem ra Excel (khổ A4 nằm ngang, sẵn sàng để in)' }, icon('download'), h('span', {}, 'Xuất Excel')) : null;
  exportBtn?.addEventListener('click', async () => {
    exportBtn.disabled = true;
    try { await opts.onExport({ ym: `${month.getUTCFullYear()}-${String(month.getUTCMonth() + 1).padStart(2, '0')}`, program }); }
    catch (e) { toast(e.message, true); } finally { exportBtn.disabled = false; }
  });
  const addBtn = opts.onAdd ? h('button', { type: 'button', class: 'primary cal-add-main', title: 'Thêm buổi giảng mới' }, '+ Thêm lịch') : null;
  addBtn?.addEventListener('click', () => opts.onAdd([...picks].sort()));
  const nav = (n) => () => {
    month = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + n, 1));
    selected = month.getUTCFullYear() === today.getUTCFullYear() && month.getUTCMonth() === today.getUTCMonth() ? today : month;
    paint();
  };
  const root = h('div', {},
    h('div', { class: 'cal2' },
      h('section', { class: 'cal2-main' },
        h('div', { class: 'cal2-toolbar' },
          h('h1', { class: 'cal2-name' }, opts.title),
          progSel, search, h('span', { class: 'cal2-spacer' }), opts.onExport ? exportBtn : null, addBtn),
        h('div', { class: 'cal2-monthbar' },
          h('div', { class: 'cal2-nav' },
            h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Tháng trước', onclick: nav(-1) }, '‹'),
            h('div', { class: 'cal-pick-wrap' }, pickBtn, pop),
            h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Tháng sau', onclick: nav(1) }, '›')),
          h('button', { type: 'button', class: 'cal2-todaybtn', onclick: () => { month = monthStart(today); selected = today; paint(); } }, 'Hôm nay')),
        h('div', { class: 'cal-legend muted small' }, opts.legend),
        pickbar,
        grid,
        opts.emptyNote ?? null),
      side),
    h('section', { class: 'cal cal-day-panel' }, detail));
  paint();
  root.goto = (isoDate) => { const d = parse(isoDate); if (d) { month = monthStart(d); selected = d; paint(); } };
  root.repaint = paint;
  root.clearPicks = () => { picks.clear(); };
  return root;
}

// ---------- Lịch khai giảng ----------
function openingCalendar(state) {
  const all = state.classes.map((c) => ({ c, ...openingShift(c) }));
  const classes = all.filter((x) => x.c.start_date);
  const noDate = all.filter((x) => !x.c.start_date);
  const sorter = (a, b) => (SHIFT_ORDER[a.shift] ?? 9) - (SHIFT_ORDER[b.shift] ?? 9) || classDisplayName(a.c).localeCompare(classDisplayName(b.c));
  return monthCalendar({
    title: 'Lịch khai giảng',
    programs: [...new Set(classes.map((x) => x.c.program).filter(Boolean))].sort(),
    eventsOn: (d, program) => classes.filter((x) => (!program || x.c.program === program) && x.c.start_date === iso(d)).sort(sorter),
    countIn: (ym, program) => classes.filter((x) => (!program || x.c.program === program) && x.c.start_date?.startsWith(ym)).length,
    textOf: ({ c }) => `${classDisplayName(c)} ${c.code ?? ''} ${PROGRAM_NAMES[c.program] ?? ''}`,
    countWord: 'khai giảng', detailWord: 'lớp khai giảng',
    legend: [SHIFT_KEYS.map((k) => h('span', {}, h('i', { class: `lg sh-${k}` }), SHIFT_LABEL[k])), h('span', {}, 'Bấm một ngày để xem chi tiết')],
    miniOf: ({ c, shift }) => miniCard({ cls: `sh-${shift ?? 'none'}`, time: SHIFT_LABEL[shift] ?? 'Chưa rõ ca', chip: c.delivery_mode,
      title: classDisplayName(c), sub: PROGRAM_NAMES[c.program] ?? c.program ?? '', tip: `Khai giảng · ${classDisplayName(c)} · ${SHIFT_LABEL[shift] ?? 'chưa rõ ca'}` }),
    cardOf: ({ c, shift, source }) => h('a', { class: `cal-ev open sh-${shift ?? 'none'}`, href: `#/c/${c.id}/dashboard`, title: c.code },
      h('div', { class: 'cal-ev-top' }, h('span', { class: 'cal-time', title: source ? `Ca ${SHIFT_NOTE[source]}` : '' }, SHIFT_LABEL[shift] ?? 'Chưa rõ ca'),
        h('span', { class: 'cal-tag' }, 'Khai giảng')),
      h('div', { class: 'cal-ev-title' }, classDisplayName(c)),
      h('div', { class: 'cal-ev-sub' }, PROGRAM_NAMES[c.program] ?? c.program ?? ''),
      h('div', { class: 'cal-ev-meta' }, icon('students'), `${c.delivery_mode ?? '—'} · ${segLabel(c)}`),
      c.days_of_week ? h('div', { class: 'cal-ev-meta' }, icon('calendar'), `Thứ học: ${formatDays(c.days_of_week)}`) : null),
    sidebarOf: (ym, program) => {
      const list = noDate.filter((x) => !program || x.c.program === program);
      return [h('section', { class: 'cal2-sec' },
        h('div', { class: 'cal2-sec-head' }, h('b', {}, 'Chưa có ngày khai giảng'), h('span', { class: 'cal2-count' }, String(list.length))),
        list.slice(0, 12).map(({ c }) => h('a', { class: 'cal2-side-item', href: `#/c/${c.id}/dashboard`, title: c.code },
          h('b', {}, classDisplayName(c)), h('small', {}, PROGRAM_NAMES[c.program] ?? c.program ?? ''))),
        list.length ? null : h('p', { class: 'muted small' }, 'Lớp nào cũng đã có ngày khai giảng.'))];
    },
  });
}

// ---------- Lịch giảng dạy ----------
const NOTE_CLASS = (note) => (/khai\s*gi[ảa]ng/i.test(note ?? '') ? 'note-open' : /b[ếe]\s*gi[ảa]ng/i.test(note ?? '') ? 'note-close' : '');
// Loại buổi quyết định màu như lịch Excel mẫu: B2C xanh dương · B2B đỏ · Khai giảng xanh lá · Bế giảng cam
const KIND_LABEL = { b2c: 'B2C', b2b: 'B2B', open: 'Khai giảng', close: 'Bế giảng' };
function kindOf(r) {
  const t = `${r.note ?? ''} ${r.content ?? ''}`;
  if (/khai\s*gi[ảa]ng/i.test(t)) return 'open';
  if (/b[ếe]\s*gi[ảa]ng/i.test(t)) return 'close';
  return String(r.segment ?? '').toUpperCase() === 'B2B' ? 'b2b' : 'b2c';
}
const canEditSchedule = (u) => u?.role === 'admin' || (u?.role !== 'guest' && u?.can_all_classes === true);

function teachingCalendar(state, initialRows) {
  const rows = [...initialRows];
  const byId = new Map(state.classes.map((c) => [c.id, c]));
  const editor = canEditSchedule(state.user);
  const label = (r) => (byId.has(r.class_id) ? classDisplayName(byId.get(r.class_id)) : r.short_code);
  const sorter = (a, b) => (SHIFT_ORDER[a.shift] ?? 9) - (SHIFT_ORDER[b.shift] ?? 9) || label(a).localeCompare(label(b)) || (a.session_no ?? 0) - (b.session_no ?? 0);
  const programOf = (r) => r.program ?? /^[A-Z]+/.exec(r.short_code)?.[0] ?? '';
  const instructors = () => [...new Set(rows.map((r) => r.instructor).filter(Boolean))];
  const reload = async (isoDate) => {
    try { rows.splice(0, rows.length, ...(await get('/api/schedule/teaching'))); } catch (e) { toast(e.message, true); }
    cal.clearPicks();
    if (isoDate) cal.goto(isoDate); else cal.repaint();
  };
  const openForm = (extra = {}) => openScheduleForm({ classes: state.classes, instructors: instructors(), onSaved: reload, ...extra });
  const tipOf = (r) => `${label(r)}${r.session_no ? ` · buổi ${r.session_no}` : ''}${r.content ? ` · ${r.content}` : ''}${r.instructor ? ` · GV: ${r.instructor}` : ''}${r.planned ? ' · lịch dự kiến' : ''}`;
  const miniOf = (r) => {
    const k = kindOf(r); const oc = k === 'open' || k === 'close';
    return miniCard({
      cls: `kind-${k}`, time: SHIFT_LABEL[r.shift] ?? 'Chưa rõ ca', chip: oc ? KIND_LABEL[k] : (r.mode ?? null),
      title: `${label(r)}${r.session_no ? ` · Buổi ${r.session_no}` : ''}${r.planned ? ' *' : ''}`,
      sub: oc ? null : r.content, tip: tipOf(r),
    });
  };

  // ---- Khung GHI CHÚ của tháng (ai cũng xem, người được sửa có nút Sửa)
  const notesCache = new Map();
  const notesBody = h('div', { class: 'cal-notes-body' });
  let notesMonth = '';
  const paintNotes = () => {
    const txt = notesCache.get(notesMonth);
    notesBody.replaceChildren(txt ? h('div', { class: 'cal-notes-text' }, txt) : h('span', { class: 'muted small' }, txt === undefined ? 'Đang tải…' : 'Chưa có ghi chú cho tháng này.'));
  };
  const notesBox = h('section', { class: 'cal2-sec' },
    h('div', { class: 'cal2-sec-head' }, h('b', {}, 'GHI CHÚ'),
      editor ? h('button', { type: 'button', class: 'cal-edit', onclick: () => openNotesForm({ month: notesMonth, body: notesCache.get(notesMonth) ?? '', onSaved: (v) => { notesCache.set(notesMonth, v); paintNotes(); } }) }, 'Sửa') : null),
    notesBody,
    h('div', { class: 'cal2-slots-title' }, 'Chương trình · khung giờ học'),
    h('ul', { class: 'cal2-slots' }, TIME_SLOTS.map(([name, time, freq]) => h('li', {}, h('b', {}, name), h('span', {}, `${time} · ${freq}`)))));
  const loadNotes = async (ym) => {
    notesMonth = ym; paintNotes();
    if (notesCache.has(ym)) return;
    try { const r = await get(`/api/schedule/notes?month=${ym}`); notesCache.set(ym, r.body ?? ''); } catch { notesCache.set(ym, ''); }
    if (notesMonth === ym) paintNotes();
  };

  const cal = monthCalendar({
    title: 'Lịch giảng dạy',
    programs: [...new Set(rows.map(programOf).filter(Boolean))].sort(),
    eventsOn: (d, program) => rows.filter((r) => r.session_date === iso(d) && (!program || programOf(r) === program)).sort(sorter),
    countIn: (ym, program) => rows.filter((r) => r.session_date.startsWith(ym) && (!program || programOf(r) === program)).length,
    textOf: (r) => `${label(r)} ${r.short_code} ${r.content ?? ''} ${r.instructor ?? ''} ${r.note ?? ''}`,
    countWord: 'buổi', detailWord: 'buổi học', moreWord: 'buổi',
    legend: [Object.entries(KIND_LABEL).map(([k, v]) => h('span', { class: `kind-${k}` }, h('i', { class: 'lg' }), v)),
      h('span', {}, editor ? 'Giữ Ctrl + bấm để chọn nhiều ngày rồi “Thêm lịch”' : 'Bấm một ngày để xem chi tiết'),
      h('span', {}, 'Từ 1/2027 lịch nhập ngay trong webapp (trước đó lấy từ Google Sheet) · * = lịch dự kiến')],
    onExport: exportTeaching,
    multi: editor,
    onAdd: editor ? (dates) => (dates?.length
      ? openMultiForm({ classes: state.classes, dates, instructors: instructors(), existing: rows.filter((r) => r.session_no).map((r) => ({ short_code: r.short_code, session_date: r.session_date, session_no: r.session_no })), onSaved: reload })
      : openForm()) : null,
    onAddOn: editor ? (d) => openForm({ date: iso(d) }) : null,
    detailExtra: editor ? (d) => h('button', { type: 'button', class: 'cal-edit', onclick: () => openForm({ date: iso(d) }) }, '+ Thêm buổi ngày này') : null,
    miniOf,
    cardOf: (r) => {
      const card = h(byId.has(r.class_id) ? 'a' : 'div', { class: `cal-ev open sh-${r.shift ?? 'none'} kind-${kindOf(r)}`, href: byId.has(r.class_id) ? `#/c/${r.class_id}/dashboard` : null, title: r.class_code ?? r.short_code },
        h('div', { class: 'cal-ev-top' }, h('span', { class: 'cal-time' }, SHIFT_LABEL[r.shift] ?? 'Chưa rõ ca'),
          r.note ? h('span', { class: `cal-tag ${NOTE_CLASS(r.note)}` }, r.note) : null,
          r.planned ? h('span', { class: 'cal-tag', title: 'Tự sinh từ ngày khai giảng, chưa có lịch thật' }, 'Dự kiến') : null),
        h('div', { class: 'cal-ev-title' }, label(r), r.session_no ? h('span', { class: 'muted small' }, ` · Buổi ${r.session_no}`) : null),
        r.content ? h('div', { class: 'cal-ev-sub' }, r.content) : null,
        h('div', { class: 'cal-ev-meta' }, icon('students'), `${r.mode ?? '—'}${r.segment ? ` · ${r.segment}` : ''}`),
        h('div', { class: 'cal-ev-meta muted' }, r.instructor ? `GV: ${r.instructor}` : 'GV: chờ phân công'));
      if (!editor || !(r.manual || r.planned)) return card;
      return h('div', { class: 'cal-ev-wrap' }, card,
        h('button', { type: 'button', class: 'cal-edit', onclick: () => openForm({ row: r }) }, r.planned ? 'Chốt & sửa' : 'Sửa'));
    },
    sidebarOf: (ym) => { loadNotes(ym); return [notesBox]; },
    emptyNote: rows.length ? null : h('p', { class: 'muted small cal-empty-note' },
      editor ? 'Chưa có buổi học nào. Bấm “+ Thêm lịch” để nhập lịch giảng.' : 'Chưa có buổi học nào.'),
  });
  return cal;
}

// Tải file Excel lịch tháng (máy chủ dựng, khổ A4 nằm ngang) về máy
async function exportTeaching({ ym, program }) {
  const res = await fetch(`/api/schedule/teaching/export?month=${ym}${program ? `&program=${encodeURIComponent(program)}` : ''}`, { credentials: 'same-origin' });
  if (!res.ok) { let msg = `Lỗi ${res.status}`; try { msg = (await res.json()).error || msg; } catch { /* không có body */ } throw new Error(msg); }
  const a = h('a', { href: URL.createObjectURL(await res.blob()), download: `lich-giang-${ym}${program ? `-${program}` : ''}.xlsx` });
  document.body.append(a); a.click(); a.remove();
  toast('Đã tải lịch giảng tháng ' + ym.slice(5) + '/' + ym.slice(0, 4));
}

const TABS = [['open', 'Lịch khai giảng'], ['teach', 'Lịch giảng dạy']];

export async function renderSchedule({ state }) {
  const body = h('div', {});
  const tabsEl = h('div', { class: 'chips cal-tabs', role: 'tablist', 'aria-label': 'Loại lịch' });
  const cache = {};
  let current = 'open';
  async function show(key) {
    current = key;
    for (const b of tabsEl.children) { const on = b.dataset.tab === key; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); }
    if (!cache[key]) {
      if (key === 'open') cache[key] = openingCalendar(state);
      else {
        body.replaceChildren(h('p', { class: 'muted' }, 'Đang tải lịch giảng dạy…'));
        try { cache[key] = teachingCalendar(state, await get('/api/schedule/teaching')); }
        catch (e) { body.replaceChildren(h('p', { class: 'error' }, e.message)); return; }
      }
    }
    if (current === key) body.replaceChildren(cache[key]);
  }
  for (const [key, label] of TABS) {
    tabsEl.append(h('button', { type: 'button', class: 'chip', role: 'tab', 'data-tab': key, onclick: () => show(key) }, label));
  }
  await show('open');
  return h('div', {}, tabsEl, body);
}
