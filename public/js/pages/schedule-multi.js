// Popup "Thêm lịch cho nhiều ngày" (giữ Ctrl + bấm các ngày trong lịch giảng → "Thêm lịch"): mỗi ngày đã chọn là một dòng
// (lớp · ca · buổi số · nội dung · loại · khai/bế giảng); buổi số tự đánh theo lớp (nối tiếp buổi đã có trong lịch);
// điền nhanh: thanh "Điền cho tất cả", nút ↓ (copy xuống các dòng dưới) và tay nắm kéo thả (kéo từ dòng này xuống các dòng dưới như Excel).
// Chỉ admin và tài khoản "Sửa mọi lớp" mở được; máy chủ (POST /api/schedule/teaching/batch) kiểm lại quyền.
import { post } from '../api.js';
import { h, toast, closeOnBackdrop } from '../ui.js';
import { classDisplayName } from '../class-filter.mjs';

const SHIFTS = [['evening', 'Tối'], ['afternoon', 'Chiều'], ['morning', 'Sáng'], ['full_day', 'Cả ngày']];
const MODES = ['Off', 'Online', 'Hybrid'];
const MARKS = [['', 'Không'], ['Khai giảng', 'Khai giảng'], ['Bế giảng', 'Bế giảng']];
const OTHER = '__other';
const DOW = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const dayLabel = (iso) => `${DOW[new Date(`${iso}T00:00:00Z`).getUTCDay()]} ${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const sel = (opts, label, extra = {}) => h('select', { 'aria-label': label, ...extra }, opts.map(([v, l]) => h('option', { value: v }, l)));

// opts: { classes, dates[] ('yyyy-mm-dd'), existing[] (các dòng lịch đã có, để đánh buổi số nối tiếp), instructors[], onSaved(firstDate) }
export function openMultiForm({ classes, dates, existing = [], instructors = [], onSaved }) {
  const days = [...new Set(dates)].sort();
  const classOpts = [['', '— Chọn lớp —'], ...[...classes].filter((c) => c.short_code)
    .sort((a, b) => classDisplayName(b).localeCompare(classDisplayName(a), 'vi', { numeric: true })).map((c) => [String(c.id), classDisplayName(c)]), [OTHER, 'Khác (tên công ty…)']];
  const classById = new Map(classes.map((c) => [String(c.id), c]));
  const shortOf = (r) => (r.cls === OTHER ? r.label.trim() : classById.get(r.cls)?.short_code ?? '');

  // Trạng thái mỗi dòng (theo ngày); el = các ô nhập của dòng
  let rows = days.map((date) => ({ date, cls: '', label: '', shift: 'evening', no: '', noEdited: false, content: '', seg: 'B2C', mark: '', el: {} }));

  // Buổi số tự động: theo từng lớp, theo thứ tự ngày; bắt đầu sau buổi lớn nhất đã có TRƯỚC ngày đó (trong lịch hoặc dòng phía trên)
  function renumber() {
    const last = new Map();
    for (const r of rows) {
      const key = shortOf(r);
      if (!key) { if (!r.noEdited) r.no = ''; continue; }
      const prior = Math.max(0, ...existing.filter((e) => e.short_code === key && e.session_date < r.date && e.session_no).map((e) => e.session_no));
      if (!r.noEdited) r.no = Math.max(prior, last.get(key) ?? 0) + 1;
      last.set(key, Math.max(Number(r.no) || 0, last.get(key) ?? 0));
    }
  }
  function sync() {
    for (const r of rows) {
      const e = r.el; if (!e.cls) continue;
      e.cls.value = r.cls; e.label.hidden = r.cls !== OTHER; e.label.value = r.label; e.shift.value = r.shift;
      e.no.value = r.no === '' ? '' : String(r.no); e.content.value = r.content; e.seg.value = r.seg; e.mark.value = r.mark;
    }
    count.textContent = `${rows.length} ngày`;
  }
  // Chọn lớp → gợi ý ca và loại theo lớp
  function applyClass(r, id) {
    r.cls = id;
    const c = classById.get(id);
    if (c) { if (c.shift && SHIFTS.some(([v]) => v === c.shift)) r.shift = c.shift; r.seg = c.is_b2b ? 'B2B' : 'B2C'; }
    if (id === OTHER) r.seg = 'B2B';
    r.noEdited = false;
  }
  const copyDown = (from, to) => {   // copy lớp/ca/loại/nội dung của dòng from sang các dòng from+1..to, buổi số tự nối tiếp
    const s = rows[from];
    for (let k = from + 1; k <= to && k < rows.length; k++) {
      Object.assign(rows[k], { cls: s.cls, label: s.label, shift: s.shift, seg: s.seg, content: s.content, mark: '', noEdited: false });
    }
    renumber(); sync();
  };

  // ---- Thanh "Điền cho tất cả"
  const qClass = sel(classOpts, 'Lớp cho tất cả');
  const qLabel = h('input', { type: 'text', maxlength: 60, placeholder: 'Tên công ty…', 'aria-label': 'Tên công ty', hidden: true });
  const qShift = sel(SHIFTS, 'Ca cho tất cả');
  const qSeg = sel([['B2C', 'B2C'], ['B2B', 'B2B']], 'Loại cho tất cả');
  const qContent = h('input', { type: 'text', maxlength: 200, placeholder: 'Nội dung chung (để trống = theo giáo trình)', 'aria-label': 'Nội dung chung' });
  const qMark = sel([['', 'Không đánh dấu'], ['first', 'Buổi đầu = Khai giảng'], ['last', 'Buổi cuối = Bế giảng'], ['both', 'Đầu = Khai giảng, cuối = Bế giảng']], 'Đánh dấu');
  qClass.addEventListener('change', () => {
    qLabel.hidden = qClass.value !== OTHER;
    const c = classById.get(qClass.value);
    if (c?.shift && SHIFTS.some(([v]) => v === c.shift)) qShift.value = c.shift;
    qSeg.value = qClass.value === OTHER || c?.is_b2b ? 'B2B' : 'B2C';
  });
  const fillAll = h('button', { type: 'button', class: 'primary', onclick: () => {
    if (!qClass.value) { err.textContent = 'Chọn lớp (hoặc "Khác") ở thanh điền nhanh trước'; return; }
    err.textContent = '';
    rows.forEach((r, i) => {
      Object.assign(r, { cls: qClass.value, label: qLabel.value, shift: qShift.value, seg: qSeg.value, content: qContent.value, noEdited: false,
        mark: (['first', 'both'].includes(qMark.value) && i === 0) ? 'Khai giảng' : (['last', 'both'].includes(qMark.value) && i === rows.length - 1) ? 'Bế giảng' : '' });
    });
    renumber(); sync();
  } }, 'Điền cho tất cả');
  const modeSel = sel(MODES.map((m) => [m, m]), 'Hình thức');
  const dl = h('datalist', { id: 'sm-instructors' }, [...new Set(['Bùi Trường Sơn', 'Phạm Hoài An', ...instructors])].map((n) => h('option', { value: n })));
  const instIn = h('input', { type: 'text', maxlength: 80, list: 'sm-instructors', placeholder: 'Giảng viên (trống = mặc định)', 'aria-label': 'Giảng viên' });
  const count = h('span', { class: 'muted small' });
  const err = h('div', { class: 'error', role: 'alert' });

  // ---- Bảng các ngày
  const tbody = h('tbody', {});
  function buildRows() {
    tbody.replaceChildren(...rows.map((r, i) => {
      const e = r.el = {
        cls: sel(classOpts, `Lớp ngày ${r.date}`), label: h('input', { type: 'text', maxlength: 60, placeholder: 'Tên', 'aria-label': 'Tên công ty', hidden: true, class: 'sm-label' }),
        shift: sel(SHIFTS, 'Ca'), no: h('input', { type: 'number', min: 1, max: 99, 'aria-label': 'Buổi số', class: 'sm-no' }),
        content: h('input', { type: 'text', maxlength: 200, placeholder: 'Theo giáo trình', 'aria-label': 'Nội dung' }),
        seg: sel([['B2C', 'B2C'], ['B2B', 'B2B']], 'Loại'), mark: sel(MARKS, 'Đánh dấu'),
      };
      e.cls.addEventListener('change', () => { applyClass(r, e.cls.value); renumber(); sync(); });
      e.label.addEventListener('input', () => { r.label = e.label.value; renumber(); sync(); });
      e.shift.addEventListener('change', () => { r.shift = e.shift.value; });
      e.no.addEventListener('input', () => { r.no = e.no.value === '' ? '' : Number(e.no.value); r.noEdited = e.no.value !== ''; if (e.no.value === '') { renumber(); sync(); } });
      e.content.addEventListener('input', () => { r.content = e.content.value; });
      e.seg.addEventListener('change', () => { r.seg = e.seg.value; });
      e.mark.addEventListener('change', () => { r.mark = e.mark.value; });
      const handle = h('button', { type: 'button', class: 'sm-handle', title: 'Kéo xuống các ngày bên dưới để điền giống dòng này', 'aria-label': 'Kéo để điền xuống' }, '⠿');
      handle.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        let to = i;
        const mark = (j) => { to = j; [...tbody.children].forEach((tr, k) => tr.classList.toggle('sm-fill', k > i && k <= j)); };
        const move = (m) => {
          const tr = document.elementFromPoint(m.clientX, m.clientY)?.closest?.('tr[data-i]');
          if (tr) mark(Math.max(i, Number(tr.dataset.i)));
        };
        const up = () => {
          document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up);
          [...tbody.children].forEach((tr) => tr.classList.remove('sm-fill'));
          if (to > i) copyDown(i, to);
        };
        document.addEventListener('pointermove', move); document.addEventListener('pointerup', up);
      });
      const down = h('button', { type: 'button', class: 'sm-down', title: 'Điền xuống tất cả các ngày bên dưới', 'aria-label': 'Điền xuống hết', onclick: () => copyDown(i, rows.length - 1) }, '↓');
      const del = h('button', { type: 'button', class: 'sm-del', title: 'Bỏ ngày này', 'aria-label': `Bỏ ngày ${r.date}`, onclick: () => {
        rows.splice(i, 1);
        if (!rows.length) { close(); return; }
        renumber(); buildRows(); sync();
      } }, '×');
      return h('tr', { 'data-i': String(i) },
        h('td', { class: 'sm-date' }, h('b', {}, dayLabel(r.date))),
        h('td', {}, h('div', { class: 'sf-stack' }, e.cls, e.label)), h('td', {}, e.shift), h('td', {}, e.no), h('td', {}, e.content),
        h('td', {}, e.seg), h('td', {}, e.mark), h('td', { class: 'sm-tools' }, down, handle, del));
    }));
    sync();
  }

  const close = () => { back.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const submit = h('button', { type: 'submit', class: 'primary' }, 'Xác nhận thêm lịch');
  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault(); err.textContent = '';
    const bad = rows.findIndex((r) => !shortOf(r));
    if (bad >= 0) { err.textContent = `Ngày ${dayLabel(rows[bad].date)}: chưa chọn lớp`; return; }
    submit.disabled = true;
    try {
      const items = rows.map((r) => ({
        date: r.date, ...(r.cls === OTHER ? { label: r.label } : { class_id: r.cls }), shift: r.shift, session_no: r.no === '' ? null : r.no,
        content: r.content, mode: modeSel.value, segment: r.seg, note: r.mark, instructor: instIn.value,
      }));
      const out = await post('/api/schedule/teaching/batch', { items });
      toast(`Đã thêm ${out.inserted} buổi${out.skipped ? `, bỏ qua ${out.skipped} buổi đã có` : ''}`);
      close(); onSaved?.(rows[0].date);
    } catch (ex) { err.textContent = ex.message; } finally { submit.disabled = false; }
  } },
    h('h2', {}, 'Thêm lịch cho nhiều ngày ', count),
    h('div', { class: 'sm-quick' },
      h('div', { class: 'sm-quick-title' }, 'Điền nhanh cho tất cả các ngày đã chọn'),
      h('div', { class: 'sm-quick-grid' }, h('div', { class: 'sf-stack sm-q-wide' }, qClass, qLabel), qShift, qSeg, qMark, h('div', { class: 'sm-q-wide' }, qContent), fillAll)),
    h('div', { class: 'form-2 sm-common' },
      h('div', { class: 'form-row' }, h('label', {}, 'Hình thức (cho mọi dòng)'), modeSel),
      h('div', { class: 'form-row' }, h('label', {}, 'Giảng viên (cho mọi dòng)'), instIn)),
    h('div', { class: 'sm-wrap' },
      h('table', { class: 'sm-table' },
        h('colgroup', {}, ['c-date', 'c-cls', 'c-shift', 'c-no', '', 'c-seg', 'c-mark', 'c-tools'].map((c) => h('col', c ? { class: c } : {}))),
        h('thead', {}, h('tr', {}, ['Ngày', 'Lớp', 'Ca', 'Buổi', 'Nội dung', 'Loại', 'Đánh dấu', ''].map((t) => h('th', {}, t)))), tbody)),
    h('p', { class: 'muted small' }, 'Buổi số tự nối tiếp theo từng lớp (sửa tay được). Dùng ↓ hoặc kéo tay nắm ⠿ để điền các dòng dưới giống dòng này.'),
    dl, err,
    h('div', { class: 'actions' }, h('button', { type: 'button', onclick: close }, 'Hủy'), submit));
  const back = h('div', { class: 'modal-back' }, h('div', { class: 'modal sm-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Thêm lịch cho nhiều ngày' }, form));
  closeOnBackdrop(back, close);
  document.addEventListener('keydown', onKey);
  document.body.append(back);
  buildRows();
  qClass.focus();
}
