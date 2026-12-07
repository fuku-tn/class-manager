// Riêng lớp BIH103 (chủ dự án chốt 7/12/2026): HW1–HW5 + Mini Project 1–3 + Capstone; HW5 là Data Statistics (không còn là MP3), MP3 (MECE) là bài riêng.
// Các lớp BIH cũ khác giữ nguyên (HW5 = MP3). GPA của BIH103 KHÔNG đổi (chờ chủ dự án đưa trọng số cho tên module mới).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('./helpers');
const { moduleFor, hwCountFor, bihOwnMini3 } = require('../src/services/scoreModules');
const { applyAlias } = require('../src/services/importPoints');
const gpa = require('../src/services/gpa');

const TOKEN = 'test-sync-token-bih103';
let t;
const realFetch = global.fetch;

before(async () => {
  process.env.SYNC_TOKEN = TOKEN;
  t = await startTestApp();
  await t.db.run("insert into curricula (code, program, name, session_count) values ('BIH-11', 'BIH', 'BIH 11 buổi', 11)");
});
after(async () => { delete process.env.SYNC_TOKEN; await t.close(); });

test('chỉ BIH103 (và BIH106 trở đi) có MP3 là bài riêng', () => {
  assert.deepEqual(['BIH098', 'BIH103', 'BIH105', 'BIH106', 'BIH109'].map(bihOwnMini3), [false, true, false, true, true]);
});

test('Module của BIH103 theo tên mới; lớp BIH cũ khác giữ Module cũ', () => {
  const m = (kind, seq) => moduleFor('BIH103', kind, seq);
  assert.deepEqual([m('hw', 1), m('hw', 2), m('hw', 3), m('hw', 4), m('hw', 5), m('mini', 1), m('mini', 2), m('mini', 3), m('capstone', 1)],
    ['Business Intelligence Literacy', 'Data Transformation', 'Data Transformation', 'Data Model & DAX', 'Data Statistics',
      'Data Visualization (IBCS)', 'Dashboard Reporting', 'MECE', 'Project']);
  assert.equal(moduleFor('BIH098', 'hw', 3), 'Data Modeling');
  assert.equal(hwCountFor('BIH103'), 5);
});

test('điểm "Mini Project 3" của BIH103 lưu vào chính MP3 (không vào HW5); BIH098 vẫn lưu vào HW5', () => {
  assert.deepEqual(applyAlias('BIH103', { kind: 'mini', seq: 3 }), { kind: 'mini', seq: 3 });
  assert.deepEqual(applyAlias('BIH098', { kind: 'mini', seq: 3 }), { kind: 'hw', seq: 5 });
});

test('GPA của BIH103 giữ nguyên cấu trúc cũ (không đổi kết quả khi đổi tên bài)', () => {
  assert.deepEqual(gpa.moduleSpec('BIH103'), gpa.moduleSpec('BIH098'));
});

test('hiển thị: HW5 của BIH103 là HW5 (không còn là MP3), BIH098 vẫn là MP3', async () => {
  const { assignmentLabel, sortAssignments } = await import('../public/js/class-filter.mjs');
  const a = { kind: 'hw', seq: 5 };
  assert.equal(assignmentLabel(a, { short_code: 'BIH103', program: 'BIH' }), 'HW5');
  assert.equal(assignmentLabel(a, { short_code: 'BIH098', program: 'BIH' }), 'MP3');
  const list = [['capstone', 1], ['mini', 3], ['mini', 2], ['mini', 1], ['hw', 5], ['hw', 4], ['hw', 3], ['hw', 2], ['hw', 1]].map(([kind, seq]) => ({ kind, seq }));
  const c = { short_code: 'BIH103', program: 'BIH' };
  assert.deepEqual(sortAssignments(list, c).map((x) => assignmentLabel(x, c)), ['HW1', 'HW2', 'HW3', 'HW4', 'HW5', 'MP1', 'MP2', 'MP3', 'Capstone']);
});

test('đồng bộ Sheet: BIH103 được tạo sẵn đủ 9 bài (thêm MP3), lớp BIH cũ khác không bị thêm', async () => {
  const COURSE = { headers: ['COURSE', 'COURSE ID', 'STARTDATE', 'ENDDATE', 'NEXT COURSE'],
    rows: [['BIH103', 'P2.BIH.P103.HY.AA.120926', '2026-09-12', '2026-11-21', null], ['BIH098', 'P2.BIH.P098.HY.EE.300626', '2026-06-30', '2026-08-20', null]] };
  const tx = { headers: ['STUDENT ID', 'CUSTOMER ID', 'FULL NAME', 'EMAIL', 'PHONE', 'COURSE', 'MODE', 'GENDER', 'STATUS', 'REGISTRATION SOURCE'],
    rows: [['P.1', 'C1', 'An', null, null, 'BIH103', 'Hybrid', 'Male', 'Đã thanh toán', 'Form'], ['P.2', 'C2', 'Bình', null, null, 'BIH098', 'Hybrid', 'Female', 'Đã thanh toán', 'Form']] };
  const r = await realFetch(`${t.base}/api/sync/transactions`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sync-Token': TOKEN }, body: JSON.stringify({ transactions: tx, course: COURSE }) });
  assert.equal(r.status, 200, await r.text());
  const bai = async (sc) => (await t.db.all("select a.kind || ':' || a.seq k from assignments a join classes c on c.id = a.class_id where c.short_code = $1 order by a.kind, a.seq", [sc])).map((x) => x.k);
  assert.deepEqual(await bai('BIH103'), ['capstone:1', 'hw:1', 'hw:2', 'hw:3', 'hw:4', 'hw:5', 'mini:1', 'mini:2', 'mini:3']);
  assert.deepEqual(await bai('BIH098'), []);
});

test('tốt nghiệp tự động: BIH103 vẫn xét HW1–HW5; nhãn bài HW5 không bị đổi thành MP3', () => {
  const { autoRulesFor } = require('../src/services/graduation');
  assert.equal(autoRulesFor({ code: 'BIH-11', program: 'BIH' }, 'BIH103').hw_max, 5);
});
