// Xuất lịch giảng dạy của một tháng ra file Excel để in: sheet "Lịch tháng" (lưới Thứ 2 → Chủ nhật, mỗi ô liệt kê các buổi trong ngày:
// ca · lớp · buổi · nội dung · giảng viên) và sheet "Danh sách" (bảng phẳng, có lọc). Cả hai đã đặt sẵn khổ A4 nằm ngang, vừa chiều rộng trang,
// lặp dòng tiêu đề, có số trang. Không có dữ liệu học viên hay tiền — chỉ lịch lớp (cùng dữ liệu trang Lịch).
const SHIFT = { morning: 'Sáng', afternoon: 'Chiều', evening: 'Tối', full_day: 'Cả ngày' };
const SHIFT_COLOR = { morning: 'FFB45309', afternoon: 'FF15803D', evening: 'FF1D4ED8', full_day: 'FF7C3AED' };   // màu chữ ca
const SHIFT_ORDER = { morning: 0, full_day: 1, afternoon: 2, evening: 3 };
const DOW_SHORT = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];
const DOW_LONG = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
const COL_WIDTH = 30;           // ký tự mỗi cột ngày
const LINE_PT = 13.5;           // chiều cao một dòng chữ (pt)
const BORDER = { style: 'thin', color: { argb: 'FF9CA3AF' } };
const BORDERS = { top: BORDER, left: BORDER, bottom: BORDER, right: BORDER };

const pad = (n) => String(n).padStart(2, '0');
const isoOf = (d) => d.toISOString().slice(0, 10);
const addDays = (d, n) => new Date(d.getTime() + n * 864e5);
const dmy = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

// Một buổi → các đoạn chữ (rich text) + số dòng ước lượng khi ô tự xuống dòng
function eventRuns(r) {
  const head = `${SHIFT[r.shift] ?? '?'} · `;
  const body = [r.short_code, r.session_no ? `Buổi ${r.session_no}` : null].filter(Boolean).join(' · ')
    + (r.content ? ` — ${r.content}` : '')
    + (r.instructor ? ` (${r.instructor})` : '')
    + (r.note ? ` [${r.note}]` : '')
    + (r.planned ? ' *' : '');
  return { head, body, lines: Math.max(1, Math.ceil((head.length + body.length) / (COL_WIDTH - 2))) };
}

