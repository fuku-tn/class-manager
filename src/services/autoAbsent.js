// Tự đánh "Vắng" cho ô điểm danh còn TRỐNG của buổi ĐÃ HỌC XONG và ĐÃ ĐIỂM DANH XONG (chủ dự án chốt 3/12/2026).
// "Đã học xong và điểm danh xong" = buổi có ít nhất 1 học viên CÓ MẶT, và
//   - đã có một buổi SAU đó cũng có người có mặt (lớp đã sang buổi mới), hoặc
//   - lớp đã qua buổi cuối (giai đoạn khác "chưa diễn ra"/"đang học" — tính ở timing.js).
// Vì vậy KHÔNG đụng: buổi đang điểm danh dở (buổi mới nhất của lớp đang học) và buổi tương lai chỉ có vài ô vắng/có phép ghi trước.
// Chỉ học viên đang học/hoàn thành (đúng sĩ số mà stats.js tính); chỉ THÊM ô trống (không đổi ô đã có); updated_by = null (hệ thống).
// Số liệu không đổi: ô trống của buổi đã diễn ra vốn đã được tính là vắng (stats.js) — việc này chỉ ghi rõ ra cho dễ nhìn.
const { TIMING_SQL } = require('./timing');

const OPEN = ['upcoming', 'running'];

// Các buổi đủ điều kiện của một lớp + học viên cần ghi vắng. dryRun: chỉ đếm, không ghi.
async function fillAbsent(db, classId, { dryRun = false } = {}) {
  const cls = await db.one(`select c.id, c.end_date, ${TIMING_SQL} as timing from classes c where c.id = $1`, [classId]);
  if (!cls || cls.timing === 'upcoming') return { inserted: 0, ids: [] };
  // Lớp không có ngày kết thúc: không coi là đã qua buổi cuối (buổi mới nhất có thể đang điểm danh dở)
  const ended = !!cls.end_date && !OPEN.includes(cls.timing);
  const sql = `
    with s as (
      select s.id, s.session_no, exists (select 1 from attendance a where a.session_id = s.id and a.status = 'present') as has_p
        from sessions s where s.class_id = $1),
    done as (
      select s1.id from s s1
       where s1.has_p and ($2::boolean or exists (select 1 from s s2 where s2.has_p and s2.session_no > s1.session_no))),
    todo as (
      select e.id as enrollment_id, d.id as session_id from done d
        cross join enrollments e
       where e.class_id = $1 and e.course_status in ('active', 'completed')
         and not exists (select 1 from attendance a where a.enrollment_id = e.id and a.session_id = d.id))`;
  if (dryRun) {
    const r = await db.one(`${sql} select count(*)::int as n from todo`, [classId, ended]);
    return { inserted: r.n, ids: [], dryRun: true };
  }
  const rows = await db.all(`${sql}
    insert into attendance (enrollment_id, session_id, status) select enrollment_id, session_id, 'absent' from todo
    on conflict (enrollment_id, session_id) do nothing returning id`, [classId, ended]);
  return { inserted: rows.length, ids: rows.map((r) => Number(r.id)) };
}

// Quét các lớp đang học / vừa qua buổi cuối (kết thúc trong `days` ngày) — dùng sau mỗi lượt đồng bộ Sheet.
async function fillAbsentRecent(db, { days = 45, dryRun = false } = {}) {
  const classes = await db.all(
    `select c.id, c.short_code from classes c
      where ${TIMING_SQL} <> 'upcoming'
        and coalesce(c.end_date, c.start_date + 90) >= (now() at time zone 'Asia/Ho_Chi_Minh')::date - $1::int`, [days]);
  const out = [];
  for (const c of classes) {
    const r = await fillAbsent(db, c.id, { dryRun }).catch((e) => { console.error('autoAbsent', c.id, e.message); return { inserted: 0, ids: [] }; });
    if (r.inserted) out.push({ class_id: c.id, short_code: c.short_code, inserted: r.inserted, ids: r.ids });
  }
  return { classes: classes.length, changed: out };
}

// Dùng ở route: không bao giờ ném lỗi ra ngoài.
const safe = (p) => p.catch((e) => { console.error('autoAbsent:', e.message); return { inserted: 0, ids: [], changed: [] }; });

module.exports = { fillAbsent, fillAbsentRecent, safe };
