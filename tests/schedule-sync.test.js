// Lịch giảng dạy từ bảng Calendar của Google Sheet: đồng bộ (thay toàn bộ), chốt chặn, phân quyền xem, script Apps Script.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startTestApp } = require('./helpers');
const { parseShift, parseDate, parseScheduleRows, SCHEDULE_COLUMNS } = require('../src/services/importSchedule');

const TOKEN = 'schedule-test-token';
const realFetch = global.fetch;
let t, admin, gv, guest, c1, c2;

const HEAD = ['Ngày', 'Buổi', 'Khóa', 'Nội dung', 'Số buổi', 'Hình thức', 'Loại', 'Ghi chú'];
const post = (rows, headers = HEAD, token = TOKEN) => realFetch(`${t.base}/api/sync/schedule`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sync-Token': token },
  body: JSON.stringify({ schedule: { headers, rows } }),
}).then(async (r) => ({ status: r.status, body: await r.json() }));
const row = (date, shift, course, content, no, note = null, mode = 'Offline', seg = 'B2C') => [date, shift, course, content, no, mode, seg, note];

test('đọc ca, ngày, bảng: S/T/C, yyyy-mm-dd và dd/mm/yyyy; mã khóa chuẩn hóa; cột lạ không đọc', () => {
  assert.deepEqual(['S', 'sáng', 'T', 'Tối', 'C', 'Chiều', 'Cả ngày', 'x', null].map(parseShift),
    ['morning', 'morning', 'evening', 'evening', 'afternoon', 'afternoon', 'full_day', null, null]);
  assert.deepEqual(['2026-09-06', '06/09/2026', '6/9/2026', '31/02/2026', 'abc', ''].map(parseDate), ['2026-09-06', '2026-09-06', '2026-09-06', null, null, null]);
  const p = parseScheduleRows({ headers: [...HEAD, 'Họ tên học viên'], rows: [
    row('2026-09-06', 'S', 'BIE102', 'Power Query', 1, 'Khai giảng').concat(['Không được đọc']),
    row('2026-09-12', 'S', 'bih 98', 'Metrics', '17').concat([null]),
    row('không phải ngày', 'S', 'BIE102', 'x', 2).concat([null]),
    row('2026-09-13', 'S', '', 'x', 3).concat([null]),
    [null, null, null, null, null, null, null, null, null],
  ] });
  assert.deepEqual(p.rows.map((r) => [r.short, r.date, r.shift, r.session_no, r.note]), [['BIE102', '2026-09-06', 'morning', 1, 'Khai giảng'], ['BIH098', '2026-09-12', 'morning', 17, null]]);
  assert.deepEqual([p.total, p.skipped.bad_date, p.skipped.no_course], [4, 1, 1]);
  assert.ok(!JSON.stringify(p).includes('Không được đọc'));
  assert.throws(() => parseScheduleRows({ headers: ['Nội dung'], rows: [] }), /Thiếu cột/);
});

before(async () => {
  process.env.SYNC_TOKEN = TOKEN;
  t = await startTestApp();
  await t.addUser('admin@x.com', 'admin');
  const gvId = await t.addUser('gv@x.com', 'instructor');
  const gId = await t.addUser('khach@x.com', 'guest');
  admin = await t.login('admin@x.com'); gv = await t.login('gv@x.com'); guest = await t.login('khach@x.com');
  c1 = (await admin.post('/api/classes', { code: 'P2.BIE.P102.HY.AA.060926', session_count: 3, start_date: '2026-09-06' })).body.id;
  c2 = (await admin.post('/api/classes', { code: 'P2.BIH.P098.HY.EE.010826', session_count: 3, start_date: '2026-08-01' })).body.id;
  await t.db.run("update classes set short_code = 'BIE102', program = 'BIE' where id = $1", [c1]);
  await t.db.run("update classes set short_code = 'BIH098', program = 'BIH' where id = $1", [c2]);
  await admin.put(`/api/users/${gvId}/classes`, { class_ids: [c1] });
  await admin.put(`/api/users/${gId}/classes`, { class_ids: [c1] });
});
after(async () => { delete process.env.SYNC_TOKEN; await t.close(); });

