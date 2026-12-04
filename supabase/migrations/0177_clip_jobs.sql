-- ============================================================
-- JR OMS — 0177 ระบบตัดคลิป (สั่งงาน / ตรวจ / สั่งแก้ / แผนโพสต์)
--
-- เจ้าของ 4 ธ.ค.69: "ชั้นคนตรวจคลิป + โยนคลิปให้ไปทำ งงไปหมด ไม่มีระบบ สั่งแก้ก็ไม่มีกำหนด"
--   → เดิมทำเป็น Google Sheet แล้ว "เอกเซลดูยากมาก" → ย้ายมาเว็บ
--   1 คลิป = 1 แถว · คนตัด (เบนซ์ · เวฟ) ใช้ลิงก์ทีมตัด /clip-team/<token> ไม่ต้องมีบัญชี
--   หน้าออฟฟิศ /clips (ADMIN) · ตรรกะทั้งหมดอยู่ใน src/lib/clips.ts
-- idempotent · ยังไม่รันไฟล์นี้ = หน้า /clips ขึ้นข้อความให้รันก่อน (ส่วนอื่นของเว็บไม่กระทบ)
-- ============================================================

create table if not exists public.clip_jobs (
  id            uuid primary key default gen_random_uuid(),
  clip_no       bigserial,                               -- เลขคลิป โชว์เป็น C001
  title         text not null,                           -- ชื่อคลิป/หัวคลิป
  brief         text,                                    -- อยากได้แบบไหน (บรีฟ)
  raw_link      text,                                    -- ลิงก์ไฟล์ดิบ
  editor        text,                                    -- คนตัด (ชื่อ)
  status        text not null default 'todo',
  ordered_at    date not null default (now() at time zone 'Asia/Bangkok')::date,  -- วันสั่ง
  due_date      date,                                    -- กำหนดส่งรอบปัจจุบัน (ร่างแรก/งานแก้) · ว่าง = ไม่อยู่ในมือคนตัด
  post_date     date,                                    -- วันโพสต์ที่วางไว้
  draft_link    text,                                    -- ลิงก์คลิปที่ส่งตรวจล่าสุด
  revise_note   text,                                    -- จุดที่สั่งแก้ล่าสุด
  revise_count  int  not null default 0,
  owner_note    text,                                    -- โน้ตเจ้าของ (แคปชั่น/แพลตฟอร์ม ฯลฯ)
  submitted_at  timestamptz,                             -- ส่งตรวจล่าสุดเมื่อ
  posted_at     timestamptz,
  history       jsonb not null default '[]'::jsonb,      -- ประวัติ [{at, by, action, note, due, link}]
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

do $$ begin
  alter table public.clip_jobs
    add constraint clip_jobs_status_chk check (status in ('todo','editing','review','revise','approved','scheduled','posted','hold'));
exception when duplicate_object then null; end $$;

create unique index if not exists uq_clip_jobs_no on public.clip_jobs(clip_no);
create index if not exists idx_clip_jobs_status on public.clip_jobs(status);
create index if not exists idx_clip_jobs_post   on public.clip_jobs(post_date);

alter table public.clip_jobs enable row level security;
drop policy if exists clip_jobs_admin on public.clip_jobs;
-- ออฟฟิศ: เจ้าของ/แอดมินเท่านั้น · คนตัดเข้าผ่าน API ลิงก์ทีมตัด (service role ตรวจโทเคนก่อน)
create policy clip_jobs_admin on public.clip_jobs for all
  using      (public.has_role('ADMIN'))
  with check (public.has_role('ADMIN'));

create or replace function public.tg_clip_jobs_touch() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists trg_clip_jobs_touch on public.clip_jobs;
create trigger trg_clip_jobs_touch before update on public.clip_jobs
  for each row execute function public.tg_clip_jobs_touch();

-- โทเคนลิงก์ทีมตัด (/clip-team/<token>) — เปลี่ยนค่านี้ = ลิงก์เก่าใช้ไม่ได้ทันที
insert into public.app_config (key, value)
values ('clip_team_token', 'jr-clip-' || substr(md5(random()::text || clock_timestamp()::text), 1, 12))
on conflict (key) do nothing;

notify pgrst, 'reload schema';
