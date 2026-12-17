// Popup "Nhập điểm nhanh": bảng học viên × bài tập, gõ như Excel (Enter/↑/↓ đổi dòng, Tab sang ô bên cạnh, dán nhiều ô từ Excel), bấm "Xác nhận" một lần.
// Chỉ gửi các ô đã đổi (PUT /scores/batch, có expected chống đè). Dựng DOM bằng h() — không innerHTML.
import { put } from '../api.js';
import { h, toast, closeOnBackdrop } from '../ui.js';
import { assignmentLabel } from '../class-filter.mjs';

const clean = (v) => String(v ?? '').trim().replace(',', '.');
const validScore = (v) => { if (clean(v) === '') return true; const n = Number(clean(v)); return Number.isFinite(n) && n >= 0 && n <= 10; };

// ctx: { cls, base, rows, assignments, scoreAt(enr, aid) → số|null, isManual(enr, aid), onSaved(res) }
export function openScoreGrid(ctx) {
  const { cls, base, rows, assignments } = ctx;
  const inputs = [];   // inputs[r][c] (c theo thứ tự assignments)
  const cellsInfo = new Map();   // input → { row, a, seen }
  let colFilter = '';

  const count = h('span', { class: 'muted small' }, 'Chưa có ô nào thay đổi');
  const err = h('div', { class: 'sg-err', role: 'alert', hidden: true });
  const submit = h('button', { type: 'button', class: 'primary', disabled: true }, 'Xác nhận lưu');
  const colSel = h('select', { 'aria-label': 'Chỉ hiện một bài' },
    h('option', { value: '' }, 'Tất cả các bài'),
    ...assignments.map((a) => h('option', { value: String(a.id) }, assignmentLabel(a, cls) + (a.title && a.title !== assignmentLabel(a, cls) ? ` — ${a.title}` : ''))));

  const changedInputs = () => [...cellsInfo].filter(([el, info]) => clean(el.value) !== (info.seen == null ? '' : String(info.seen)));
  const refreshState = () => {
    let bad = 0; let n = 0;
    for (const [el, info] of cellsInfo) {
      const changed = clean(el.value) !== (info.seen == null ? '' : String(info.seen));
      const ok = validScore(el.value);
      el.classList.toggle('changed', changed && ok);
      el.classList.toggle('invalid', !ok);
      if (changed) { n++; if (!ok) bad++; }
    }
    count.textContent = n ? `${n} ô đã thay đổi` : 'Chưa có ô nào thay đổi';
    err.hidden = !bad;
    err.textContent = bad ? `${bad} ô có điểm không hợp lệ (phải là số từ 0 đến 10) — sửa các ô viền đỏ rồi lưu.` : '';
    submit.disabled = !n || bad > 0;
  };

  const focusCell = (r, c) => { const el = inputs[r]?.[c]; if (el) el.focus(); };
  const visibleCols = () => assignments.map((a, c) => c).filter((c) => !colFilter || String(assignments[c].id) === colFilter);

  function onPaste(e, r, c) {
    const text = e.clipboardData?.getData('text') ?? '';
    if (!/[\t\n]/.test(text.replace(/\r?\n$/, ''))) return;   // một giá trị đơn: để trình duyệt tự dán
    e.preventDefault();
    const grid = text.replace(/\r?\n$/, '').split(/\r?\n/).map((line) => line.split('\t'));
    const cols = visibleCols();
    const start = cols.indexOf(c);
    grid.forEach((cells, i) => cells.forEach((v, j) => {
      const el = inputs[r + i]?.[cols[start + j]];
      if (el) el.value = clean(v);
    }));
    refreshState();
    toast(`Đã dán ${grid.length} dòng × ${grid[0].length} cột — kiểm tra rồi bấm "Xác nhận lưu"`);
  }

  const tbody = h('tbody', {}, rows.map((row, r) => {
    inputs[r] = [];
    return h('tr', { class: row.course_status === 'active' ? '' : 'inactive' },
      h('td', { class: 'sg-name' }, row.full_name, h('div', { class: 'muted small' }, row.student_code)),
      assignments.map((a, c) => {
        const seen = ctx.scoreAt(row.enrollment_id, a.id);
        const el = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', class: `sg-in${seen != null && !ctx.isManual(row.enrollment_id, a.id) ? ' from-file' : ''}`,
          value: seen == null ? '' : String(seen), 'aria-label': `${row.full_name} — ${a.title}`,
          title: seen != null && !ctx.isManual(row.enrollment_id, a.id) ? 'Điểm lấy từ file — gõ điểm mới để ghi đè' : '' });
        inputs[r][c] = el;
        cellsInfo.set(el, { row, a, seen });
        el.addEventListener('input', refreshState);
        el.addEventListener('focus', () => el.select());
        el.addEventListener('paste', (e) => onPaste(e, r, c));
        el.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); focusCell(r + 1, c); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); focusCell(r - 1, c); }
        });
        return h('td', { class: 'sg-cell', 'data-aid': String(a.id) }, el);
      }));
  }));
  const headRow = h('tr', {}, h('th', { class: 'sg-name' }, 'Học viên'),
    assignments.map((a) => h('th', { class: 'sg-col', 'data-aid': String(a.id), title: a.title }, assignmentLabel(a, cls))));
  colSel.addEventListener('change', () => {
    colFilter = colSel.value;
    for (const el of back.querySelectorAll('[data-aid]')) el.hidden = !!colFilter && el.dataset.aid !== colFilter;
  });

  function close() { document.removeEventListener('keydown', onKey); back.remove(); }
  const onKey = (e) => { if (e.key === 'Escape') close(); };

  submit.addEventListener('click', async () => {
    const items = changedInputs().map(([el, info]) => ({ enrollment_id: info.row.enrollment_id, assignment_id: info.a.id, score: clean(el.value), expected: info.seen }));
    if (!items.length) return;
    submit.disabled = true; submit.textContent = 'Đang lưu…';
    try {
      const res = await put(`${base}/scores/batch`, { items });
      ctx.onSaved(res);
      close();
      toast(res.skipped?.length
        ? `Đã lưu ${res.saved} ô. ${res.skipped.length} ô bị bỏ qua (người khác vừa đổi, hoặc điểm lấy từ file Excel không xóa được)`
        : `Đã lưu điểm ${res.saved} ô`, !!res.skipped?.length);
    } catch (e) {
      toast(e.message, true);
      submit.textContent = 'Xác nhận lưu';
      refreshState();
    }
  });

  const form = h('div', { class: 'sg-form' },
    h('h2', {}, 'Nhập điểm nhanh'),
    h('p', { class: 'muted small' }, 'Gõ điểm (0–10) vào các ô như trong Excel: Enter hoặc ↓ xuống học viên kế, Tab sang bài kế. Có thể dán nhiều ô từ Excel (Ctrl+V). Ô đổi sẽ có viền vàng; chỉ những ô đã đổi mới được lưu.'),
    h('div', { class: 'sg-bar' }, colSel, count),
    h('div', { class: 'sg-wrap' }, h('table', { class: 'sg-table' }, h('thead', {}, headRow), tbody)),
    err,
    h('div', { class: 'actions' }, h('button', { type: 'button', onclick: close }, 'Hủy'), submit));
  const back = h('div', { class: 'modal-back' }, h('div', { class: 'modal sg-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Nhập điểm nhanh' }, form));
  closeOnBackdrop(back, close);
  document.addEventListener('keydown', onKey);
  document.body.append(back);
  inputs[0]?.[0]?.focus();
}