const all = () => t.db.all('select short_code, session_date::text d, shift, session_no, note, class_id from teaching_schedule order by 1, 2');

test('đồng bộ cần mã; ghi đúng, mã lớp chưa có trong app vẫn lưu (class_id trống); chạy lại không nhân đôi', async () => {
  assert.equal((await post([], HEAD, 'sai')).status, 401);
  const rows = [row('2026-09-06', 'S', 'BIE102', 'Power Query', 1, 'Khai giảng'), row('2026-09-12', 'S', 'BIE102', 'Power Query', 2),
    row('2026-09-15', 'T', 'BIH98', 'Metrics', 20, 'Bế giảng'), row('2026-12-01', 'T', 'XYZ999', 'Lớp lạ', 1)];
  const r = await post(rows);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.valid, r.body.inserted, r.body.unknown_class], [4, 4, 1]);
  assert.deepEqual(r.body.examples.unknown_class, ['XYZ999']);
  const got = await all();
  assert.deepEqual(got.map((x) => [x.short_code, x.d, x.shift, x.session_no, x.note, x.class_id === null]),
    [['BIE102', '2026-09-06', 'morning', 1, 'Khai giảng', false], ['BIE102', '2026-09-12', 'morning', 2, null, false],
      ['BIH098', '2026-09-15', 'evening', 20, 'Bế giảng', false], ['XYZ999', '2026-12-01', 'evening', 1, null, true]]);
  const again = await post(rows);
  assert.equal(again.status, 200);
  assert.equal((await all()).length, 4);
  // Sheet là bản chuẩn: bỏ một dòng thì dòng đó mất
  assert.equal((await post(rows.slice(0, 3))).status, 200);
  assert.equal((await all()).length, 3);
});

test('xem lịch: admin thấy hết (kể cả mã lớp chưa có trong app); giảng viên/khách thấy lịch của mọi lớp có trong app', async () => {
  await post([row('2026-09-06', 'S', 'BIE102', 'Power Query', 1), row('2026-09-15', 'T', 'BIH98', 'Metrics', 20), row('2026-12-01', 'T', 'XYZ999', 'Lớp lạ', 1)]);
  const a = (await admin.get('/api/schedule/teaching')).body;
  assert.deepEqual(a.map((x) => x.short_code), ['BIE102', 'BIH098', 'XYZ999']);
  for (const who of [gv, guest]) {
    const r = await who.get('/api/schedule/teaching');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.map((x) => x.short_code), ['BIE102', 'BIH098']);   // XYZ999 chưa có trong app: chỉ admin thấy
    assert.equal(r.body[0].session_date, '2026-09-06');
  }
  assert.equal((await realFetch(`${t.base}/api/schedule/teaching`)).status, 401);
});

test('chốt chặn: lượt đồng bộ bỗng ít dòng hơn hẳn thì từ chối, giữ lịch cũ; dòng sai được đếm', async () => {
  const many = Array.from({ length: 30 }, (_, i) => row(`2026-10-${String(1 + i % 28).padStart(2, '0')}`, 'S', 'BIE102', `Buổi ${i}`, i + 1));
  assert.equal((await post(many)).status, 200);
  const before = (await all()).length;
  const r = await post([row('2026-11-01', 'S', 'BIE102', 'x', 1)]);
  assert.equal(r.status, 409);
  assert.match(r.body.error, /không cập nhật/);
  assert.equal((await all()).length, before);
  const bad = await post([...many, row('hôm nay', 'S', 'BIE102', 'x', 1), row('2026-11-02', 'S', '', 'x', 1)]);
  assert.deepEqual([bad.status, bad.body.skipped_bad_date, bad.body.skipped_no_course], [200, 1, 1]);
});

