// Buổi đã học xong + đã điểm danh xong: ô còn trống của học viên đang học tự thành "Vắng" (chủ dự án chốt 3/12/2026).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('./helpers');
const { fillAbsent } = require('../src/services/autoAbsent');

let t, admin, classId, ses, enr;
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const cell = async (code, n) => (await t.db.one(
  `select a.status from attendance a join enrollments e on e.id = a.enrollment_id join students s on s.id = e.student_id join sessions x on x.id = a.session_id
    where s.student_code = $1 and x.session_no = $2 and x.class_id = $3`, [code, n, classId]))?.status ?? null;

before(async () => {
  t = await startTestApp();
  await t.addUser('admin@x.com', 'admin');
  admin = await t.login('admin@x.com');
  classId = (await admin.post('/api/classes', { code: 'AA.01', session_count: 4, hw_count: 0, start_date: day(-10) })).body.id;
  await t.db.run('update classes set end_date = $1 where id = $2', [day(20), classId]);   // đang học
  for (const [c, n] of [['A', 'An'], ['B', 'Bình'], ['C', 'Chi'], ['D', 'Dũng']]) await admin.post(`/api/classes/${classId}/students`, { student_code: c, full_name: n });
  ses = (await t.db.all('select id, session_no from sessions where class_id = $1 order by session_no', [classId])).map((s) => s.id);
  enr = Object.fromEntries((await admin.get(`/api/classes/${classId}/students`)).body.map((s) => [s.student_code, s.id]));
  const d = (await t.db.one("select id from enrollments where id = $1", [enr.D])).id;
  await t.db.run("update enrollments set course_status = 'deferred' where id = $1", [d]);   // bảo lưu: không bị ghi vắng
});
after(async () => { await t.close(); });

const mark = (code, i, status) => admin.put(`/api/classes/${classId}/attendance`, { enrollment_id: enr[code], session_id: ses[i], status });

test('buổi đang điểm danh dở (buổi mới nhất) KHÔNG bị ghi vắng', async () => {
  assert.equal((await mark('A', 0, 'present')).status, 200);
  assert.deepEqual([await cell('B', 1), await cell('C', 1)], [null, null]);
});

test('điểm danh sang buổi mới → ô trống của buổi trước thành Vắng; ô đã có giữ nguyên; người bảo lưu không bị ghi', async () => {
  assert.equal((await mark('C', 0, 'excused')).status, 200);
  assert.equal((await mark('A', 1, 'present')).status, 200);
  assert.deepEqual([await cell('A', 1), await cell('B', 1), await cell('C', 1), await cell('D', 1)], ['present', 'absent', 'excused', null]);
  assert.deepEqual([await cell('B', 2), await cell('C', 2)], [null, null]);   // buổi 2 vẫn đang điểm danh
  const ev = await t.db.one("select updated_by from attendance a join sessions x on x.id = a.session_id where x.session_no = 1 and x.class_id = $1 and a.enrollment_id = $2", [classId, enr.B]);
  assert.equal(ev.updated_by, null);   // do hệ thống ghi
});

test('buổi tương lai chỉ có ô vắng/có phép ghi trước (chưa ai có mặt) không bị ghi vắng hàng loạt', async () => {
  assert.equal((await mark('B', 3, 'excused')).status, 200);   // xin phép trước buổi 4
  await fillAbsent(t.db, classId);
  assert.deepEqual([await cell('A', 4), await cell('C', 4)], [null, null]);
});

test('lớp đã qua buổi cuối → buổi cuối có người có mặt cũng được ghi vắng; chạy lại không thêm gì', async () => {
  await t.db.run('update classes set end_date = $1 where id = $2', [day(-1), classId]);   // giai đoạn nộp & chấm bài
  const rates = async () => (await admin.get(`/api/classes/${classId}/attendance`)).body.rows.map((r) => [r.enrollment_id, r.attendance_rate]);
  const before = await rates();
  const r = await fillAbsent(t.db, classId);
  assert.ok(r.inserted >= 2);
  assert.deepEqual([await cell('B', 2), await cell('C', 2)], ['absent', 'absent']);
  assert.equal((await fillAbsent(t.db, classId)).inserted, 0);
  // tỉ lệ chuyên cần không đổi so với trước (ô trống vốn đã tính là vắng)
  assert.deepEqual(await rates(), before);
});

test('chạy thử chỉ đếm, không ghi', async () => {
  const r = await fillAbsent(t.db, classId, { dryRun: true });
  assert.equal(r.dryRun, true);
  assert.equal(r.inserted, 0);
});
