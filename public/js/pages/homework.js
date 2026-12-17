import { get, put } from '../api.js';
import { h, toast, pct, formModal, fmtWhen, fmtScore } from '../ui.js';
import { startLive, LIVE_LABEL } from '../live.js';
import { openScoreGrid } from './score-grid.js';
import { classDisplayName, norm, assignmentLabel, sortAssignments } from '../class-filter.mjs';

const SHORT = { submitted: '✓' };
const LABEL = { submitted: 'Đã nộp' };   // chỉ còn "Đã nộp"; ô trống = chưa nộp. Có điểm = đã nộp

const sameCell = (a, b) => (a?.status ?? null) === (b?.status ?? null) && (a?.note ?? null) === (b?.note ?? null)
  && !!a?.challenge === !!b?.challenge && (a?.by ?? null) === (b?.by ?? null);

// Cách hiển thị ô khi lớp có điểm: cả hai / chỉ điểm / chỉ trạng thái (màu ô luôn theo trạng thái). Nhớ theo trình duyệt.
const MODES = [['both', 'Trạng thái + điểm'], ['score', 'Chỉ điểm'], ['status', 'Chỉ trạng thái']];
const MODE_KEY = 'hwViewMode';
const readMode = () => { try { const m = localStorage.getItem(MODE_KEY); return MODES.some(([k]) => k === m) ? m : 'both'; } catch { return 'both'; } };
const saveMode = (m) => { try { localStorage.setItem(MODE_KEY, m); } catch { /* bỏ qua */ } };

