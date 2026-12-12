-- EBA từ EBA129 trở đi: 8 buổi, buổi 7–8 "AI Application" (chủ dự án chốt 12/12/2026). Chỉ thêm dữ liệu giáo trình; chạy lại được.
-- Lớp được gắn giáo trình và thêm buổi 7–8 ở lượt đồng bộ Sheet sau khi đẩy code.
insert into curricula (code, program, name, session_count) values ('EBA-8AI', 'EBA', 'Excel for Business Analytics — 8 buổi (AI Application)', 8)
  on conflict (code) do nothing;
insert into curriculum_items (curriculum_id, session_no, seq, module)
  select c.id, n, 1, case when n > 6 then 'AI Application' end
    from curricula c cross join generate_series(1, 8) n where c.code = 'EBA-8AI'
  on conflict (curriculum_id, session_no, seq) do nothing;
