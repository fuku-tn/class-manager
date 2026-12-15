// Lịch giảng dạy (đọc): GET /api/schedule/teaching, và xuất Excel dạng lịch tháng để in: GET /api/schedule/teaching/export?month=yyyy-mm[&program=BIE].
// Mỗi người chỉ thấy lịch của lớp mình được xem (cùng quy tắc với /api/classes: mọi tài khoản thấy lịch của mọi lớp có trong app;
// mã lớp chưa có trong app chỉ admin thấy). Nội dung buổi: dòng Calendar có nội dung thì dùng; dòng tự sinh/để trống thì lấy tên module
// của buổi đó trong giáo trình của lớp (sessions.title dạng "Buổi 3 — Data Model" → "Data Model"), `planned` = dòng tự sinh.
const express = require('express');
const { GENERATED, refreshSchedule } = require('../services/scheduleRules');

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

module.exports = (db) => {
  const router = express.Router();

  async function loadRows(req, { from = null, to = null, program = null } = {}) {
    const where = [];
    const params = [GENERATED];
    if (req.user.role !== 'admin') where.push('(t.class_id is not null or t.manual)');   // lịch nhập tay (vd khóa B2B theo tên công ty) ai cũng xem
    if (from) { params.push(from); where.push(`t.session_date >= $${params.length}::date`); }
    if (to) { params.push(to); where.push(`t.session_date < $${params.length}::date`); }
    if (program) { params.push(program); where.push(`t.short_code ~ ('^' || $${params.length}::text || '[0-9]')`); }
    const rows = await db.all(
      `select t.id, t.class_id, t.short_code, t.session_date, t.shift, t.session_no, t.mode, t.segment, t.note, t.instructor, t.manual,
              c.code as class_code, c.program,
              (t.content = $1) as planned,
              case when t.content is null or t.content = $1 then nullif(btrim(regexp_replace(coalesce(s.title, ''), '^Buổi [0-9]+( — )?', '')), '') else t.content end as content
         from teaching_schedule t
         left join classes c on c.id = t.class_id
         left join sessions s on s.class_id = t.class_id and s.session_no = t.session_no
        ${where.length ? `where ${where.join(' and ')}` : ''}
        order by t.session_date, t.short_code, t.session_no nulls last`, params);
    return rows.map((r) => ({ ...r, planned: r.planned === true, manual: r.manual === true, session_date: String(r.session_date).slice(0, 10) }));
  }

  // ---- Nhập lịch ngay trong webapp (từ 1/2027): chỉ admin và tài khoản "Sửa mọi lớp"; khách bị chặn sẵn ở blockGuestWrites
  const canEditSchedule = (u) => u.role === 'admin' || (u.role !== 'guest' && u.can_all_classes === true);
  const needEditor = (req, res, next) => (canEditSchedule(req.user) ? next() : res.status(403).json({ error: 'Chỉ admin hoặc tài khoản được sửa mọi lớp mới nhập được lịch giảng' }));
  const bad = (msg) => { const e = new Error(msg); e.status = 400; e.expose = true; return e; };
  const SHIFTS = ['morning', 'afternoon', 'evening', 'full_day'];
  const validDate = (s) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s ?? ''));
    if (!m) return null;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? s : null;
  };
  const str = (v, max) => { const s = String(v ?? '').trim().normalize('NFC'); return s ? s.slice(0, max) : null; };
  // Khóa của buổi: lớp có trong app (class_id) hoặc tên tự do (vd công ty B2B)
  async function resolveCourse(b) {
    if (b.class_id != null && b.class_id !== '') {
      const c = await db.one('select id, short_code from classes where id = $1', [Number(b.class_id)]);
      if (!c || !c.short_code) throw bad('Không tìm thấy lớp đã chọn');
      return { class_id: c.id, short: c.short_code };
    }
    const label = str(b.label, 60);
    if (!label) throw bad('Cần chọn lớp hoặc nhập tên khóa/công ty');
    return { class_id: null, short: label };
  }
  function cleanRow(b) {
    const shift = b.shift ? String(b.shift) : null;
    if (shift && !SHIFTS.includes(shift)) throw bad('Ca không hợp lệ');
    const no = b.session_no == null || b.session_no === '' ? null : Number(b.session_no);
    if (no != null && (!Number.isInteger(no) || no < 1 || no > 99)) throw bad('Số buổi phải từ 1 đến 99');
    const segment = b.segment ? String(b.segment).toUpperCase() : null;
    if (segment && !['B2C', 'B2B'].includes(segment)) throw bad('Loại phải là B2C hoặc B2B');
    return { shift, session_no: no, content: str(b.content, 200), mode: str(b.mode, 20), segment, note: str(b.note, 100), instructor: str(b.instructor, 80) };
  }
  const oneRow = (id) => db.one('select id, class_id, short_code, session_date::text as session_date, shift, session_no, content, mode, segment, note, instructor, manual from teaching_schedule where id = $1', [id]);

  router.post('/teaching', needEditor, async (req, res) => {
    const date = validDate(req.body?.date);
    if (!date) throw bad('Ngày không hợp lệ');
    const course = await resolveCourse(req.body ?? {});
    const r = cleanRow(req.body ?? {});
    const row = await db.one(
      `insert into teaching_schedule (class_id, short_code, session_date, shift, session_no, content, mode, segment, note, instructor, manual)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true) returning id`,
      [course.class_id, course.short, date, r.shift, r.session_no, r.content, r.mode, r.segment, r.note, r.instructor]);
    await refreshSchedule(db);
    res.status(201).json({ id: row.id });
  });

  // Thêm nhiều buổi một lần (popup chọn nhiều ngày): mỗi phần tử như POST /teaching; tất cả hoặc không gì cả; buổi trùng (khóa + ngày + ca) được bỏ qua
  router.post('/teaching/batch', needEditor, async (req, res) => {
    const list = Array.isArray(req.body?.items) ? req.body.items : [];
    if (!list.length) throw bad('Chưa có buổi nào để thêm');
    if (list.length > 60) throw bad('Mỗi lần thêm tối đa 60 buổi');
    const cache = new Map();
    const items = [];
    for (const [i, b] of list.entries()) {
      try {
        const date = validDate(b?.date);
        if (!date) throw bad('Ngày không hợp lệ');
        const key = b.class_id != null && b.class_id !== '' ? `c${b.class_id}` : `l${String(b.label ?? '').trim()}`;
        if (!cache.has(key)) cache.set(key, await resolveCourse(b));
        items.push({ date, course: cache.get(key), r: cleanRow(b) });
      } catch (e) { e.message = `Dòng ${i + 1}: ${e.message}`; throw e; }
    }
    const out = await db.tx(async (t) => {
      let inserted = 0; let skipped = 0;
      for (const x of items) {
        const dup = await t.one('select 1 as x from teaching_schedule where short_code = $1 and session_date = $2::date and shift is not distinct from $3', [x.course.short, x.date, x.r.shift]);
        if (dup) { skipped++; continue; }
        await t.run(
          `insert into teaching_schedule (class_id, short_code, session_date, shift, session_no, content, mode, segment, note, instructor, manual)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true)`,
          [x.course.class_id, x.course.short, x.date, x.r.shift, x.r.session_no, x.r.content, x.r.mode, x.r.segment, x.r.note, x.r.instructor]);
        inserted++;
      }
      return { inserted, skipped };
    });
    await refreshSchedule(db);
    res.status(201).json(out);
  });

  // Tạo cả chuỗi buổi: từ ngày bắt đầu, đúng các thứ đã chọn (1 = Thứ 2 … 7 = Chủ nhật), đủ "count" buổi. dry_run chỉ trả danh sách để xem trước.
  router.post('/teaching/series', needEditor, async (req, res) => {
    const b = req.body ?? {};
    const start = validDate(b.start_date);
    if (!start) throw bad('Ngày bắt đầu không hợp lệ');
    const days = [...new Set((Array.isArray(b.weekdays) ? b.weekdays : []).map(Number))].filter((n) => Number.isInteger(n) && n >= 1 && n <= 7);
    if (!days.length) throw bad('Chọn ít nhất một thứ trong tuần');
    const count = Number(b.count);
    if (!Number.isInteger(count) || count < 1 || count > 60) throw bad('Số buổi phải từ 1 đến 60');
    const firstNo = b.first_no == null || b.first_no === '' ? 1 : Number(b.first_no);
    if (!Number.isInteger(firstNo) || firstNo < 1 || firstNo + count - 1 > 99) throw bad('Buổi bắt đầu không hợp lệ');
    const course = await resolveCourse(b);
    const r = cleanRow({ ...b, session_no: null, note: null });
    const dates = [];
    const t0 = Date.parse(`${start}T00:00:00Z`);
    for (let i = 0; dates.length < count && i < 400; i++) {
      const d = new Date(t0 + i * 864e5);
      const dow = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
      if (days.includes(dow)) dates.push(d.toISOString().slice(0, 10));
    }
    const items = dates.map((date, i) => ({
      date, no: firstNo + i,
      note: b.mark_open && i === 0 ? 'Khai giảng' : b.mark_close && i === dates.length - 1 ? 'Bế giảng' : null,
    }));
    if (b.dry_run) return res.json({ items });
    const out = await db.tx(async (t) => {
      const exist = await t.all('select session_date::text as d from teaching_schedule where short_code = $1 and shift is not distinct from $2 and session_date = any($3::date[])', [course.short, r.shift, dates]);
      const skip = new Set(exist.map((x) => x.d));
      const todo = items.filter((x) => !skip.has(x.date));
      if (todo.length) {
        const col = (f) => todo.map(f);
        await t.run(
          `insert into teaching_schedule (class_id, short_code, session_date, shift, session_no, content, mode, segment, note, instructor, manual)
           select $1::bigint, $2::text, d, $3::text, n, null, $4::text, $5::text, nt, $6::text, true from unnest($7::date[], $8::int[], $9::text[]) as v(d, n, nt)`,
          [course.class_id, course.short, r.shift, r.mode, r.segment, r.instructor, col((x) => x.date), col((x) => x.no), col((x) => x.note)]);
      }
      return { inserted: todo.length, skipped: items.length - todo.length };
    });
    await refreshSchedule(db);
    res.status(201).json(out);
  });

  // Sửa: chỉ dòng nhập tay hoặc dòng "Lịch dự kiến" tự sinh (sửa xong thành dòng nhập tay). Dòng đến từ Google Sheet phải sửa ở Sheet.
  router.put('/teaching/:id', needEditor, async (req, res) => {
    const cur = await oneRow(Number(req.params.id));
    if (!cur) return res.status(404).json({ error: 'Không tìm thấy buổi học' });
    if (!cur.manual && cur.content !== GENERATED) return res.status(409).json({ error: 'Buổi này lấy từ Google Sheet, hãy sửa ở Sheet (từ 1/2027 mới nhập trong webapp)' });
    const date = validDate(req.body?.date);
    if (!date) throw bad('Ngày không hợp lệ');
    const course = await resolveCourse(req.body ?? {});
    const r = cleanRow(req.body ?? {});
    await db.run(
      `update teaching_schedule set class_id=$2, short_code=$3, session_date=$4, shift=$5, session_no=$6, content=$7, mode=$8, segment=$9, note=$10, instructor=$11, manual=true, updated_at=now() where id=$1`,
      [cur.id, course.class_id, course.short, date, r.shift, r.session_no, r.content, r.mode, r.segment, r.note, r.instructor]);
    await refreshSchedule(db);
    res.json({ id: cur.id });
  });

  router.delete('/teaching/:id', needEditor, async (req, res) => {
    const cur = await oneRow(Number(req.params.id));
    if (!cur) return res.status(404).json({ error: 'Không tìm thấy buổi học' });
    if (!cur.manual) return res.status(409).json({ error: 'Chỉ xóa được buổi nhập trong webapp. Buổi từ Google Sheet xóa ở Sheet; buổi "dự kiến" tự mất khi lớp đã có lịch thật' });
    await db.run('delete from teaching_schedule where id = $1', [cur.id]);
    await refreshSchedule(db);
    res.json({ ok: true });
  });

  // Khung "GHI CHÚ" của từng tháng
  router.get('/notes', async (req, res) => {
    const month = String(req.query.month ?? '');
    if (!MONTH_RE.test(month)) throw bad('Tháng không hợp lệ (cần dạng 2026-12)');
    const r = await db.one('select body from schedule_notes where month = $1', [month]);
    res.json({ month, body: r?.body ?? '' });
  });
  router.put('/notes', needEditor, async (req, res) => {
    const month = String(req.body?.month ?? '');
    if (!MONTH_RE.test(month)) throw bad('Tháng không hợp lệ (cần dạng 2026-12)');
    const body = String(req.body?.body ?? '').replace(/\r\n/g, '\n').normalize('NFC').trim();
    if (body.length > 2000) throw bad('Ghi chú tối đa 2000 ký tự');
    await db.run(
      `insert into schedule_notes (month, body, updated_by) values ($1, $2, $3)
       on conflict (month) do update set body = excluded.body, updated_by = excluded.updated_by, updated_at = now()`, [month, body, req.user.id]);
    res.json({ month, body });
  });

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
    const notes = (await db.one('select body from schedule_notes where month = $1', [m[0]]))?.body ?? '';
    const { buildScheduleWorkbook } = require('../services/scheduleExport');   // nạp khi dùng: exceljs không tốn bộ nhớ lúc khởi động
    const buf = await buildScheduleWorkbook(rows, { year, month, program, notes });
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="lich-giang-${m[1]}-${m[2]}${program ? `-${program}` : ''}.xlsx"`,
      'Cache-Control': 'no-store',
    });
    res.send(Buffer.from(buf));
  });
  return router;
};
