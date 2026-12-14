-- ============================================================
-- JR OMS — 0179 คิวประเมิน "ลูกค้าเก่า": จำว่าเลือก หน้างานเดิม (ไซต์ไหน) หรือ หน้างานใหม่
--
-- เจ้าของแจ้ง 14 ธ.ค.69: เลือก "ลูกค้าเก่า → หน้างานเดิม" แล้วเปิดคิวกลับมาแก้ ฟอร์มขึ้นเหมือนยังไม่ได้เลือก
--   เดิมคิวเก็บแค่ "ผูกลูกค้าคนไหน" (target_customer_id) — ไม่ได้เก็บว่าเป็นหน้างานเดิมหรือใหม่ และไซต์ไหน
--   ฟอร์มเลยเดาเป็น "หน้างานใหม่" ทุกครั้ง
--
--   site_mode        = 'EXISTING' (หน้างานเดิม) | 'NEW' (หน้างานใหม่) | null (คิวที่บันทึกก่อนมีช่องนี้)
--   site_ref_job_id  = งานเดิมที่ใช้อ้างอิงไซต์ (เฉพาะหน้างานเดิม) — เก็บไว้ให้ฟอร์มแสดงเท่านั้น
--                      ไม่เกี่ยวกับการสร้างงานตอน "ประเมินเสร็จ" (ยังสร้างงานใหม่ใต้ลูกค้าเดิมเหมือนเดิม)
--                      ไม่ผูก foreign key: งานอ้างอิงถูกลบทีหลัง คิวต้องไม่พัง (ฟอร์มหาไม่เจอก็แค่ไม่ไฮไลต์)
--
-- ไม่แตะข้อมูลเดิม · idempotent · โค้ดกันไว้แล้ว ถ้ายังไม่รันไฟล์นี้ คิวยังบันทึกได้ตามปกติ
-- ============================================================

alter table public.queue_entries
  add column if not exists site_mode text,
  add column if not exists site_ref_job_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'queue_entries_site_mode_chk'
  ) then
    alter table public.queue_entries
      add constraint queue_entries_site_mode_chk
      check (site_mode is null or site_mode in ('EXISTING', 'NEW'));
  end if;
end $$;

comment on column public.queue_entries.site_mode is
  '(0179) ลูกค้าเก่า: EXISTING = หน้างานเดิม · NEW = หน้างานใหม่ · null = คิวก่อนมีช่องนี้';
comment on column public.queue_entries.site_ref_job_id is
  '(0179) หน้างานเดิม: งานเดิมที่อ้างอิงไซต์ (ใช้แสดงในฟอร์มคิวเท่านั้น ไม่มี FK)';

notify pgrst, 'reload schema';