export async function renderHomework({ cls, state }) {
  const readOnly = state.user.role === 'guest'; // khách chỉ xem
  const base = `/api/classes/${cls.id}`;
  // Điểm (từ file Excel "Chấm điểm" hoặc gõ tay) hiện ngay trong ô bài tập; khách không xem được điểm (máy chủ trả 403). Admin/giảng viên gõ điểm trong hộp thoại của ô.
  const [data, sc] = await Promise.all([
    get(`${base}/submissions`),
    readOnly ? null : get(`${base}/scores`).catch(() => null),
  ]);
  data.assignments = sortAssignments(data.assignments, cls);   // HW → Mini Project → Capstone (BIH trước BIH106: HW5 hiện là MP3; BIH từ BIH106 trở đi: HW1→HW2→HW3→MP1→MP2→HW4→MP3→Capstone)
  const hasScores = !!sc;   // có quyền xem/gõ điểm (kể cả khi lớp chưa có điểm nào — để gõ điểm đầu tiên)
  const scoreOf = new Map((sc?.rows ?? []).map((r) => [r.enrollment_id, r]));   // enrollment_id -> { scores: {assignment_id: {score, module}}, avg }
  const moduleOf = new Map();
  for (const r of sc?.rows ?? []) for (const [aid, v] of Object.entries(r.scores)) if (v.module && !moduleOf.has(aid)) moduleOf.set(aid, v.module);
  const scoreStr = (v) => (v == null ? '' : String(Math.round(v * 100) / 100));
  let mode = hasScores ? readMode() : 'status';
  let sortBy = 'name';
  const search = h('input', { type: 'search', placeholder: 'Tìm học viên…', 'aria-label': 'Tìm học viên' });
  const body = h('tbody');
  const head = h('thead');
  const liveBadge = h('span', { class: 'live connecting', title: 'Bài tập tự cập nhật khi có người khác thay đổi' }, LIVE_LABEL.connecting);

  const key = (e, a) => `${e}:${a}`;
  const buttons = new Map();
  const rateCells = new Map();
  const pending = new Set();

  const scoreAt = (enr, aid) => scoreOf.get(enr)?.scores?.[aid]?.score ?? null;
  const paint = (btn, cell, enr, aid) => {
    const score = hasScores ? scoreAt(enr, aid) : null;
    // Có điểm nghĩa là đã làm bài → hiện như "Đã nộp" dù chưa tick (máy chủ cũng tính vậy)
    const st = cell?.status ?? (score != null ? 'submitted' : null);
    btn.className = `cell ${st ?? 'empty'}${cell?.note ? ' has-note' : ''}${mode !== 'status' && score != null ? ' scored' : ''}`;
    const mark = st ? SHORT[st] + (cell?.challenge ? '★' : '') : '·';
    if (mode === 'status' || (mode === 'both' && score == null)) btn.replaceChildren(mark);
    else if (mode === 'score') btn.replaceChildren(h('b', { class: 'cell-score' }, fmtScore(score)));
    else btn.replaceChildren(h('span', { class: 'cell-mark' }, mark), h('b', { class: 'cell-score' }, fmtScore(score)));
    const who = cell?.by ? ` · ${cell.by}${cell.at ? `, ${fmtWhen(cell.at)}` : ''}` : '';
    btn.title = (cell?.status ? LABEL[st] : st ? 'Có điểm = đã nộp' : 'Chưa nộp') + (score != null ? ` · Điểm ${fmtScore(score)}/10${scoreOf.get(enr)?.scores?.[aid]?.manual ? ' (gõ tay)' : ''}` : '')
      + (cell?.challenge ? ' · có làm Challenge' : '') + who + (cell?.note ? ` — ${cell.note}` : '');
  };
  const flash = (el) => { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1200); };

  // Bấm "Điểm TB": cao → thấp, thấp → cao, rồi về thứ tự tên
  const avgHead = h('th', { class: 'num sortable', title: 'Bấm để sắp xếp theo điểm trung bình' }, 'Điểm TB');
  avgHead.addEventListener('click', () => { sortBy = sortBy === 'avg-desc' ? 'avg-asc' : sortBy === 'avg-asc' ? 'name' : 'avg-desc'; renderBody(); });
  // Tiêu đề mỗi cột kèm số học viên đã nộp (tick "Đã nộp" hoặc đã có điểm), tính trên cả lớp chứ không theo ô tìm kiếm
  const countEls = new Map();
  function paintHead() {
    countEls.clear();
    head.replaceChildren(h('tr', {},
      h('th', { class: 'sticky' }, 'Học viên'),
      data.assignments.map((a) => {
        const count = h('span', { class: 'sub-count' });
        countEls.set(a.id, count);
        return h('th', { class: 'num', title: [a.title, moduleOf.get(String(a.id))].filter(Boolean).join(' · ') },
          assignmentLabel(a, cls), count);
      }),
      h('th', { class: 'num' }, 'Hoàn thành HW'),
      hasScores ? avgHead : null));
    paintCounts();
  }
  function paintCounts() {
    for (const [aid, el] of countEls) {
      const n = data.rows.filter((r) => r.cells[aid]?.status || (hasScores && scoreAt(r.enrollment_id, aid) != null)).length;
      el.textContent = ` (${n})`;
      el.title = `${n}/${data.rows.length} học viên đã nộp`;
    }
  }

  // Cập nhật điểm 1 ô trong bộ nhớ trang (cell = null → xóa) rồi vẽ lại điểm TB học viên + tóm tắt lớp
  const avgCells = new Map();
  function applyScore(enr, aid, cell, avg, classAvg, hasAny) {
    if (!scoreOf.has(enr)) scoreOf.set(enr, { enrollment_id: enr, scores: {}, avg: null });
    const rec = scoreOf.get(enr);
    if (cell == null) delete rec.scores[aid]; else rec.scores[aid] = { ...(rec.scores[aid] ?? {}), score: cell.score, manual: !!cell.manual };
    if (avg !== undefined) rec.avg = avg;
    if (classAvg !== undefined && sc) { sc.class_avg = classAvg; sc.has_scores = !!hasAny; paintSummary(); }
  }
  function refreshAvgCell(enr) {
    const td = avgCells.get(enr);
    if (td) { td.replaceChildren(h('b', { class: 'avg-score' }, fmtScore(scoreOf.get(enr)?.avg ?? null))); flash(td); }
  }
  const summaryEl = h('div', { class: 'score-summary-host' });
  function paintSummary() {
    const scored = [...scoreOf.values()].filter((r) => r.avg != null).length;
    summaryEl.replaceChildren(...(sc?.has_scores ? [h('div', { class: 'score-summary' },
      h('span', { class: 'score-kpi' }, h('small', {}, 'Điểm TB cả lớp'), h('b', {}, fmtScore(sc.class_avg)), h('small', {}, '/10')),
      h('span', { class: 'muted small' }, `${scored}/${data.rows.length} học viên có điểm · điểm từ file Chấm điểm (12:00 hằng ngày) hoặc gõ tay trong ô — điểm gõ tay được giữ nguyên`))] : []));
  }

  async function edit(row, a, btn) {
    const cur = row.cells[a.id];
    const seen = cur?.status ?? null; // trạng thái người dùng đang thấy lúc mở hộp thoại
    const curScore = scoreOf.get(row.enrollment_id)?.scores?.[a.id] ?? null;
    const seenScore = curScore?.score ?? null;
    const v = await formModal({ title: `${row.full_name} — ${a.title}`, fields: [
      { name: 'status', label: 'Trạng thái', type: 'select', value: cur?.status ?? '', options: [['', '(chưa nộp)'], ...Object.entries(LABEL)], full: true },
      { name: 'challenge', label: 'Có làm bài Challenge', type: 'checkbox', value: cur?.challenge },
      ...(hasScores ? [{ name: 'score', label: `Điểm (0–10)${curScore && !curScore.manual ? ' — hiện lấy từ file Excel, gõ điểm mới để ghi đè' : ''}`, value: scoreStr(seenScore), full: true }] : []),
      { name: 'note', label: 'Ghi chú', type: 'textarea', value: cur?.note, full: true }] });
    if (!v) return;
    const k = key(row.enrollment_id, a.id);
    const status = v.status || null;
    pending.add(k);
    try {
      const changed = status !== seen || !!v.challenge !== !!cur?.challenge || (v.note || null) !== (cur?.note || null);
      if (changed) {
        const r = await put(`${base}/submissions`, {
          enrollment_id: row.enrollment_id, assignment_id: a.id, status, challenge: v.challenge, note: v.note,
          expected: seen, // nếu người khác đã đổi ô này trong lúc mở hộp thoại, server từ chối thay vì ghi đè
        });
        row.cells[a.id] = r.cell;
        paint(btn, r.cell, row.enrollment_id, a.id);
      }
      if (hasScores && String(v.score ?? '').trim().replace(',', '.') !== scoreStr(seenScore)) {
        const r = await put(`${base}/scores`, { enrollment_id: row.enrollment_id, assignment_id: a.id, score: v.score, expected: seenScore });
        applyScore(row.enrollment_id, a.id, r.cell, r.avg, r.class_avg, r.has_scores);
        paint(btn, row.cells[a.id], row.enrollment_id, a.id);
        refreshAvgCell(row.enrollment_id);
        flash(btn);
      }
    } catch (e) {
      if (e.status === 409 && e.data?.current && 'score' in e.data.current) {   // người khác vừa đổi điểm ô này
        const c = e.data.current;
        applyScore(row.enrollment_id, a.id, c.score == null ? null : { score: c.score, manual: c.manual }, undefined);
        paint(btn, row.cells[a.id], row.enrollment_id, a.id);
        refreshAvgCell(row.enrollment_id);
        flash(btn);
        toast(e.message, true);
        pending.delete(k);
        return;
      }
      if (e.status === 409 && e.data?.current !== undefined) {
        row.cells[a.id] = e.data.current;
        paint(btn, e.data.current, row.enrollment_id, a.id);
        flash(btn);
      }
      toast(e.message, true);
    } finally {
      paintCounts();
      pending.delete(k);
    }
  }

  // Kết quả "Nhập điểm nhanh": cập nhật các ô điểm đã đổi tại chỗ (không dựng lại bảng) + điểm TB
  function applyBatch(res) {
    const rowOf = new Map(data.rows.map((r) => [r.enrollment_id, r]));
    for (const c of res.cells) {
      applyScore(c.enrollment_id, c.assignment_id, c.score == null ? null : { score: c.score, manual: c.manual }, res.avgs?.[c.enrollment_id]);
      const row = rowOf.get(c.enrollment_id); const btn = buttons.get(key(c.enrollment_id, c.assignment_id));
      if (row && btn) { paint(btn, row.cells[c.assignment_id], c.enrollment_id, c.assignment_id); flash(btn); }
      refreshAvgCell(c.enrollment_id);
    }
    if (sc) { sc.class_avg = res.class_avg; sc.has_scores = !!res.has_scores; paintSummary(); }
    paintCounts();
  }
  const quickBtn = hasScores && !readOnly ? h('button', { type: 'button', class: 'primary', title: 'Gõ điểm nhiều học viên một lần như Excel, rồi bấm xác nhận một lần',
    onclick: () => openScoreGrid({ cls, base, rows: data.rows, assignments: data.assignments, scoreAt, isManual: (enr, aid) => !!scoreOf.get(enr)?.scores?.[aid]?.manual, onSaved: applyBatch }) }, 'Nhập điểm nhanh') : null;

  // Tải file Excel chỉ có điểm (máy chủ dựng)
  const exportBtn = hasScores ? h('button', { type: 'button', title: 'Tải bảng điểm của lớp ra file Excel' }, 'Xuất Excel') : null;
  exportBtn?.addEventListener('click', async () => {
    exportBtn.disabled = true;
    try {
      const res = await fetch(`${base}/homework/export`, { credentials: 'same-origin' });
      if (!res.ok) { let msg = `Lỗi ${res.status}`; try { msg = (await res.json()).error || msg; } catch { /* không có body */ } throw new Error(msg); }
      const a = h('a', { href: URL.createObjectURL(await res.blob()), download: `diem-${cls.short_code || cls.code}.xlsx` });
      document.body.append(a); a.click(); a.remove();
      toast('Đã tải file Excel điểm');
    } catch (e) { toast(e.message, true); } finally { exportBtn.disabled = false; }
  });

  function renderBody() {
    const q = norm(search.value).trim(); // không phân biệt hoa/thường và dấu tiếng Việt
    buttons.clear(); rateCells.clear(); avgCells.clear();
    const avg = (r) => scoreOf.get(r.enrollment_id)?.avg ?? null;
    const rows = data.rows.filter((r) => !q || norm(r.full_name).includes(q) || norm(r.student_code).includes(q));
    if (sortBy !== 'name') {   // học viên chưa có điểm luôn xếp cuối
      const dir = sortBy === 'avg-desc' ? -1 : 1;
      rows.sort((x, y) => (avg(x) == null) - (avg(y) == null) || dir * ((avg(x) ?? 0) - (avg(y) ?? 0)));
    }
    avgHead.textContent = `Điểm TB${sortBy === 'avg-desc' ? ' ↓' : sortBy === 'avg-asc' ? ' ↑' : ''}`;
    body.replaceChildren(...rows
      .map((row) => {
        const rate = h('td', { class: 'num' }, pct(row.hw_rate));
        rateCells.set(row.enrollment_id, rate);
        return h('tr', { class: row.course_status === 'active' ? '' : 'inactive' },
          h('td', { class: 'sticky' }, row.full_name, h('div', { class: 'muted small' }, row.student_code)),
          data.assignments.map((a) => {
            const btn = h('button', { 'aria-label': `${row.full_name} ${a.title}` });
            buttons.set(key(row.enrollment_id, a.id), btn);
            paint(btn, row.cells[a.id], row.enrollment_id, a.id);
            if (readOnly) { btn.classList.add('readonly'); btn.setAttribute('aria-readonly', 'true'); } else btn.addEventListener('click', () => edit(row, a, btn));
            return h('td', { class: 'num' }, btn);
          }), rate,
          hasScores ? (() => { const td = h('td', { class: 'num' }, h('b', { class: 'avg-score' }, fmtScore(avg(row)))); avgCells.set(row.enrollment_id, td); return td; })() : null);
      }));
    paintHead();
  }

  // Người khác gõ/nhập điểm: tải lại điểm, vẽ lại các ô điểm đã đổi (nháy vàng) + điểm TB
  async function refreshScores() {
    const fresh = hasScores ? await get(`${base}/scores`).catch(() => null) : null;
    if (!fresh) return;
    const before = new Map([...scoreOf].map(([enr, r]) => [enr, JSON.stringify(r.scores)]));
    scoreOf.clear();
    for (const r of fresh.rows) scoreOf.set(r.enrollment_id, r);
    sc.class_avg = fresh.class_avg; sc.has_scores = fresh.has_scores;
    for (const row of data.rows) {
      const changed = before.get(row.enrollment_id) !== JSON.stringify(scoreOf.get(row.enrollment_id)?.scores);
      if (!changed) continue;
      for (const a of data.assignments) {
        const btn = buttons.get(key(row.enrollment_id, a.id));
        if (btn && !pending.has(key(row.enrollment_id, a.id))) paint(btn, row.cells[a.id], row.enrollment_id, a.id);
      }
      refreshAvgCell(row.enrollment_id);
    }
    paintSummary();
    paintCounts();
  }

  async function applyRemote() {
    await refreshScores();
    const fresh = await get(`${base}/submissions`);
    fresh.assignments = sortAssignments(fresh.assignments, cls);
    const sameShape = fresh.assignments.length === data.assignments.length && fresh.rows.length === data.rows.length
      && fresh.rows.every((r, i) => r.enrollment_id === data.rows[i].enrollment_id);
    if (!sameShape) { Object.assign(data, fresh); renderBody(); return; }
    fresh.rows.forEach((fr, i) => {
      const row = data.rows[i];
      for (const a of data.assignments) {
        const k = key(row.enrollment_id, a.id);
        if (pending.has(k)) continue;
        const next = fr.cells[a.id] ?? null;
        if (sameCell(row.cells[a.id], next)) continue;
        row.cells[a.id] = next;
        const btn = buttons.get(k);
        if (btn) { paint(btn, next, row.enrollment_id, a.id); flash(btn); }
      }
      row.hw_rate = fr.hw_rate;
      const rc = rateCells.get(row.enrollment_id);
      if (rc && rc.textContent !== pct(fr.hw_rate)) { rc.textContent = pct(fr.hw_rate); flash(rc); }
    });
    paintCounts();
  }

  search.addEventListener('input', renderBody);
  renderBody();

  // Chọn cách hiển thị ô (chỉ khi lớp có điểm)
  const modeChips = hasScores ? h('div', { class: 'chips seg-chips', role: 'group', 'aria-label': 'Cách hiển thị ô' },
    MODES.map(([k, label]) => h('button', { type: 'button', class: `chip${k === mode ? ' active' : ''}`, 'data-mode': k,
      onclick: (e) => {
        mode = k; saveMode(k);
        for (const b of e.currentTarget.parentElement.children) b.classList.toggle('active', b.dataset.mode === k);
        renderBody();
      } }, label))) : null;
  paintSummary();

  const view = h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, 'Bài tập'), h('span', { class: 'muted', title: cls.code }, classDisplayName(cls)), liveBadge),
    h('div', { class: 'legend' },
      h('span', {}, readOnly ? 'Chú thích: ' : 'Bấm ô để cập nhật: '), ...Object.entries(LABEL).map(([k, v]) => h('span', {}, h('span', { class: `cell ${k}` }, SHORT[k]), ` ${v}`)),
      h('span', { class: 'muted' }, (readOnly ? '· Tài khoản khách chỉ xem ' : '') + '· ★ = có làm Challenge · Có điểm = tự tính là đã nộp'
        + (hasScores ? ' · Số trong ô = điểm (thang 10, bấm ô để gõ điểm) · Bấm "Điểm TB" để sắp xếp' : '') + ' · Rê chuột để xem ai đã cập nhật')),
    summaryEl,
    h('div', { class: 'toolbar' }, search, modeChips, quickBtn, exportBtn),
    h('div', { class: 'table-wrap' }, h('table', {}, head, body)));

  startLive({
    base,
    alive: () => view.isConnected,
    onChange: applyRemote,
    onStatus: (s) => { liveBadge.className = `live ${s}`; liveBadge.textContent = LIVE_LABEL[s]; },
  });
  return view;
}
