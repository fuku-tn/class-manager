// Chương trình FSA có 4 buổi (chủ dự án chốt 1/12/2026): lớp FSA mới từ Sheet tự gán giáo trình FSA-4 và có đủ 4 buổi (Buổi 1–4).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('./helpers');

const TOKEN = 'test-sync-token-fsa';
let t;
const realFetch = global.fetch;
const TX_HEAD = ['STUDENT ID', 'CUSTOMER ID', 'FULL NAME', 'EMAIL', 'PHONE', 'COURSE', 'MODE', 'GENDER', 'STATUS', 'REGISTRATION SOURCE'];
const COURSE = { headers: ['COURSE', 'COURSE ID', 'STARTDATE', 'ENDDATE', 'NEXT COURSE', 'DAYS OF WEEK'],
  rows: [['FSA023', 'P5.FSA.P023.HY.EE.011226', '2026-12-01', '2026-12-10', null, '35']] };
const post = (body) => realFetch(`${t.base}/api/sync/transactions`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sync-Token': TOKEN }, body: JSON.stringify(body),
}).then(async (r) => ({ status: r.status, body: await r.json() }));

before(async () => {
  process.env.SYNC_TOKEN = TOKEN;
  t = await startTestApp();
  await t.addUser('admin@x.com', 'admin');
  await t.db.run("insert into curricula (code, program, name, session_count) values ('FSA-4', 'FSA', 'FSA — 4 buổi', 4)");
});
after(async () => { delete process.env.SYNC_TOKEN; await t.close(); });

test('lớp FSA từ Sheet: tự gán giáo trình FSA-4 và có đúng 4 buổi; chạy lại không thêm buổi', async () => {
  const tx = { headers: TX_HEAD, rows: [['P.1', 'C1', 'Nguyễn An', null, null, 'FSA023', 'Hybrid', 'Male', 'Đã thanh toán', 'Form']] };
  const r = await post({ transactions: tx, course: COURSE });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const c = await t.db.one("select c.id, c.days_of_week, c.start_date::text sd, c.end_date::text ed, u.code cur from classes c left join curricula u on u.id = c.curriculum_id where c.short_code = 'FSA023'");
  assert.deepEqual([c.cur, c.days_of_week, c.sd, c.ed], ['FSA-4', '35', '2026-12-01', '2026-12-10']);
  const s = await t.db.all('select session_no n from sessions where class_id = $1 order by 1', [c.id]);
  assert.deepEqual(s.map((x) => x.n), [1, 2, 3, 4]);
  await post({ transactions: tx, course: COURSE });
  assert.equal((await t.db.all('select 1 from sessions where class_id = $1', [c.id])).length, 4);
});
