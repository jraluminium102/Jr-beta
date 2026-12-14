-- ============================================================
-- JR OMS — 0180 แจ้งเตือนลูกค้าทางไลน์ก่อนวันนัด (ประเมินหน้างาน / วัดจริง / ติดตั้ง)
--
-- เจ้าของสั่ง 14 ธ.ค.69: "อยากเริ่มทำ แจ้งเตือนอัตโนมัติ เตือนก่อนถึงวัน ประเมิน วัดจริง ติดตั้ง"
--   ระบบส่งข้อความจากไลน์ร้าน (บัญชีทางการ) หาลูกค้า 1 วันก่อนวันนัด
--
--   line_contacts    = คนที่ทักไลน์ร้านเข้ามา (ระบบจดรหัสไลน์ + ชื่อไลน์ให้เองตอนลูกค้าพิมพ์มา)
--   line_links       = ผูก "ไลน์คนนี้ = ลูกค้าคนนี้" (ด้วยเบอร์โทรเบอร์แรก และ/หรือ รหัสลูกค้า) — พนักงานกดผูกในหน้าเว็บ
--                      ลูกค้า 1 คนผูกได้หลายไลน์ · ไลน์ 1 คนผูกได้หลายลูกค้า (ผู้รับเหมา)
--   line_notify_log  = ประวัติการส่ง + กันส่งซ้ำ (นัดเดียวกัน วันเดียวกัน คนเดียวกัน ส่งได้ครั้งเดียว)
--
-- ทุกตารางปิดไม่ให้ผู้ใช้อ่าน/เขียนตรง — เข้าผ่าน API ของเว็บ (ตรวจสิทธิ์แล้ว) เท่านั้น
-- ไม่แตะข้อมูลเดิม · idempotent · ยังไม่รันไฟล์นี้ = หน้า "แจ้งเตือนไลน์" ขึ้นข้อความให้รันก่อน ส่วนอื่นของเว็บทำงานปกติ
-- ============================================================

create table if not exists public.line_contacts (
  line_user_id  text primary key,                       -- รหัสผู้ใช้ไลน์ (U + 32 ตัว) จาก webhook
  display_name  text not null default '',               -- ชื่อไลน์ที่ลูกค้าตั้ง
  picture_url   text,
  following     boolean not null default true,          -- false = ลูกค้าบล็อก/เลิกเป็นเพื่อน (ส่งไม่ถึง)
  profile_at    timestamptz,                            -- ดึงชื่อ/รูปล่าสุดเมื่อ
  first_seen_at timestamptz not null default now(),
  last_seen_at  timestamptz not null default now()      -- ทักล่าสุดเมื่อ
);
create index if not exists idx_line_contacts_seen on public.line_contacts(last_seen_at desc);

create table if not exists public.line_links (
  id              uuid primary key default gen_random_uuid(),
  line_user_id    text not null references public.line_contacts(line_user_id) on delete cascade,
  phone_key       text,                                 -- เบอร์โทรเบอร์แรก (ตัวเลขล้วน)
  customer_id     bigint,                               -- รหัสลูกค้าในทะเบียน (ไม่ผูก FK: รวมลูกค้าซ้ำแล้วแถวนี้ต้องไม่พัง)
  label           text,                                 -- ชื่อลูกค้าตอนกดผูก (ไว้โชว์)
  created_by      uuid references auth.users(id) on delete set null,
  created_by_name text,
  created_at      timestamptz not null default now()
);
do $$ begin
  alter table public.line_links
    add constraint line_links_key_chk check (phone_key is not null or customer_id is not null);
exception when duplicate_object then null; end $$;
create unique index if not exists uq_line_links_pair
  on public.line_links (line_user_id, coalesce(phone_key, ''), coalesce(customer_id, 0));
create index if not exists idx_line_links_phone on public.line_links(phone_key);
create index if not exists idx_line_links_cust  on public.line_links(customer_id);

create table if not exists public.line_notify_log (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null,                          -- ASSESS | MEASURE | INSTALL | TEST
  ref_id        text not null,                          -- คิว (ประเมิน) / งานผลิต (วัดจริง) / งาน (ติดตั้ง)
  appt_date     date not null,                          -- วันนัด
  line_user_id  text not null,                          -- ผู้รับ · '*' = แถว "ไม่ต้องส่งนัดนี้"
  to_name       text,                                   -- ชื่อไลน์ผู้รับตอนส่ง
  customer_name text,
  message       text,
  status        text not null default 'SENDING',        -- SENDING | SENT | FAILED | SKIPPED
  http_status   int,
  retry_key     uuid,                                   -- กุญแจกันส่งซ้ำที่ใช้กับไลน์ครั้งล่าสุด
  error         text,
  test_mode     boolean not null default false,         -- ส่งเข้าไลน์ผู้ทดสอบ (ยังไม่ถึงลูกค้า)
  created_by_name text,
  created_at    timestamptz not null default now(),
  sent_at       timestamptz
);
do $$ begin
  alter table public.line_notify_log
    add constraint line_notify_log_status_chk check (status in ('SENDING', 'SENT', 'FAILED', 'SKIPPED'));
exception when duplicate_object then null; end $$;
-- กันส่งซ้ำ: นัดเดียวกัน วันเดียวกัน ผู้รับคนเดียวกัน มีได้แถวเดียว
create unique index if not exists uq_line_notify_once
  on public.line_notify_log (kind, ref_id, appt_date, line_user_id);
create index if not exists idx_line_notify_date on public.line_notify_log(appt_date);
create index if not exists idx_line_notify_created on public.line_notify_log(created_at desc);

alter table public.line_contacts   enable row level security;
alter table public.line_links      enable row level security;
alter table public.line_notify_log enable row level security;
-- ไม่มี policy = ผู้ใช้ทั่วไปอ่าน/เขียนตรงไม่ได้ · API ของเว็บ (service role) ตรวจสิทธิ์แล้วอ่าน/เขียนให้

notify pgrst, 'reload schema';
