// Nhập điểm nhanh (PUT /scores/batch): ghi nhiều ô một lần, ô lỗi/đã bị đổi thì bỏ qua riêng ô đó, quyền như PUT /scores.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('./helpers');
const { importPoints, POINT_SYNC_COLUMNS } = require('../src/services/importPoints');

let t, admin, guest, classId, otherClass, enr, asg;
const url = (c = classId) => `/api/classes/${c}/scores/batch`;
const scoreOf = (code, seq) => t.db.one(`select hs.score::float8 as score, hs.manual from homework_scores hs join enrollments e on e.id = hs.enrollment_id
  join students s on s.id = e.student_id join assignments a on a.id = hs.assignment_id where s.student_code = $1 and a.seq = $2 and a.kind = 'hw'`, [code, seq]);

before(async () => {
  t = await startTestApp();
  await t.addUser('admin@x.com', 'admin');
  await t.addUser('guest@x.com', 'guest');
  admin = await t.login('admin@x.com');
  guest = await t.login('guest@x.com');
  classId = (await admin.post('/api/classes', { code: 'P1.EBA.P101.ON.EE.010126', session_count: 2, hw_count: 3, start_date: '2026-01-01' })).body.id;
  otherClass = (await admin.post('/api/classes', { code: 'P1.EBA.P102.ON.EE.010126', session_count: 2, hw_count: 3, start_date: '2026-01-01' })).body.id;
  await t.db.run("update classes set short_code = 'BAT101', program = 'EBA' where id = $1", [classId]);
  for (const [c, n] of [['P.9101', 'An'], ['P.9102', 'Bình'], ['P.9103', 'Chi']]) await admin.post(`/api/classes/${classId}/students`, { student_code: c, full_name: n });
  enr = Object.fromEntries((await admin.get(`/api/classes/${classId}/students`)).body.map((s) => [s.student_code, s.id]));
  asg = Object.fromEntries((await admin.get(`/api/classes/${classId}/submissions`)).body.assignments.filter((a) => a.kind === 'hw').map((a) => [a.seq, a.id]));
});
after(async () => { await t.close(); });

test('lưu nhiều ô một lần: điểm gõ tay, trả điểm TB; ô y nguyên không bị tính; dấu phẩy chấp nhận', async () => {
  const r = await admin.put(url(), { items: [
    { enrollment_id: enr['P.9101'], assignment_id: asg[1], score: '8', expected: null },
    { enrollment_id: enr['P.9101'], assignment_id: asg[2], score: '7,5', expected: null },
    { enrollment_id: enr['P.9102'], assignment_id: asg[1], score: 9.25, expected: null },
  ] });
  assert.equal(r.status, 200);
  assert.equal(r.body.saved, 3);
  assert.deepEqual(r.body.skipped, []);
  assert.equal(r.body.avgs[enr['P.9101']], 7.75);
  assert.equal(r.body.has_scores, true);
  assert.deepEqual(await scoreOf('P.9101', 2), { score: 7.5, manual: true });
  // gửi lại đúng giá trị đang có → không ghi gì
  const same = await admin.put(url(), { items: [{ enrollment_id: enr['P.9101'], assignment_id: asg[1], score: 8, expected: 8 }] });
  assert.equal(same.body.saved, 0);
});

test('expected cũ → bỏ qua ô đó (người khác vừa đổi), các ô khác vẫn ghi', async () => {
  const r = await admin.put(url(), { items: [
    { enrollment_id: enr['P.9101'], assignment_id: asg[1], score: 3, expected: 1 },   // thực tế là 8
    { enrollment_id: enr['P.9103'], assignment_id: asg[1], score: 6, expected: null },
  ] });
  assert.equal(r.status, 200);
  assert.equal(r.body.saved, 1);
  assert.equal(r.body.skipped.length, 1);
  assert.equal(r.body.skipped[0].reason, 'changed');
  assert.equal(r.body.skipped[0].current.score, 8);
  assert.equal((await scoreOf('P.9101', 1)).score, 8);
  assert.equal((await scoreOf('P.9103', 1)).score, 6);
});

test('xóa điểm gõ tay bằng ô trống được; điểm từ file Excel không xóa được (bỏ qua), nhưng gõ đè được', async () => {
  const HEAD = POINT_SYNC_COLUMNS.slice(0, 5);
  await importPoints(t.db, { headers: HEAD, rows: [['P.9102', 'BAT101', 'HW3', 5, 'Module A']] });
  const r = await admin.put(url(), { items: [
    { enrollment_id: enr['P.9103'], assignment_id: asg[1], score: '', expected: 6 },
    { enrollment_id: enr['P.9102'], assignment_id: asg[3], score: '', expected: 5 },
  ] });
  assert.equal(r.body.saved, 1);
  assert.equal(r.body.skipped[0].reason, 'excel');
  assert.equal(await scoreOf('P.9103', 1), undefined);
  assert.equal((await scoreOf('P.9102', 3)).score, 5);
  const over = await admin.put(url(), { items: [{ enrollment_id: enr['P.9102'], assignment_id: asg[3], score: 9, expected: 5 }] });
  assert.equal(over.body.saved, 1);
  assert.deepEqual(await scoreOf('P.9102', 3), { score: 9, manual: true });
});

test('đầu vào sai: điểm ngoài 0–10, danh sách rỗng, ô không thuộc lớp → lỗi và không ghi gì', async () => {
  const before = await t.db.one('select count(*)::int as n from homework_scores');
  const bad = await admin.put(url(), { items: [{ enrollment_id: enr['P.9102'], assignment_id: asg[1], score: 11, expected: null }] });
  assert.equal(bad.status, 400);
  assert.equal((await admin.put(url(), { items: [] })).status, 400);
  const otherAsg = (await admin.get(`/api/classes/${otherClass}/submissions`)).body.assignments[0].id;
  const wrong = await admin.put(url(), { items: [{ enrollment_id: enr['P.9102'], assignment_id: otherAsg, score: 5, expected: null }] });
  assert.equal(wrong.status, 404);
  assert.equal((await t.db.one('select count(*)::int as n from homework_scores')).n, before.n);
});

test('khách không lưu được điểm', async () => {
  const r = await guest.put(url(), { items: [{ enrollment_id: enr['P.9102'], assignment_id: asg[1], score: 5, expected: null }] });
  assert.equal(r.status, 403);
});
