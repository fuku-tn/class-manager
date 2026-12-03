// Tự đánh "Vắng" cho ô điểm danh còn TRỐNG của buổi ĐÃ HỌC XONG và ĐÃ ĐIỂM DANH XONG (chủ dự án chốt 3/12/2026).
// "Đã học xong và điểm danh xong" = buổi có ít nhất 1 học viên CÓ MẶT, KHÔNG có ô nào được sửa trong QUIET_HOURS giờ gần đây, và
//   - đã có một buổi SAU đó cũng có người có mặt (lớp đã sang buổi mới), hoặc
//   - lớp có ngày kết thúc và đã qua buổi cuối (giai đoạn khác "chưa diễn ra"/"đang học"/"chưa rõ" — tính ở timing.js).
// Khoảng "yên" QUIET_HOURS chống ghi vắng lúc đang điểm danh: điểm danh bù một buổi cũ, "Bỏ tất cả" rồi điểm danh lại, hay bấm nhầm "Có mặt"
// ở buổi sau đều không làm các ô còn lại của buổi đang sửa bị ghi Vắng (nếu ghi ngay, giảng viên sẽ gặp lỗi "ô vừa được người khác đổi"
// và nút "Cả lớp ✓" không đổi được các ô đã thành Vắng). Vì vậy KHÔNG chạy sau từng ô điểm danh — chỉ chạy sau đồng bộ Sheet và bằng script.
// Buổi tương lai chỉ có vài ô vắng/có phép ghi trước (chưa ai có mặt) không bị đụng. Chỉ học viên đang học/hoàn thành (đúng sĩ số stats.js);
// chỉ THÊM ô trống (không đổi ô đã có); updated_by = null (hệ thống). Tỉ lệ chuyên cần không đổi: ô trống của buổi đã diễn ra vốn đã tính là vắng.
const { TIMING_SQL } = require('./timing');

const QUIET_HOURS = 6;

// Một câu SQL cho mọi lớp trong phạm vi (không lặp từng lớp). classIds: chỉ các lớp này (null = theo `days`).
async function run(db, { classIds = null, days = 45, dryRun = false } = {}) {
  const sql = `
    with cls as (
      select c.id, (c.end_date is not null and (${TIMING_SQL}) not in ('upcoming', 'running', 'unknown')) as ended
        from classes c
       where (${TIMING_SQL}) not in ('upcoming', 'unknown')
         and ($1::bigint[] is not null and c.id = any($1::bigint[])
              or $1::bigint[] is null and coalesce(c.end_date, c.start_date + 90) >= (now() at time zone 'Asia/Ho_Chi_Minh')::date - $2::int)),
    s as (
      select s.id, s.class_id, s.session_no,
             exists (select 1 from attendance a where a.session_id = s.id and a.status = 'present') as has_p,
             (select max(a.updated_at) from attendance a where a.session_id = s.id) as last_edit
        from sessions s join cls on cls.id = s.class_id),
    done as (
      select s1.id, s1.class_id from s s1 join cls on cls.id = s1.class_id
       where s1.has_p and s1.last_edit < now() - make_interval(hours => $3::int)
         and (cls.ended or exists (select 1 from s s2 where s2.class_id = s1.class_id and s2.has_p and s2.session_no > s1.session_no))),
    todo as (
      select e.id as enrollment_id, d.id as session_id, d.class_id from done d
        join enrollments e on e.class_id = d.class_id and e.course_status in ('active', 'completed')
       where not exists (select 1 from attendance a where a.enrollment_id = e.id and a.session_id = d.id))`;
  const params = [classIds, days, QUIET_HOURS];
  const rows = dryRun
    ? await db.all(`${sql} select class_id, null::bigint as id from todo`, params)
    : await db.all(`${sql}, ins as (
        insert into attendance (enrollment_id, session_id, status) select enrollment_id, session_id, 'absent' from todo
        on conflict (enrollment_id, session_id) do nothing returning id, session_id)
      select ins.id, x.class_id from ins join sessions x on x.id = ins.session_id`, params);
  const by = new Map();
  for (const r of rows) {
    const k = Number(r.class_id);
    const g = by.get(k) ?? { class_id: k, inserted: 0, ids: [] };
    g.inserted++; if (r.id != null) g.ids.push(Number(r.id));
    by.set(k, g);
  }
  if (by.size) {
    const names = await db.all('select id, short_code from classes where id = any($1::bigint[])', [[...by.keys()]]);
    for (const n of names) by.get(Number(n.id)).short_code = n.short_code;
  }
  return [...by.values()];
}

// Một lớp (dùng trong test/script).
async function fillAbsent(db, classId, { dryRun = false } = {}) {
  const [r] = await run(db, { classIds: [classId], dryRun });
  return { inserted: r?.inserted ?? 0, ids: r?.ids ?? [], ...(dryRun ? { dryRun: true } : {}) };
}

// Các lớp đang học / vừa qua buổi cuối (kết thúc trong `days` ngày) — chạy sau mỗi lượt đồng bộ Sheet.
async function fillAbsentRecent(db, { days = 45, dryRun = false } = {}) {
  const changed = await run(db, { days, dryRun });
  return { changed };
}

// Dùng ở route: không bao giờ ném lỗi ra ngoài.
const safe = (p) => p.catch((e) => { console.error('autoAbsent:', e.message); return { inserted: 0, ids: [], changed: [] }; });

module.exports = { fillAbsent, fillAbsentRecent, safe, QUIET_HOURS };
