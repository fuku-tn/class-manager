// Buổi đã học xong + đã điểm danh xong: ô còn trống của học viên đang học tự thành "Vắng" (chủ dự án chốt 3/12/2026).
// Chỉ khi buổi đã "yên" QUIET_HOURS giờ (không ai sửa ô nào) — không đụng buổi đang điểm danh, kể cả điểm danh bù buổi cũ.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('./helpers');
const { fillAbsent, fillAbsentRecent } = require('../src/services/autoAbsent');

let t, admin, classId, ses, enr;
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const cell = async (code, n) => (await t.db.one(
  `select a.status from attendance a join enrollments e on e.id = a.enrollment_id join students s on s.id = e.student_id join sessions x on x.id = a.session_id
    where s.student_code = $1 and x.session_no = $2 and x.class_id = $3`, [code, n, classId]))?.status ?? null;
const quiet = () => t.db.run("update attendance set updated_at = now() - interval '7 hours'");   // như đã điểm danh xong từ 7 giờ trước

before(async () => {
  t = await startTestApp();
  await t.addUser('admin@x.com', 'admin');
  admin = await t.login('admin@x.com');
  classId = (await admin.post('/api/classes', { code: 'AA.01', session_count: 4, hw_count: 0, start_date: day(-10) })).body.id;
  await t.db.run('update classes set end_date = $1 where id = $2', [day(20), classId]);   // đang học
  for (const [c, n] of [['A', 'An'], ['B', 'Bình'], ['C', 'Chi'], ['D', 'Dũng']]) await admin.post(`/api/classes/${classId}/students`, { student_code: c, full_name: n });
  ses = (await t.db.all('select id, session_no from sessions where class_id = $1 order by session_no', [classId])).map((s) => s.id);
  enr = Object.fromEntries((await admin.get(`/api/classes/${classId}/students`)).body.map((s) => [s.student_code, s.id]));
  await t.db.run("update enrollments set course_status = 'deferred' where id = $1", [enr.D]);   // bảo lưu: không bị ghi vắng
});
after(async () => { await t.close(); });

const mark = (code, i, status, expected) => admin.put(`/api/classes/${classId}/attendance`,
  { enrollment_id: enr[code], session_id: ses[i], status, ...(expected !== undefined ? { expected } : {}) });

test('điểm danh từng ô KHÔNG tự ghi vắng ngay (kể cả điểm danh bù buổi cũ): không gây lỗi "ô vừa bị đổi"', async () => {
  assert.equal((await mark('A', 1, 'present')).status, 200);          // buổi 2 có người có mặt
  assert.equal((await mark('A', 0, 'present')).status, 200);          // điểm danh bù buổi 1
  assert.equal((await mark('B', 0, 'present', null)).status, 200);    // ô tiếp theo vẫn trống như giảng viên đang thấy
  assert.deepEqual([await cell('C', 1)], [null]);
  assert.equal((await fillAbsent(t.db, classId)).inserted, 0);       // vừa sửa xong → chưa "yên" → chưa ghi
});

test('buổi đã yên + đã có buổi sau có người có mặt → ô trống thành Vắng; ô đã có giữ nguyên; người bảo lưu không bị ghi', async () => {
  assert.equal((await mark('C', 3, 'excused')).status, 200);   // xin phép trước buổi 4 (tương lai)
  await quiet();
  const r = await fillAbsent(t.db, classId);
  assert.equal(r.inserted, 1);
  assert.deepEqual([await cell('A', 1), await cell('B', 1), await cell('C', 1), await cell('D', 1)], ['present', 'present', 'absent', null]);
  assert.deepEqual([await cell('B', 2), await cell('C', 2)], [null, null]);   // buổi 2 là buổi mới nhất của lớp đang học
  assert.deepEqual([await cell('A', 4), await cell('B', 4)], [null, null]);   // buổi tương lai chỉ có ô có phép: không đụng
  const by = await t.db.one('select updated_by from attendance where enrollment_id = $1 and session_id = $2', [enr.C, ses[0]]);
  assert.equal(by.updated_by, null);   // do hệ thống ghi
});

test('lớp đã qua buổi cuối → buổi cuối có người có mặt cũng được ghi vắng; tỉ lệ chuyên cần không đổi; chạy lại không thêm gì', async () => {
  await t.db.run('update classes set end_date = $1 where id = $2', [day(-1), classId]);   // giai đoạn nộp & chấm bài
  const rates = async () => (await admin.get(`/api/classes/${classId}/attendance`)).body.rows.map((r) => [r.enrollment_id, r.attendance_rate]);
  const before = await rates();
  const r = await fillAbsent(t.db, classId);
  assert.equal(r.inserted, 2);
  assert.deepEqual([await cell('B', 2), await cell('C', 2)], ['absent', 'absent']);
  assert.deepEqual(await rates(), before);
  assert.equal((await fillAbsent(t.db, classId)).inserted, 0);
});

test('quét sau đồng bộ (mọi lớp trong phạm vi) và chạy thử chỉ đếm', async () => {
  assert.deepEqual((await fillAbsentRecent(t.db, { dryRun: true })).changed, []);
  const r = await fillAbsent(t.db, classId, { dryRun: true });
  assert.equal(r.dryRun, true);
  assert.equal(r.inserted, 0);
});