test('khớp lịch khai giảng: lớp dời khai giảng cả tuần thì dời cả lịch; lệch không tròn tuần chỉ báo', async () => {
  await t.db.run('delete from teaching_schedule');
  const c3 = (await admin.post('/api/classes', { code: 'P2.PBM.P022.OL.AA.311026', session_count: 3, start_date: '2026-10-31' })).body.id;
  await t.db.run("update classes set short_code = 'PBM022', program = 'PBM' where id = $1", [c3]);
  const rows = [row('2026-10-24', 'S', 'PBM022', 'a', 1, 'Khai giảng'), row('2026-10-31', 'S', 'PBM022', 'b', 9), row('2026-11-07', 'S', 'PBM022', 'c', 10),
    row('2026-09-15', 'T', 'BIH98', 'Metrics', 20), row('2026-08-30', 'S', 'BIE102', 'Lịch chỉ có buổi sau', 6)];
  const r = await post(rows);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.aligned_classes, r.body.misaligned_classes], [1, 0]);
  const got = await t.db.all("select session_date::text d, session_no n, instructor i from teaching_schedule where short_code = 'PBM022' order by 1");
  assert.deepEqual(got.map((x) => [x.d, x.n]), [['2026-10-31', 1], ['2026-11-07', 9], ['2026-11-14', 10]]);
  // BIE102 chỉ có buổi 6 (không bắt đầu từ buổi 1) và BIH098 lệch 45 ngày → không dời
  assert.equal((await t.db.one("select session_date::text d from teaching_schedule where short_code = 'BIE102'")).d, '2026-08-30');
  assert.deepEqual(got.map((x) => x.i), ['Bùi Trường Sơn', 'Phạm Hoài An', 'Phạm Hoài An']);
});

// Lịch dự kiến chỉ sinh cho lớp có buổi cuối ≥ hôm nay − 14 ngày: dùng ngày TƯƠNG ĐỐI (thứ Hai gần nhất) để test không hỏng theo thời gian.
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const lastMonday = () => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };

test('lớp chưa có dòng trong Calendar: sinh lịch dự kiến từ ngày khai giảng + thứ học; có dòng thật thì thay', async () => {
  await t.db.run('delete from teaching_schedule');
  const S = lastMonday(); const E = addDays(S, 16);   // thứ Hai + thứ Tư, 3 tuần → 6 buổi
  const e = (await admin.post('/api/classes', { code: 'P1.EBA.P122.ON.EE.191026', session_count: 6, start_date: S, end_date: E })).body.id;
  await t.db.run("update classes set short_code = 'EBA122', program = 'EBA', days_of_week = '24', shift = 'evening', end_date = $2 where id = $1", [e, E]);
  assert.equal((await post([row('2026-09-06', 'S', 'BIE102', 'x', 1)])).status, 200);
  const g = await t.db.all("select session_date::text d, session_no n, note, instructor i from teaching_schedule where short_code = 'EBA122' order by 1");
  assert.deepEqual(g.map((x) => x.d), [0, 2, 7, 9, 14, 16].map((n) => addDays(S, n)));
  assert.deepEqual([g[0].note, g[5].note, g[0].i], ['Khai giảng', 'Bế giảng', 'Phạm Hoài An']);
  assert.equal((await post([row('2026-09-06', 'S', 'BIE102', 'x', 1), row(addDays(S, 1), 'T', 'EBA122', 'Thật', 1, 'Bế giảng')])).status, 200);
  assert.equal((await t.db.all("select 1 from teaching_schedule where short_code = 'EBA122'")).length, 1);
});

test('đổi ngày khai giảng của lớp trên web → lịch dự kiến tự sinh lại khớp ngày mới', async () => {
  await t.db.run('delete from teaching_schedule');
  const S = lastMonday(); const E = addDays(S, 16);
  const e = (await admin.post('/api/classes', { code: 'P1.EBA.P901.ON.EE.191026', session_count: 6, start_date: S })).body.id;
  await t.db.run("update classes set short_code = 'EBA901', program = 'EBA', days_of_week = '24', shift = 'evening', end_date = $2 where id = $1", [e, E]);
  const first = async () => (await t.db.all("select session_date::text d from teaching_schedule where short_code = 'EBA901' order by 1")).map((x) => x.d);
  assert.equal((await admin.put(`/api/classes/${e}`, { start_date: S })).status, 200);
  assert.deepEqual((await first()).slice(0, 2), [S, addDays(S, 2)]);
  assert.equal((await admin.put(`/api/classes/${e}`, { start_date: addDays(S, 7) })).status, 200);   // dời 1 tuần
  const dates = await first();
  assert.equal(dates.length, 6);
  assert.deepEqual(dates.slice(0, 2), [addDays(S, 7), addDays(S, 9)]);
});

