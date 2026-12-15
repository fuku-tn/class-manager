// Xuất lịch giảng dạy của một tháng ra file Excel để in, theo mẫu lịch tháng của chủ dự án: tiêu đề "Tháng 12" + năm, hàng Thứ hai → Chủ nhật,
// mỗi ô là ngày + các buổi "[T] LỚP - Nội dung (SS5) - Off" tô màu theo loại (B2C xanh dương · B2B đỏ · Khai giảng xanh lá · Bế giảng cam),
// bên phải khung CHÚ THÍCH và GHI CHÚ của tháng. Sheet "Danh sách" là bảng phẳng có lọc. Cả hai đặt sẵn A4 nằm ngang, vừa trang, có số trang.
// Không có dữ liệu học viên hay tiền — chỉ lịch lớp (cùng dữ liệu trang Lịch).
const SHIFT = { morning: 'Sáng', afternoon: 'Chiều', evening: 'Tối', full_day: 'Cả ngày' };
const SHIFT_LETTER = { morning: 'S', afternoon: 'C', evening: 'T', full_day: 'N' };
const SHIFT_ORDER = { morning: 0, full_day: 1, afternoon: 2, evening: 3 };
const DOW_SHORT = ['THỨ HAI', 'THỨ BA', 'THỨ TƯ', 'THỨ NĂM', 'THỨ SÁU', 'THỨ BẢY', 'CHỦ NHẬT'];
const DOW_LONG = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
const KIND_COLOR = { b2c: 'FF2F6FDB', b2b: 'FFD7263D', open: 'FF2E9E5B', close: 'FFE88A1A' };
const KIND_LABEL = { b2c: 'B2C', b2b: 'B2B', open: 'Khai giảng', close: 'Bế giảng' };
const COL_WIDTH = 28;           // ký tự mỗi cột ngày
const PANEL_WIDTH = 34;         // cột CHÚ THÍCH / GHI CHÚ bên phải
const LINE_PT = 13.5;           // chiều cao một dòng chữ (pt)
const BORDER = { style: 'thin', color: { argb: 'FFC7CCD4' } };
const BORDERS = { top: BORDER, left: BORDER, bottom: BORDER, right: BORDER };
const GREY = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F2' } };

const pad = (n) => String(n).padStart(2, '0');
const isoOf = (d) => d.toISOString().slice(0, 10);
const addDays = (d, n) => new Date(d.getTime() + n * 864e5);
const dmy = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

// Loại của buổi (quyết định màu): Khai giảng / Bế giảng theo ghi chú hoặc nội dung, còn lại theo B2B / B2C
function kindOf(r) {
  const t = `${r.note ?? ''} ${r.content ?? ''}`;
  if (/khai\s*gi[ảa]ng/i.test(t)) return 'open';
  if (/b[ếe]\s*gi[ảa]ng/i.test(t)) return 'close';
  return String(r.segment ?? '').toUpperCase() === 'B2B' ? 'b2b' : 'b2c';
}

// "[T] BIH106 - Power Query (SS5) - Off"; Khai giảng/Bế giảng: "[C] Khai giảng BIE108 (SS1) - Off"
function eventText(r) {
  const kind = kindOf(r);
  const course = kind === 'open' || kind === 'close' ? `${KIND_LABEL[kind]} ${r.short_code}` : r.short_code;
  const content = kind === 'open' || kind === 'close' ? null : r.content;
  return `[${SHIFT_LETTER[r.shift] ?? '?'}] ${course}${content ? ` - ${content}` : ''}${r.session_no ? ` (SS${r.session_no})` : ''}${r.mode ? ` - ${r.mode}` : ''}${r.planned ? ' *' : ''}`;
}