async function buildScheduleWorkbook(rows, { year, month, program = null }) {
  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Class Manager';
  const title = `LỊCH GIẢNG DẠY — THÁNG ${pad(month)}/${year}${program ? ` — ${program}` : ''}`;
  const byDate = new Map();
  for (const r of rows) { if (!byDate.has(r.session_date)) byDate.set(r.session_date, []); byDate.get(r.session_date).push(r); }
  for (const list of byDate.values()) {
    list.sort((a, b) => (SHIFT_ORDER[a.shift] ?? 9) - (SHIFT_ORDER[b.shift] ?? 9) || a.short_code.localeCompare(b.short_code) || (a.session_no ?? 0) - (b.session_no ?? 0));
  }

  // ---- Sheet 1: lưới lịch tháng
  const ws = wb.addWorksheet('Lịch tháng', { views: [{ state: 'frozen', ySplit: 3, showGridLines: false }] });
  ws.columns = DOW_SHORT.map(() => ({ width: COL_WIDTH }));
  ws.mergeCells('A1:G1');
  Object.assign(ws.getCell('A1'), { value: title });
  ws.getCell('A1').font = { name: 'Calibri', size: 18, bold: true, color: { argb: 'FF111827' } };
  ws.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 30;
  ws.mergeCells('A2:G2');
  ws.getCell('A2').value = 'Ca: Sáng / Chiều / Tối / Cả ngày  ·  * = lịch dự kiến (tự sinh từ ngày khai giảng)  ·  [ ] = ghi chú (Khai giảng, Bế giảng…)  ·  ( ) = giảng viên';
  ws.getCell('A2').font = { size: 9, italic: true, color: { argb: 'FF6B7280' } };
  ws.getCell('A2').alignment = { horizontal: 'center' };
  DOW_SHORT.forEach((name, i) => {
    const c = ws.getCell(3, i + 1);
    c.value = name;
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: i >= 5 ? 'FFB45309' : 'FF1F2937' } };
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    c.border = BORDERS;
  });
  ws.getRow(3).height = 20;

  const first = new Date(Date.UTC(year, month - 1, 1));
  const start = addDays(first, -((first.getUTCDay() + 6) % 7));
  const nextMonth = new Date(Date.UTC(year, month, 1));
  const weeks = Math.ceil((nextMonth - start) / (7 * 864e5));
  let row = 4;
  for (let w = 0; w < weeks; w++) {
    const dateRow = ws.getRow(row); const bodyRow = ws.getRow(row + 1);
    let maxLines = 1;
    for (let d = 0; d < 7; d++) {
      const day = addDays(start, w * 7 + d);
      const inMonth = day.getUTCMonth() === month - 1;
      const events = inMonth ? (byDate.get(isoOf(day)) ?? []) : [];
      const dc = dateRow.getCell(d + 1);
      dc.value = inMonth ? day.getUTCDate() : '';
      dc.font = { bold: true, size: 11, color: { argb: events.length ? 'FF111827' : 'FF6B7280' } };
      dc.alignment = { horizontal: 'right', vertical: 'middle' };
      dc.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: inMonth ? (events.length ? 'FFFEF3C7' : 'FFF3F4F6') : 'FFE5E7EB' } };
      dc.border = BORDERS;
      const bc = bodyRow.getCell(d + 1);
      bc.border = BORDERS;
      bc.alignment = { wrapText: true, vertical: 'top' };
      bc.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: inMonth ? 'FFFFFFFF' : 'FFE5E7EB' } };
      if (events.length) {
        const runs = [];
        let lines = 0;
        events.forEach((r, i) => {
          const e = eventRuns(r);
          lines += e.lines;
          runs.push({ text: e.head, font: { bold: true, size: 10, color: { argb: SHIFT_COLOR[r.shift] ?? 'FF374151' } } });
          runs.push({ text: e.body + (i < events.length - 1 ? '\n' : ''), font: { size: 10, color: { argb: 'FF111827' } } });
        });
        bc.value = { richText: runs };
        maxLines = Math.max(maxLines, lines);
      }
    }
    dateRow.height = 16;
    bodyRow.height = Math.min(409, Math.max(54, maxLines * LINE_PT + 6));
    row += 2;
  }
  const lastRow = row - 1;
  ws.pageSetup = {
    paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 1,
    horizontalCentered: true, margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.5, header: 0.2, footer: 0.25 },
    printArea: `A1:G${lastRow}`,
  };
  ws.headerFooter = { oddFooter: '&L&8Class Manager · Lịch giảng dạy&R&8Trang &P / &N' };

  // ---- Sheet 2: danh sách phẳng
  const ls = wb.addWorksheet('Danh sách', { views: [{ state: 'frozen', ySplit: 2 }] });
  ls.columns = [
    { header: 'Ngày', width: 12 }, { header: 'Thứ', width: 10 }, { header: 'Ca', width: 9 }, { header: 'Lớp', width: 12 },
    { header: 'Buổi', width: 6 }, { header: 'Nội dung', width: 40 }, { header: 'Hình thức', width: 11 }, { header: 'Loại', width: 7 },
    { header: 'Giảng viên', width: 20 }, { header: 'Ghi chú', width: 26 },
  ];
  ls.spliceRows(1, 0, [title]);
  ls.mergeCells('A1:J1');
  ls.getCell('A1').font = { size: 14, bold: true };
  ls.getCell('A1').alignment = { horizontal: 'center' };
  const head = ls.getRow(2);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2937' } };
  head.alignment = { horizontal: 'center', vertical: 'middle' };
  for (const r of rows) {
    const d = new Date(`${r.session_date}T00:00:00Z`);
    ls.addRow([dmy(r.session_date), DOW_LONG[d.getUTCDay()], SHIFT[r.shift] ?? '', r.short_code, r.session_no ?? '',
      r.content ?? '', r.mode ?? '', r.segment ?? '', r.instructor ?? '', [r.note, r.planned ? 'Dự kiến' : null].filter(Boolean).join(' · ')]);
  }
  ls.eachRow((rw, i) => { if (i >= 2) rw.eachCell((c) => { c.border = BORDERS; c.alignment = { vertical: 'middle', wrapText: true, horizontal: c.col === 6 || c.col === 10 ? 'left' : 'center' }; }); });
  ls.autoFilter = { from: { row: 2, column: 1 }, to: { row: Math.max(2, rows.length + 2), column: 10 } };
  ls.pageSetup = {
    paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
    margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.5, header: 0.2, footer: 0.25 }, printTitlesRow: '2:2',
  };
  ls.headerFooter = { oddFooter: '&L&8Class Manager · Lịch giảng dạy&R&8Trang &P / &N' };

  return wb.xlsx.writeBuffer();
}

module.exports = { buildScheduleWorkbook };