test('Calendar mới có vài buổi đầu → sinh nối tiếp các buổi còn thiếu theo thứ học (đến Bế giảng)', async () => {
  await t.db.run('delete from teaching_schedule');
  const D = (n) => addDays(lastMonday(), 5 + n);   // Thứ 7 của tuần này: ngày tương đối để test không hết hạn
  const e = (await admin.post('/api/classes', { code: 'P5.PBM.P922.HY.MM.311026', session_count: 10, start_date: D(0) })).body.id;
  await t.db.run("update classes set short_code = 'PBM922', program = 'PBM', days_of_week = 'S78', shift = 'morning', end_date = $2 where id = $1", [e, D(29)]);
  const r = await post([row(D(0), 'S', 'PBM922', 'Sale Analysis', 1, 'Khai giảng'), row(D(1), 'S', 'PBM922', 'Sale Analysis', 2), row(D(7), 'S', 'PBM922', 'Sale Analysis', 3)]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const got = await t.db.all("select session_date::text d, session_no n, note, instructor i from teaching_schedule where short_code = 'PBM922' order by session_no");
  assert.deepEqual(got.map((x) => [x.n, x.d]), [[1, D(0)], [2, D(1)], [3, D(7)], [4, D(8)], [5, D(14)], [6, D(15)], [7, D(21)], [8, D(22)], [9, D(28)], [10, D(29)]]);
  assert.deepEqual([got[9].note, got[3].i, got[8].i], ['Bế giảng', 'Bùi Trường Sơn', 'Phạm Hoài An']);   // buổi 9–10 PBM → Phạm Hoài An
  await post([row(D(0), 'S', 'PBM922', 'Sale Analysis', 1, 'Khai giảng'), row(D(1), 'S', 'PBM922', 'Sale Analysis', 2), row(D(7), 'S', 'PBM922', 'Sale Analysis', 3)]);
  assert.equal((await t.db.all("select 1 from teaching_schedule where short_code = 'PBM922'")).length, 10);   // chạy lại không nhân đôi
});

test('giảng viên mặc định theo chương trình/buổi; Sheet có ghi thì giữ', () => {
  const { defaultInstructor } = require('../src/services/scheduleRules');
  assert.deepEqual([['EBA122', 3], ['EBA122', null], ['PBM022', 8], ['PBM022', 9], ['PBM022', 10], ['PBM022', 11], ['PBM022', null], ['BIE102', 1], ['SCA002', 2], ['BIH103', 11], ['XYZ999', 1]]
    .map(([s, n]) => defaultInstructor(s, n)),
  ['Phạm Hoài An', 'Phạm Hoài An', 'Bùi Trường Sơn', 'Phạm Hoài An', 'Phạm Hoài An', null, null, 'Bùi Trường Sơn', 'Bùi Trường Sơn', 'Bùi Trường Sơn', null]);
});

test('script Apps Script lịch: đúng các cột cho phép, không ghi sẵn mã bí mật, không đụng thuộc tính của script đăng ký', () => {
  const gs = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'google-apps-script', 'sync-schedule.gs'), 'utf8');
  const m = /const SCHEDULE_ALLOWED = \[([^\]]*)\]/.exec(gs);
  assert.ok(m, 'không thấy SCHEDULE_ALLOWED');
  const cols = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  assert.deepEqual(cols, SCHEDULE_COLUMNS);
  assert.ok(!/SYNC_TOKEN\s*=\s*['"][A-Za-z0-9_-]{8,}/.test(gs));
  assert.match(gs, /SCHEDULE_URL/);
  assert.ok(!/\bconst CONFIG\b/.test(gs), 'không được khai báo CONFIG (trùng script đăng ký nếu dán chung một dự án)');
});

