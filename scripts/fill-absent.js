// Ghi "Vắng" cho ô điểm danh còn trống của các buổi đã học xong + đã điểm danh xong, mọi lớp (xem src/services/autoAbsent.js).
// Dùng: node --env-file=.env scripts/fill-absent.js [--dry-run]
// Ghi thật thì lưu danh sách id ô vừa thêm vào private-data/backups/auto-absent/ (để hoàn tác: delete from attendance where id = any(...)).
const fs = require('node:fs');
const path = require('node:path');
const { openDb } = require('../src/db');
const { fillAbsentRecent } = require('../src/services/autoAbsent');

const dryRun = process.argv.includes('--dry-run');
(async () => {
  const db = await openDb();
  try {
    const r = await fillAbsentRecent(db, { days: 100000, dryRun });
    const total = r.changed.reduce((n, x) => n + x.inserted, 0);
    console.log(`${dryRun ? 'CHẠY THỬ' : 'ĐÃ GHI'}: ${total} ô Vắng ở ${r.changed.length} lớp (chỉ buổi đã yên ≥ 6 giờ)`);
    for (const x of r.changed) console.log(`  ${x.short_code ?? x.class_id}: ${x.inserted}`);
    if (!dryRun && total) {
      const dir = path.join(__dirname, '..', 'private-data', 'backups', 'auto-absent');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `auto-absent_${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
      fs.writeFileSync(file, JSON.stringify(r.changed.map(({ class_id, short_code, ids }) => ({ class_id, short_code, ids })), null, 1));
      console.log('Danh sách id để hoàn tác:', file);
    }
  } finally { await db.close?.(); }
})().then(() => process.exit(0)).catch((e) => { console.error('Lỗi:', e.message); process.exit(1); });
