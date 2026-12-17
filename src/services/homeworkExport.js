// Xuất ĐIỂM của lớp ra Excel (chủ dự án 17/12/2026: "chỉ xuất điểm thôi"): mỗi dòng một học viên, mỗi cột một bài, ô = điểm thang 10 (trống = chưa có điểm).
// Không xuất trạng thái nộp, % HW, trạng thái học. Có thêm Điểm TB học viên và hàng Điểm TB từng bài (averageScore từ stats.js — công thức chỉ ở một nơi).
// Chỉ admin/giảng viên của lớp (như GET /scores); khách bị chặn ở route.
const { assignmentName } = require('./graduation');
const BORDER = { style: 'thin', color: { argb: 'FFC7CCD4' } };
const BORDERS = { top: BORDER, left: BORDER, bottom: BORDER, right: BORDER };

// Tên cột giống trên web: HW2 · MP1 · Capstone · Final Test (BIH trước BIH106: HW5 = MP3)
const columnLabel = (a, program, shortCode) => (a.kind === 'mini' && a.title === 'Final Test' ? 'Final Test' : assignmentName(a, program, shortCode));

// data: kết quả loadClassData (data.scores = điểm của lớp)
async function buildHomeworkWorkbook(data, stats, { title, program, shortCode, averageScore }) {
  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Class Manager';
  const ws = wb.addWorksheet('Bài tập', { views: [{ state: 'frozen', xSplit: 3, ySplit: 3 }] });
  const asg = data.assignments;
  const scoreIdx = new Map(data.scores.map((s) => [`${s.enrollment_id}:${s.assignment_id}`, s.score == null ? null : Number(s.score)]));
  const fixed = ['STT', 'Mã học viên', 'Họ và tên'];
  const tail = ['Điểm TB'];
  const ncol = fixed.length + asg.length + tail.length;

  ws.mergeCells(1, 1, 1, ncol);
  const t = ws.getCell(1, 1);
  t.value = title; t.font = { bold: true, size: 14 }; t.alignment = { vertical: 'middle' };
  ws.getRow(1).height = 26;
  ws.getCell(2, 1).value = `Xuất ngày ${new Date().toLocaleDateString('vi-VN')} · điểm thang 10`;
  ws.getCell(2, 1).font = { italic: true, color: { argb: 'FF666666' }, size: 10 };
  const head = ws.getRow(3);
  [...fixed, ...asg.map((a) => columnLabel(a, program, shortCode)), ...tail].forEach((v, i) => {
    const c = head.getCell(i + 1);
    c.value = v; c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2F4B7C' } };
    c.alignment = { horizontal: i < 3 ? 'left' : 'center', vertical: 'middle', wrapText: true }; c.border = BORDERS;
  });
  head.height = 30;

  const colScores = asg.map(() => []);
  data.enrollments.forEach((e, r) => {
    const row = ws.getRow(4 + r);
    const own = [];
    const vals = [r + 1, e.student_code, e.full_name];
    asg.forEach((a, i) => {
      const sc = scoreIdx.get(`${e.id}:${a.id}`) ?? null;
      if (sc != null) { colScores[i].push(sc); own.push(sc); }
      vals.push(sc);
    });
    vals.push(averageScore(own));
    vals.forEach((v, i) => {
      const c = row.getCell(i + 1);
      c.value = v; c.border = BORDERS;
      if (i >= 3) c.alignment = { horizontal: 'center' };
      if (i >= 3 && i < 3 + asg.length) c.numFmt = '0.##';
      if (i === 3 + asg.length) { c.numFmt = '0.00'; c.font = { bold: true }; }
    });
    if (e.course_status !== 'active') row.font = { color: { argb: 'FF888888' } };
  });

  const n = data.enrollments.length;
  const foot = ws.getRow(4 + n);
  foot.getCell(3).value = 'Điểm TB bài'; foot.getCell(3).font = { bold: true };
  asg.forEach((a, i) => { const c = foot.getCell(4 + i); c.value = averageScore(colScores[i]); c.numFmt = '0.00'; c.alignment = { horizontal: 'center' }; c.font = { bold: true }; });
  for (let i = 1; i <= ncol; i++) { foot.getCell(i).border = BORDERS; foot.getCell(i).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F2' } }; }

  ws.getColumn(1).width = 6; ws.getColumn(2).width = 13; ws.getColumn(3).width = 28;
  asg.forEach((a, i) => { ws.getColumn(4 + i).width = Math.max(9, columnLabel(a, program, shortCode).length + 3); });
  tail.forEach((_, i) => { ws.getColumn(4 + asg.length + i).width = 16; });
  ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3 + n, column: ncol } };
  ws.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '3:3' };
  ws.headerFooter = { oddFooter: '&CTrang &P / &N' };
  return wb.xlsx.writeBuffer();
}

module.exports = { buildHomeworkWorkbook, columnLabel };