test('nội dung buổi: dòng tự sinh/để trống lấy module theo giáo trình của lớp; xuất Excel lịch tháng (A4 ngang) đúng quyền và đúng dữ liệu', async () => {
  const { GENERATED } = require('../src/services/scheduleRules');
  await t.db.run('delete from teaching_schedule');
  await t.db.run("update sessions set title = 'Buổi 2 — Data Model' where class_id = $1 and session_no = 2", [c1]);
  await t.db.run("update sessions set title = 'Buổi 3' where class_id = $1 and session_no = 3", [c1]);
  const ins = (cls, short, d, shift, no, content, note = null, inst = null) => t.db.run(
    'insert into teaching_schedule (class_id, short_code, session_date, shift, session_no, content, mode, segment, note, instructor) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [cls, short, d, shift, no, content, 'Offline', 'B2C', note, inst]);
  await ins(c1, 'BIE102', '2031-03-04', 'evening', 2, GENERATED);              // tự sinh → module của giáo trình
  await ins(c1, 'BIE102', '2031-03-05', 'evening', 3, GENERATED);              // giáo trình chỉ "Buổi 3" → trống
  await ins(c1, 'BIE102', '2031-03-06', 'morning', 1, 'Power Query', 'Khai giảng', 'Bùi Trường Sơn');   // Calendar có nội dung → giữ
  await ins(null, 'XYZ999', '2031-03-06', 'afternoon', 1, 'Lớp ngoài app');    // lớp chưa có trong app: chỉ admin thấy
  await ins(c1, 'BIE102', '2031-04-02', 'morning', 4, 'Tháng khác');
  const list = (await admin.get('/api/schedule/teaching')).body;
  const pick = (no) => list.find((r) => r.short_code === 'BIE102' && r.session_no === no);
  assert.deepEqual([pick(2).content, pick(2).planned, pick(3).content, pick(3).planned, pick(1).content, pick(1).planned], ['Data Model', true, null, true, 'Power Query', false]);
  assert.equal((await gv.get('/api/schedule/teaching')).body.some((r) => r.short_code === 'XYZ999'), false);

  // xuất Excel
  assert.equal((await admin.raw('/api/schedule/teaching/export?month=2031-13')).status, 400);
  assert.equal((await admin.raw('/api/schedule/teaching/export')).status, 400);
  assert.equal((await admin.raw('/api/schedule/teaching/export?month=2031-03&program=BIE;drop')).status, 400);
  const ExcelJS = require('exceljs');
  const load = async (who, q) => {
    const r = await who.raw('/api/schedule/teaching/export?' + q);
    assert.equal(r.status, 200);
    assert.match(r.type, /spreadsheetml/);
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(r.buf);
    const text = (ws) => { const out = []; ws.eachRow((rw) => rw.eachCell((c) => out.push(c.value && c.value.richText ? c.value.richText.map((x) => x.text).join('') : String(c.value ?? '')))); return out.join('\n'); };
    return { r, wb, grid: text(wb.getWorksheet('Lịch tháng')), list: text(wb.getWorksheet('Danh sách')) };
  };
  const a = await load(admin, 'month=2031-03');
  assert.match(a.r.disposition, /lich-giang-2031-03\.xlsx/);
  assert.match(a.grid, /LỊCH GIẢNG DẠY — THÁNG 03\/2031/);
  assert.match(a.grid, /BIE102 · Buổi 2 — Data Model/);
  assert.match(a.grid, /Sáng · BIE102 · Buổi 1 — Power Query \(Bùi Trường Sơn\) \[Khai giảng\]/);
  assert.match(a.grid, /XYZ999/);                       // admin thấy lớp ngoài app
  assert.ok(!/Tháng khác/.test(a.grid) && !/Tháng khác/.test(a.list));   // chỉ đúng tháng
  const ps = a.wb.getWorksheet('Lịch tháng').pageSetup;
  assert.deepEqual([ps.paperSize, ps.orientation, ps.fitToWidth, ps.fitToHeight], [9, 'landscape', 1, 1]);   // A4 nằm ngang, vừa 1 trang
  const g = await load(gv, 'month=2031-03&program=BIE');
  assert.ok(!/XYZ999/.test(g.grid) && /Data Model/.test(g.grid));   // giảng viên không thấy lớp ngoài app
  assert.equal((await load(guest, 'month=2031-03')).r.status, 200);   // khách xem được như trang Lịch
  const none = await load(admin, 'month=2031-03&program=EBA');
  assert.ok(!/BIE102/.test(none.grid));                              // lọc chương trình
});
