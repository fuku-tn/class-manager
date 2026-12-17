// Xuất Excel điểm của lớp (chỉ điểm): cột Final Test, điểm TB tính ở stats, khách bị chặn.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const { startTestApp } = require('./helpers');

let t, admin, guest, classId, enr, asg;
const rowValues = (ws, n) => ws.getRow(n).values.slice(1);

before(async () => {
  t = await startTestApp();
  await t.addUser('admin@x.com', 'admin');
  await t.addUser('guest@x.com', 'guest');
  admin = await t.login('admin@x.com');
  guest = await t.login('guest@x.com');
  classId = (await admin.post('/api/classes', { code: 'P1.EBA.P101.ON.EE.010126', session_count: 2, hw_count: 2, start_date: '2026-01-01' })).body.id;
  await t.db.run("update classes set short_code = 'EXP101', program = 'EBA' where id = $1", [classId]);
  for (const [c, n] of [['P.9201', 'An'], ['P.9202', 'Bình']]) await admin.post(`/api/classes/${classId}/students`, { student_code: c, full_name: n });
  await t.db.run("insert into assignments (class_id, kind, seq, title) values ($1, 'mini', 9, 'Final Test')", [classId]);
  enr = Object.fromEntries((await admin.get(`/api/classes/${classId}/students`)).body.map((s) => [s.student_code, s.id]));
  const list = (await admin.get(`/api/classes/${classId}/submissions`)).body.assignments;
  asg = Object.fromEntries(list.map((a) => [a.kind === 'mini' ? 'ft' : `${a.kind}${a.seq}`, a.id]));
  await admin.put(`/api/classes/${classId}/scores`, { enrollment_id: enr['P.9201'], assignment_id: asg.hw1, score: 8 });
  await admin.put(`/api/classes/${classId}/scores`, { enrollment_id: enr['P.9201'], assignment_id: asg.ft, score: 6 });
  await admin.put(`/api/classes/${classId}/submissions`, { enrollment_id: enr['P.9202'], assignment_id: asg.hw1, status: 'submitted' });
});
after(async () => { await t.close(); });

test('admin: file chỉ có điểm — không dấu nộp, % HW, trạng thái; có Final Test, Điểm TB học viên và từng bài', async () => {
  const r = await admin.raw(`/api/classes/${classId}/homework/export`);
  assert.equal(r.status, 200);
  assert.match(r.type, /spreadsheetml/);
  assert.match(r.disposition, /diem-EXP101\.xlsx/);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(r.buf);
  const ws = wb.getWorksheet('Bài tập');
  const head = rowValues(ws, 3);
  assert.deepEqual(head.slice(0, 3), ['STT', 'Mã học viên', 'Họ và tên']);
  assert.ok(head.includes('Final Test') && head.includes('HW1') && head.includes('Điểm TB'));
  assert.ok(!head.includes('Trạng thái') && !head.some((x) => /HW hoàn thành/.test(x)));
  const col = (n) => head.indexOf(n);
  const an = rowValues(ws, 4); const binh = rowValues(ws, 5); const foot = rowValues(ws, 6);
  assert.equal(an[1], 'P.9201');
  assert.equal(an[col('HW1')], 8);
  assert.equal(an[col('Final Test')], 6);
  assert.equal(an[col('Điểm TB')], 7);
  assert.equal(binh[col('HW1')] ?? null, null);   // đã nộp nhưng chưa có điểm → ô trống
  assert.equal(foot[col('HW1')], 8);
  assert.ok(!JSON.stringify([an, binh, foot]).includes('✓'));
});

test('khách không xuất được điểm (403)', async () => {
  assert.equal((await guest.raw(`/api/classes/${classId}/homework/export`)).status, 403);
});