async function buildScheduleWorkbook(rows, { year, month, program = null, notes = '' }) {
  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Class Manager';
  const title = `LỊCH GIẢNG DẠY — THÁNG ${pad(month)}/${year}${program ? ` — ${program}` : ''}`;
  const byDate = new Map();
  for (const r of rows) { if (!byDate.has(r.session_date)) byDate.set(r.session_date, []); byDate.get(r.session_date).push(r); }
  for (const list of byDate.values()) {
    list.sort((a, b) => (SHIFT_ORDER[a.shift] ?? 9) - (SHIFT_ORDER[b.shift] ?? 9) || a.short_code.localeCompare(b.short_code) || (a.session_no ?? 0) - (b.session_no ?? 0));
  }

  // ---- Sheet 1: lưới lịch tháng + khung CHÚ THÍCH / GHI CHÚ
  const ws = wb.addWorksheet('Lịch tháng', { views: [{ state: 'frozen', ySplit: 2, showGridLines: false }] });
  ws.columns = [...DOW_SHORT.map(() => ({ width: COL_WIDTH })), { width: PANEL_WIDTH }];
  ws.mergeCells('A1:D1');
  ws.getCell('A1').value = `Tháng ${month}${program ? ` · ${program}` : ''}`;
  ws.getCell('A1').font = { name: 'Segoe Script', size: 34, italic: true, color: { argb: 'FF1F2A5A' } };
  ws.getCell('A1').alignment = { horizontal: 'left', vertical: 'middle' };
  ws.mergeCells('F1:H1');
  ws.getCell('F1').value = String(year);
  ws.getCell('F1').font = { name: 'Calibri', size: 32, bold: true, color: { argb: 'FFC4C4C4' } };
  ws.getCell('F1').alignment = { horizontal: 'right', vertical: 'middle' };
  ws.getRow(1).height = 52;
  DOW_SHORT.forEach((name, i) => {
    const c = ws.getCell(2, i + 1);
    c.value = name;
    c.font = { bold: true, size: 11, color: { argb: 'FF4B5563' } };
    c.fill = GREY;
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    c.border = BORDERS;
  });
  ws.getRow(2).height = 22;

  const first = new Date(Date.UTC(year, month - 1, 1));
  const start = addDays(first, -((first.getUTCDay() + 6) % 7));
  const nextMonth = new Date(Date.UTC(year, month, 1));
  const weeks = Math.ceil((nextMonth - start) / (7 * 864e5));
  let row = 3;
  for (let w = 0; w < weeks; w++) {
    const wr = ws.getRow(row);
    let maxLines = 2;
    for (let d = 0; d < 7; d++) {
      const day = addDays(start, w * 7 + d);
      const inMonth = day.getUTCMonth() === month - 1;
      const events = inMonth ? (byDate.get(isoOf(day)) ?? []) : [];
      const c = wr.getCell(d + 1);
      c.border = BORDERS;
      c.alignment = { wrapText: true, vertical: 'top', horizontal: 'left' };
      if (!inMonth) { c.fill = GREY; continue; }
      const runs = [{ text: String(day.getUTCDate()), font: { bold: true, size: 13, color: { argb: 'FF1F2937' } } }];
      let lines = 1;
      events.forEach((r) => {
        const text = eventText(r);
        lines += Math.max(1, Math.ceil(text.length / (COL_WIDTH - 3))) + 0.35;
        runs.push({ text: `\n${text}`, font: { bold: true, size: 10, color: { argb: KIND_COLOR[kindOf(r)] } } });
      });
      c.value = { richText: runs };
      maxLines = Math.max(maxLines, lines);
    }
    wr.height = Math.min(409, Math.max(62, maxLines * LINE_PT + 8));
    row++;
  }
  const lastRow = row - 1;
  // Khung bên phải: CHÚ THÍCH (tuần 1) và GHI CHÚ (từ tuần 2 xuống hết tháng)
  const legend = ws.getCell('H3');
  legend.value = { richText: [
    { text: 'CHÚ THÍCH', font: { bold: true, size: 12, color: { argb: 'FF374151' } } },
    ...Object.keys(KIND_LABEL).flatMap((k) => [{ text: '\n● ', font: { size: 11, color: { argb: KIND_COLOR[k] } } }, { text: KIND_LABEL[k], font: { bold: true, size: 11, color: { argb: KIND_COLOR[k] } } }]),
    { text: '\n[S] Sáng · [C] Chiều · [T] Tối\n* Lịch dự kiến', font: { size: 9, italic: true, color: { argb: 'FF6B7280' } } },
  ] };
  legend.alignment = { wrapText: true, vertical: 'top' };
  legend.fill = GREY; legend.border = BORDERS;
  if (lastRow >= 4) {
    ws.mergeCells(`H4:H${lastRow}`);
    const nc = ws.getCell('H4');
    nc.value = { richText: [
      { text: 'GHI CHÚ', font: { bold: true, size: 12, color: { argb: 'FF374151' } } },
      ...(notes ? [{ text: `\n${notes}`, font: { size: 10, color: { argb: 'FF111827' } } }] : []),
    ] };
    nc.alignment = { wrapText: true, vertical: 'top' };
    nc.border = BORDERS;
  }
  ws.pageSetup = {
    paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 1,
    horizontalCentered: true, margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.5, header: 0.2, footer: 0.25 },
    printArea: `A1:H${lastRow}`,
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

module.exports = { buildScheduleWorkbook, kindOf, eventText };
