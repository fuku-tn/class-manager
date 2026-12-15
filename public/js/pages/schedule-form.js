// Popup nhập lịch giảng ngay trong webapp (từ 1/2027): tab "Một buổi" (thêm/sửa/xóa một buổi) và tab "Cả chuỗi" (chọn lớp, ngày bắt đầu, các thứ,
// số buổi → xem trước danh sách ngày rồi tạo). Chỉ admin và tài khoản "Sửa mọi lớp" thấy nút mở popup; máy chủ kiểm lại quyền.
import { post, put, del } from '../api.js';
import { h, toast, closeOnBackdrop, confirmModal } from '../ui.js';
import { classDisplayName } from '../class-filter.mjs';

const SHIFTS = [['evening', 'Tối (T)'], ['afternoon', 'Chiều (C)'], ['morning', 'Sáng (S)'], ['full_day', 'Cả ngày']];
const MODES = ['Off', 'Online', 'Hybrid'];
const WEEKDAYS = [[1, 'T2'], [2, 'T3'], [3, 'T4'], [4, 'T5'], [5, 'T6'], [6, 'T7'], [7, 'CN']];
const OTHER = '__other';
const DOW = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

const field = (label, input, { full = false, hint = null } = {}) =>
  h('div', { class: 'form-row', style: full ? 'grid-column:1/-1' : null }, h('label', {}, label), input, hint ? h('small', { class: 'muted' }, hint) : null);

