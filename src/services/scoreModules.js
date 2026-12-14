// Lớp BIH từ BIH106 trở đi dùng bộ bài mới: HW1–HW4, Mini Project 1–3 (MP3 là bài riêng), Capstone — chủ dự án chốt 2/12/2026.
const bihIsNew = (short) => { const m = /^BIH(\d+)$/.exec(String(short ?? '').toUpperCase()); return !!m && Number(m[1]) >= 106; };

// Lớp BIH có Mini Project 3 là bài RIÊNG (không còn bí danh MP3 = HW5): từ BIH106 trở đi và riêng BIH103 (chủ dự án chốt 7/12/2026: BIH103 có HW1–HW5 + MP1–MP3 + Capstone).
const bihOwnMini3 = (short) => bihIsNew(short) || String(short ?? '').toUpperCase() === 'BIH103';

// Bảng Module của từng bài (tương đương sheet "Module" / Table_Module trong file "Chấm điểm.xlsx": Course 3 chữ · HW · Module).
// Khóa theo tên bài NHƯ TRONG EXCEL (trước bí danh): BIH "Mini Project 3" được lưu ở bài HW5 nhưng Module tra theo mini:3.
// Nguồn điểm không mang theo Module (danh sách file SharePoint) dùng bảng này để điền Module như XLOOKUP của quy trình Excel thủ công.
// Chương trình chưa có trong bảng (PBM, SCA…) thì Module để trống — chủ dự án cung cấp bảng thì thêm vào đây (và vào test).
const MODULES = {
  // BIE trước BIE104: giữ nguyên Module như cũ (chủ dự án chốt 28/10/2026)
  BIE: { 'hw:1': 'Business Intelligence Literacy', 'hw:2': 'Data Transformation', 'hw:3': 'Data Transformation', 'hw:4': 'Data Modeling', 'hw:5': 'Data Visualization', 'capstone:1': 'Project' },
  // BIE104 (chủ dự án chốt 28/10/2026): 6 HW — tách HW5/HW6
  BIE104: { 'hw:1': 'Business Intelligence Literacy', 'hw:2': 'Data Transformation', 'hw:3': 'Data Transformation', 'hw:4': 'Data Modeling', 'hw:5': 'Data Visualization (IBCS)', 'hw:6': 'Data Storytelling', 'capstone:1': 'Project' },
  // Từ BIE105 trở đi: vẫn 5 HW nhưng đổi nội dung từng bài + Capstone Project
  BIE_NEW: { 'hw:1': 'Business Intelligence Literacy', 'hw:2': 'Data Transformation', 'hw:3': 'Data Modeling', 'hw:4': 'Data Visualization (IBCS)', 'hw:5': 'Data Storytelling', 'capstone:1': 'Project' },
  EBA: { 'hw:1': 'Excel Formulas 1', 'hw:2': 'Excel Formulas 2', 'hw:3': 'Excel Formulas 3', 'hw:4': 'Data Management', 'capstone:1': 'Project' },
  // BIH TỪ BIH106 TRỞ ĐI (chủ dự án chốt 2/12/2026): HW1–HW4 + Mini Project 1–3 + Capstone — Mini Project 3 là bài riêng (KHÔNG còn lưu ở HW5)
  BIH_NEW: { 'hw:1': 'Business Intelligence Literacy', 'hw:2': 'Data Transformation', 'hw:3': 'Data Model & DAX', 'hw:4': 'Data Statistics', 'mini:1': 'Data Visualization (IBCS)', 'mini:2': 'Data Storytelling & Dashboard Reporting', 'mini:3': 'MECE Framework', 'capstone:1': 'Project' },
  // Riêng BIH103 (chủ dự án chốt 7/12/2026): HW1–HW5 + Mini Project 1–3 + Capstone
  BIH103: { 'hw:1': 'Business Intelligence Literacy', 'hw:2': 'Data Transformation', 'hw:3': 'Data Transformation', 'hw:4': 'Data Model & DAX', 'hw:5': 'Data Statistics', 'mini:1': 'Data Visualization (IBCS)', 'mini:2': 'Dashboard Reporting', 'mini:3': 'MECE', 'capstone:1': 'Project' },
  BIH: { 'hw:1': 'Data Transformation', 'hw:2': 'Data Transformation', 'hw:3': 'Data Modeling', 'mini:1': 'Data Visualization', 'mini:2': 'Dashboard Visualization', 'hw:4': 'Data Statistics', 'mini:3': 'Data Problem Solving', 'capstone:1': 'Project' },
};

// Bộ module áp cho lớp: BIE tách theo thời kỳ (BIE104 riêng, từ BIE105 là bộ mới), chương trình khác theo mã chương trình.
function tableFor(short) {
  const m = /^([A-Z]+)(\d+)?/.exec(String(short ?? '').toUpperCase());
  if (!m) return null;
  if (m[1] === 'BIE' && m[2]) { const n = Number(m[2]); return n === 104 ? MODULES.BIE104 : n >= 105 ? MODULES.BIE_NEW : MODULES.BIE; }
  if (bihIsNew(short)) return MODULES.BIH_NEW;
  if (String(short ?? '').toUpperCase() === 'BIH103') return MODULES.BIH103;
  return MODULES[m[1]] ?? null;
}

// short = mã lớp ngắn ("BIH100"); kind/seq theo tên bài trong Excel. Không có trong bảng → null.
function moduleFor(short, kind, seq) {
  return tableFor(short)?.[`${kind}:${kind === 'capstone' ? 1 : seq}`] ?? null;
}

// Số HW của lớp BIE/BIH (BIE104 có 6, còn lại 5); chương trình khác → null (không giới hạn). Cột HW vượt số này mà không có điểm thì không tạo.
function hwCountFor(short) {
  const m = /^([A-Z]+)(\d+)?/.exec(String(short ?? '').toUpperCase());
  if (!m || !['BIE', 'BIH'].includes(m[1])) return null;
  if (bihIsNew(short)) return 4;   // BIH mới: HW1–HW4
  if (m[1] === 'BIE' && Number(m[2]) === 109) return 2;   // BIE109: chỉ HW1, HW2
  return m[1] === 'BIE' && Number(m[2]) === 104 ? 6 : 5;
}

// Từ BIE105: 5 HW + Capstone Project (tạo sẵn khi đồng bộ lớp). Các lớp trước đó lấy bài từ Excel điểm danh.
const bieHasDefaultCapstone = (short) => { const m = /^BIE(\d+)$/.exec(String(short ?? '').toUpperCase()); return !!m && Number(m[1]) >= 105; };

module.exports = { MODULES, moduleFor, hwCountFor, bieHasDefaultCapstone, bihIsNew, bihOwnMini3 };
