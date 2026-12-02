// Lớp BIH TỪ BIH106 TRỞ ĐI (chủ dự án chốt 2/12/2026): HW1 Business Intelligence Literacy · HW2 Data Transformation · HW3 Data Model & DAX ·
// HW4 Data Statistics · Mini Project 1 Data Visualization (IBCS) · Mini Project 2 Data Storytelling & Dashboard Reporting · Mini Project 3 MECE Framework ·
// Capstone Project. Thứ tự: HW1 → HW2 → HW3 → MP1 → MP2 → HW4 → MP3 → Capstone. Lớp trước BIH106 giữ nguyên (MP3 = HW5).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('./helpers');
const { moduleFor, hwCountFor, bihIsNew } = require('../src/services/scoreModules');
const { applyAlias } = require('../src/services/importPoints');
const gpa = require('../src/services/gpa');

const TOKEN = 'test-sync-token-bih-new';
let t;
const realFetch = global.fetch;

before(async () => {
  process.env.SYNC_TOKEN = TOKEN;
  t = await startTestApp();
  await t.db.run("insert into curricula (code, program, name, session_count) values ('BIH-20', 'BIH', 'BIH 20 buổi', 20)");
});
after(async () => { delete process.env.SYNC_TOKEN; await t.close(); });

test('chỉ lớp BIH từ BIH106 trở đi dùng bộ bài mới', () => {
  assert.deepEqual(['BIH105', 'BIH106', 'BIH109', 'BIH100', 'BIE109'].map(bihIsNew), [false, true, true, false, false]);
});

test('Module theo bộ bài mới; lớp trước BIH106 giữ Module cũ', () => {
  const m = (kind, seq) => moduleFor('BIH109', kind, seq);
  assert.deepEqual([m('hw', 1), m('hw', 2), m('hw', 3), m('hw', 4), m('mini', 1), m('mini', 2), m('mini', 3), m('capstone', 1)],
    ['Business Intelligence Literacy', 'Data Transformation', 'Data Model & DAX', 'Data Statistics', 'Data Visualization (IBCS)',
      'Data Storytelling & Dashboard Reporting', 'MECE Framework', 'Project']);
  assert.equal(moduleFor('BIH105', 'hw', 1), 'Data Transformation');
  assert.equal(moduleFor('BIH106', 'hw', 1), 'Business Intelligence Literacy');
  assert.deepEqual([hwCountFor('BIH109'), hwCountFor('BIH106'), hwCountFor('BIH105')], [4, 4, 5]);
});

test('điểm "Mini Project 3": BIH mới lưu vào chính MP3, lớp trước BIH106 vẫn lưu vào HW5', () => {
  assert.deepEqual(applyAlias('BIH109', { kind: 'mini', seq: 3 }), { kind: 'mini', seq: 3 });
  assert.deepEqual(applyAlias('BIH106', { kind: 'mini', seq: 3 }), { kind: 'mini', seq: 3 });
  assert.deepEqual(applyAlias('BIH105', { kind: 'mini', seq: 3 }), { kind: 'hw', seq: 5 });
});

test('GPA/Transcript: BIH mới chưa có trọng số → mỗi bài một module chia đều, chưa xuất Transcript; lớp trước BIH106 giữ cấu trúc cũ', () => {
  assert.equal(gpa.moduleSpec('BIH109'), null);
  assert.equal(gpa.moduleSpec('BIH106'), null);
  assert.ok(gpa.moduleSpec('BIH105')?.length > 0);
});

test('thứ tự cột: HW1 → HW2 → HW3 → MP1 → MP2 → HW4 → MP3 → Capstone; lớp trước BIH106 không đổi', async () => {
  const { sortAssignments, assignmentLabel } = await import('../public/js/class-filter.mjs');
  const list = [['capstone', 1], ['mini', 3], ['hw', 4], ['mini', 2], ['mini', 1], ['hw', 3], ['hw', 2], ['hw', 1]].map(([kind, seq]) => ({ kind, seq }));
  const nw = { short_code: 'BIH109', program: 'BIH' };
  assert.deepEqual(sortAssignments(list, nw).map((a) => assignmentLabel(a, nw)), ['HW1', 'HW2', 'HW3', 'MP1', 'MP2', 'HW4', 'MP3', 'Capstone']);
  const old = { short_code: 'BIH105', program: 'BIH' };
  assert.deepEqual(sortAssignments([{ kind: 'hw', seq: 5 }, { kind: 'mini', seq: 1 }, { kind: 'hw', seq: 1 }], old).map((a) => assignmentLabel(a, old)), ['HW1', 'MP1', 'MP3']);
});

test('đồng bộ Sheet: lớp BIH từ BIH106 trở đi được tạo sẵn đủ 8 bài; lớp trước BIH106 không bị thêm', async () => {
  const COURSE = { headers: ['COURSE', 'COURSE ID', 'STARTDATE', 'ENDDATE', 'NEXT COURSE'],
    rows: [['BIH105', 'P2.BIH.P105.HY.EE.121126', '2026-11-12', '2027-01-31', null], ['BIH109', 'P2.BIH.P109.HY.EE.090127', '2027-01-09', '2027-04-30', null]] };
  const tx = { headers: ['STUDENT ID', 'CUSTOMER ID', 'FULL NAME', 'EMAIL', 'PHONE', 'COURSE', 'MODE', 'GENDER', 'STATUS', 'REGISTRATION SOURCE'],
    rows: [['P.1', 'C1', 'An', null, null, 'BIH105', 'Hybrid', 'Male', 'Đã thanh toán', 'Form'], ['P.2', 'C2', 'Bình', null, null, 'BIH109', 'Hybrid', 'Female', 'Đã thanh toán', 'Form']] };
  const r = await realFetch(`${t.base}/api/sync/transactions`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sync-Token': TOKEN }, body: JSON.stringify({ transactions: tx, course: COURSE }) });
  assert.equal(r.status, 200, await r.text());
  const bai = async (sc) => (await t.db.all("select a.kind || ':' || a.seq k from assignments a join classes c on c.id = a.class_id where c.short_code = $1 order by a.kind, a.seq", [sc])).map((x) => x.k);
  assert.deepEqual(await bai('BIH109'), ['capstone:1', 'hw:1', 'hw:2', 'hw:3', 'hw:4', 'mini:1', 'mini:2', 'mini:3']);
  assert.deepEqual(await bai('BIH105'), []);
});

test('tốt nghiệp tự động BIH-20: lớp mới xét HW1–HW4 (MP1–MP3 + Capstone vẫn bắt buộc khi đã giao); lớp cũ giữ HW1–HW5', () => {
  const { autoRulesFor } = require('../src/services/graduation');
  const cur = { code: 'BIH-20', program: 'BIH' };
  assert.equal(autoRulesFor(cur, 'BIH109').hw_max, 4);
  assert.equal(autoRulesFor(cur, 'BIH106').hw_max, 4);
  assert.equal(autoRulesFor(cur, 'BIH105').hw_max, 5);
});