// opts: { classes, instructors[], row?: dòng đang sửa, date?: 'yyyy-mm-dd' gợi ý, onSaved(dateIso) }
export function openScheduleForm({ classes, instructors = [], row = null, date = null, onSaved }) {
  const editing = !!row;
  const sortedClasses = [...classes].filter((c) => c.short_code).sort((a, b) => classDisplayName(b).localeCompare(classDisplayName(a), 'vi', { numeric: true }));
  let tab = 'one';

  // ---- Phần dùng chung
  const classSel = h('select', { id: 'sf-class', 'aria-label': 'Lớp' },
    h('option', { value: '' }, '— Chọn lớp —'),
    sortedClasses.map((c) => h('option', { value: String(c.id) }, classDisplayName(c))),
    h('option', { value: OTHER }, 'Khác (nhập tên — vd công ty B2B)'));
  const labelIn = h('input', { type: 'text', maxlength: 60, placeholder: 'Vd: Bosch, Heineken…', 'aria-label': 'Tên khóa hoặc công ty', hidden: true });
  const shiftSel = h('select', { 'aria-label': 'Ca' }, SHIFTS.map(([v, l]) => h('option', { value: v }, l)));
  const modeSel = h('select', { 'aria-label': 'Hình thức' }, MODES.map((m) => h('option', { value: m }, m)));
  const segSel = h('select', { 'aria-label': 'Loại' }, h('option', { value: 'B2C' }, 'B2C'), h('option', { value: 'B2B' }, 'B2B'));
  const dl = h('datalist', { id: 'sf-instructors' }, [...new Set(['Bùi Trường Sơn', 'Phạm Hoài An', ...instructors])].map((n) => h('option', { value: n })));
  const instIn = h('input', { type: 'text', maxlength: 80, list: 'sf-instructors', placeholder: 'Để trống = giảng viên mặc định', 'aria-label': 'Giảng viên' });
  const err = h('div', { class: 'error', role: 'alert' });

  classSel.addEventListener('change', () => {
    labelIn.hidden = classSel.value !== OTHER;
    const c = classes.find((x) => String(x.id) === classSel.value);
    if (c) { if (c.shift && SHIFTS.some(([v]) => v === c.shift)) shiftSel.value = c.shift; segSel.value = c.is_b2b ? 'B2B' : 'B2C'; }
    if (classSel.value === OTHER) segSel.value = 'B2B';
  });

  // ---- Tab "Một buổi"
  const dateIn = h('input', { type: 'date', 'aria-label': 'Ngày' });
  const noIn = h('input', { type: 'number', min: 1, max: 99, 'aria-label': 'Buổi số' });
  const contentIn = h('input', { type: 'text', maxlength: 200, placeholder: 'Để trống = lấy theo giáo trình của lớp', 'aria-label': 'Nội dung' });
  const noteSel = h('select', { 'aria-label': 'Đánh dấu' }, h('option', { value: '' }, 'Buổi học thường'), h('option', { value: 'Khai giảng' }, 'Khai giảng'), h('option', { value: 'Bế giảng' }, 'Bế giảng'));

  // ---- Tab "Cả chuỗi"
  const startIn = h('input', { type: 'date', 'aria-label': 'Ngày bắt đầu' });
  const countIn = h('input', { type: 'number', min: 1, max: 60, value: '12', 'aria-label': 'Số buổi' });
  const firstNoIn = h('input', { type: 'number', min: 1, max: 99, value: '1', 'aria-label': 'Buổi bắt đầu' });
  const dayBoxes = WEEKDAYS.map(([v, l]) => ({ v, box: h('input', { type: 'checkbox', value: String(v), 'aria-label': l }) }));
  const openChk = h('input', { type: 'checkbox', checked: true });
  const closeChk = h('input', { type: 'checkbox', checked: true });
  const preview = h('div', { class: 'sf-preview muted small', 'aria-live': 'polite' }, 'Chọn lớp, ngày bắt đầu, các thứ rồi bấm “Xem trước”.');

  if (row) {
    const c = classes.find((x) => x.id === row.class_id);
    classSel.value = c ? String(c.id) : OTHER;
    labelIn.hidden = !!c; labelIn.value = c ? '' : row.short_code;
    dateIn.value = row.session_date; noIn.value = row.session_no ?? ''; contentIn.value = row.planned ? '' : (row.content ?? '');
    shiftSel.value = row.shift ?? 'evening'; modeSel.value = row.mode ?? 'Off'; segSel.value = row.segment ?? 'B2C';
    instIn.value = row.instructor ?? ''; noteSel.value = ['Khai giảng', 'Bế giảng'].includes(row.note) ? row.note : '';
  } else {
    dateIn.value = date ?? ''; startIn.value = date ?? '';
    shiftSel.value = 'evening'; modeSel.value = 'Off';
  }

  const courseBody = () => (classSel.value === OTHER ? { label: labelIn.value } : { class_id: classSel.value });
  const commonBody = () => ({ ...courseBody(), shift: shiftSel.value, mode: modeSel.value, segment: segSel.value, instructor: instIn.value });

  const common = h('div', { class: 'form-2' },
    field('Lớp / Khóa', h('div', { class: 'sf-stack' }, classSel, labelIn)),
    field('Ca', shiftSel),
    field('Hình thức', modeSel),
    field('Loại', segSel),
    field('Giảng viên', instIn, { full: true }));

  const onePane = h('div', { class: 'form-2' },
    field('Ngày', dateIn), field('Buổi số', noIn),
    field('Nội dung buổi', contentIn, { full: true }),
    field('Đánh dấu', noteSel, { full: true }));
  const seriesPane = h('div', { class: 'form-2' },
    field('Ngày bắt đầu', startIn), field('Số buổi', countIn),
    field('Buổi bắt đầu từ số', firstNoIn),
    h('div', { class: 'form-row' }, h('label', {}, 'Các thứ học'),
      h('div', { class: 'sf-days' }, dayBoxes.map(({ v, box }) => h('label', { class: 'sf-day' }, box, h('span', {}, WEEKDAYS[v - 1][1]))))),
    h('div', { class: 'form-row', style: 'grid-column:1/-1' },
      h('label', { class: 'sf-check' }, openChk, h('span', {}, 'Buổi đầu là “Khai giảng”')),
      h('label', { class: 'sf-check' }, closeChk, h('span', {}, 'Buổi cuối là “Bế giảng”'))),
    h('div', { style: 'grid-column:1/-1' }, preview));
  seriesPane.hidden = true;

  const tabBtn = (key, label) => h('button', { type: 'button', class: 'chip', role: 'tab', 'data-tab': key, onclick: () => setTab(key) }, label);
  const tabs = editing ? null : h('div', { class: 'chips cal-tabs', role: 'tablist', 'aria-label': 'Cách nhập' }, tabBtn('one', 'Một buổi'), tabBtn('series', 'Cả chuỗi'));
  const previewBtn = h('button', { type: 'button' }, 'Xem trước');
  const submitBtn = h('button', { type: 'submit', class: 'primary' }, 'Lưu');
  function setTab(key) {
    tab = key;
    onePane.hidden = key !== 'one'; seriesPane.hidden = key !== 'series';
    previewBtn.hidden = key !== 'series';
    submitBtn.textContent = key === 'one' ? 'Lưu buổi' : 'Tạo lịch';
    for (const b of tabs?.children ?? []) { const on = b.dataset.tab === key; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); }
    err.textContent = '';
  }

  const seriesBody = () => ({
    ...commonBody(), start_date: startIn.value, count: Number(countIn.value), first_no: Number(firstNoIn.value) || 1,
    weekdays: dayBoxes.filter((x) => x.box.checked).map((x) => x.v), mark_open: openChk.checked, mark_close: closeChk.checked,
  });
  previewBtn.addEventListener('click', async () => {
    err.textContent = '';
    try {
      const out = await post('/api/schedule/teaching/series', { ...seriesBody(), dry_run: true });
      const fmt = (iso) => `${DOW[new Date(`${iso}T00:00:00Z`).getUTCDay()]} ${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
      preview.replaceChildren(h('b', {}, `${out.items.length} buổi:`), ' ',
        out.items.map((x) => `${fmt(x.date)} (B${x.no}${x.note ? ` · ${x.note}` : ''})`).join(' · '));
    } catch (e) { err.textContent = e.message; }
  });

  const close = () => { back.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const deleteBtn = editing && row.manual ? h('button', { type: 'button', class: 'danger', onclick: async () => {
    if (!(await confirmModal('Xóa buổi này khỏi lịch giảng?'))) return;
    try { await del(`/api/schedule/teaching/${row.id}`); close(); toast('Đã xóa buổi'); onSaved?.(row.session_date); } catch (e) { err.textContent = e.message; }
  } }, 'Xóa buổi') : null;

  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault(); err.textContent = '';
    submitBtn.disabled = true;
    try {
      if (tab === 'one') {
        const body = { ...commonBody(), date: dateIn.value, session_no: noIn.value, content: contentIn.value, note: noteSel.value };
        if (editing) await put(`/api/schedule/teaching/${row.id}`, body); else await post('/api/schedule/teaching', body);
        toast(editing ? 'Đã cập nhật buổi học' : 'Đã thêm buổi học');
        close(); onSaved?.(dateIn.value);
      } else {
        const out = await post('/api/schedule/teaching/series', seriesBody());
        toast(`Đã tạo ${out.inserted} buổi${out.skipped ? `, bỏ qua ${out.skipped} buổi đã có` : ''}`);
        close(); onSaved?.(startIn.value);
      }
    } catch (ex) { err.textContent = ex.message; } finally { submitBtn.disabled = false; }
  } },
    h('h2', {}, editing ? 'Sửa buổi giảng' : 'Thêm lịch giảng'),
    tabs, common, onePane, seriesPane, dl, err,
    h('div', { class: 'actions' }, deleteBtn, h('span', { style: 'flex:1' }), h('button', { type: 'button', onclick: close }, 'Hủy'), previewBtn, submitBtn));
  const back = h('div', { class: 'modal-back' }, h('div', { class: 'modal sf-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Nhập lịch giảng' }, form));
  closeOnBackdrop(back, close);
  document.addEventListener('keydown', onKey);
  document.body.append(back);
  setTab('one');
  classSel.focus();
}

// Hộp sửa khung GHI CHÚ của tháng
export function openNotesForm({ month, body, onSaved }) {
  const ta = h('textarea', { rows: 8, maxlength: 2000, 'aria-label': 'Ghi chú tháng', placeholder: 'Vd: • Bosch: Sáng 9h – 11h30; Chiều 13h30 – 16h00' });
  ta.value = body ?? '';
  const err = h('div', { class: 'error', role: 'alert' });
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault();
    try { await put('/api/schedule/notes', { month, body: ta.value }); toast('Đã lưu ghi chú'); close(); onSaved?.(ta.value.trim()); } catch (ex) { err.textContent = ex.message; }
  } }, h('h2', {}, `Ghi chú tháng ${month.slice(5)}/${month.slice(0, 4)}`), h('div', { class: 'form-row' }, ta), err,
    h('div', { class: 'actions' }, h('button', { type: 'button', onclick: close }, 'Hủy'), h('button', { type: 'submit', class: 'primary' }, 'Lưu')));
  const back = h('div', { class: 'modal-back' }, h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' }, form));
  closeOnBackdrop(back, close);
  document.addEventListener('keydown', onKey);
  document.body.append(back);
  ta.focus();
}
