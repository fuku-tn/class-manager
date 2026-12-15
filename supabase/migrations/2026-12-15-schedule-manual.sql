-- Lịch giảng dạy từ 1/2027 nhập ngay trong webapp (chủ dự án chốt 15/12/2026): dòng nhập tay (manual) không bị đồng bộ Google Sheet xóa;
-- ghi chú tháng (khung "GHI CHÚ" trên lịch) lưu ở bảng riêng. Chạy trên Supabase TRƯỚC khi đẩy code.
alter table teaching_schedule add column if not exists manual boolean not null default false;
create table if not exists schedule_notes (
  month      text primary key check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  body       text not null default '',
  updated_by bigint references users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table schedule_notes enable row level security;
