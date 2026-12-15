// Lịch giảng dạy (đọc): GET /api/schedule/teaching, và xuất Excel dạng lịch tháng để in: GET /api/schedule/teaching/export?month=yyyy-mm[&program=BIE].
// Mỗi người chỉ thấy lịch của lớp mình được xem (cùng quy tắc với /api/classes: mọi tài khoản thấy lịch của mọi lớp có trong app;
// mã lớp chưa có trong app chỉ admin thấy). Nội dung buổi: dòng Calendar có nội dung thì dùng; dòng tự sinh/để trống thì lấy tên module
// của buổi đó trong giáo trình của lớp (sessions.title dạng "Buổi 3 — Data Model" → "Data Model"), `planned` = dòng tự sinh.
const express = require('express');
const { GENERATED } = require('../services/scheduleRules');

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

module.exports = (db) => {
  const router = express.Router();

  async function loadRows(req, { from = null, to = null, program = null } = {}) {
    const where = [];
    const params = [GENERATED];
    if (req.user.role !== 'admin') where.push('t.class_id is not null');
    if (from) { params.push(from); where.push(`t.session_date >= $${params.length}::date`); }
    if (to) { params.push(to); where.push(`t.session_date < $${params.length}::date`); }
    if (program) { params.push(program); where.push(`t.short_code ~ ('^' || $${params.length}::text || '[0-9]')`); }
    const rows = await db.all(
      `select t.id, t.class_id, t.short_code, t.session_date, t.shift, t.session_no, t.mode, t.segment, t.note, t.instructor,
              c.code as class_code, c.program,
              (t.content = $1) as planned,
              case when t.content is null or t.content = $1 then nullif(btrim(regexp_replace(coalesce(s.title, ''), '^Buổi [0-9]+( — )?', '')), '') else t.content end as content
         from teaching_schedule t
         left join classes c on c.id = t.class_id
         left join sessions s on s.class_id = t.class_id and s.session_no = t.session_no
        ${where.length ? `where ${where.join(' and ')}` : ''}
        order by t.session_date, t.short_code, t.session_no nulls last`, params);
    return rows.map((r) => ({ ...r, planned: r.planned === true, session_date: String(r.session_date).slice(0, 10) }));
  }

  router.get('/teaching', async (req, res) => {
    res.json(await loadRows(req));
  });

  router.get('/teaching/export', async (req, res) => {
    const m = MONTH_RE.exec(String(req.query.month ?? ''));
    if (!m) return res.status(400).json({ error: 'Tháng không hợp lệ (cần dạng 2026-12)' });
    const program = req.query.program ? String(req.query.program).toUpperCase() : null;
    if (program && !/^[A-Z]{2,5}$/.test(program)) return res.status(400).json({ error: 'Chương trình không hợp lệ' });
    const year = Number(m[1]); const month = Number(m[2]);
    const from = `${m[1]}-${m[2]}-01`;
    const next = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`;
    const rows = await loadRows(req, { from, to: next, program });
    const { buildScheduleWorkbook } = require('../services/scheduleExport');   // nạp khi dùng: exceljs không tốn bộ nhớ lúc khởi động
    const buf = await buildScheduleWorkbook(rows, { year, month, program });
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="lich-giang-${m[1]}-${m[2]}${program ? `-${program}` : ''}.xlsx"`,
      'Cache-Control': 'no-store',
    });
    res.send(Buffer.from(buf));
  });
  return router;
};
