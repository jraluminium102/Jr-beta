-- ============================================================
-- 0178 · คิวงาน: ช่องเบอร์โทรใส่ได้หลายเบอร์ — จับคู่ลูกค้าเก่าด้วย "เบอร์แรก (เบอร์หลัก)"
--
-- ที่มา (เจ้าของสั่ง 14 ธ.ค.69): ช่องเบอร์ในคิวรองรับหลายเบอร์ เก็บเป็น
--   "081-234-5678, 082-345-6789 (ชื่อเจ้าของเบอร์)"
-- ตอน "ประเมินเสร็จ" ระบบหาลูกค้าเดิมจากเบอร์ โดยเอาตัวเลข "ทั้งช่อง" มาเทียบ
--   → ช่องที่มี 2 เบอร์ = เลข 20 หลัก ไม่ตรงกับลูกค้าคนไหนเลย → สร้างลูกค้าซ้ำทุกครั้ง
-- แก้: เทียบด้วยเบอร์แรกของทั้งสองฝั่ง (คิว และ ทะเบียนลูกค้า)
--   • เบอร์เดียว = ผลเท่าเดิมทุกตัว (เบอร์แรก = ทั้งช่อง)
--   • เบอร์ที่ 2 เป็นต้นไป = เบอร์ติดต่อเสริม ไม่ใช้จับคู่ (กันงานไปเข้าลูกค้าผิดคน เช่น เบอร์ผู้รับเหมาที่ใช้ร่วมหลายบ้าน)
-- ส่วนอื่นของ _promote_queue_core คัดจาก 0067 ทุกบรรทัด (เปลี่ยนแค่ 2 จุดที่เทียบเบอร์)
-- idempotent · รันซ้ำได้ · ไม่แตะข้อมูล · เจ้าของรัน
-- ============================================================

-- ── 1) เบอร์หลัก = ตัวเลขของข้อความก่อนตัวคั่นตัวแรก ( , / ; | ( ขึ้นบรรทัดใหม่ ) ──
--     ไม่มีตัวคั่น หรือ ส่วนแรกไม่มีตัวเลข → ใช้ตัวเลขทั้งช่อง (เหมือนกติกาเดิม)
create or replace function public.phone_primary_digits(p text)
returns text language sql immutable as $$
  select nullif(coalesce(
    nullif(regexp_replace(
      (regexp_split_to_array(coalesce(p, ''), '[,/;|(' || chr(10) || chr(13) || ']'))[1],
      '[^0-9]', '', 'g'), ''),
    regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g')
  ), '');
$$;

grant execute on function public.phone_primary_digits(text) to authenticated, service_role;

-- ── 2) _promote_queue_core: หาลูกค้าเดิมด้วยเบอร์หลัก ──
create or replace function public._promote_queue_core(p_queue_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  q              public.queue_entries%rowtype;
  v_cust         bigint;
  v_job          uuid;
  has_cust       boolean;
  v_tel_digits   text;
begin
  select * into q from public.queue_entries where id = p_queue_id;
  if q.id is null then
    raise exception 'ไม่พบคิว %', p_queue_id;
  end if;

  if q.job_id is not null then   -- idempotent — มีงานอยู่แล้ว ใช้อันเดิม (ไม่ฟื้น ไม่แตะสถานะ)
    return q.job_id;
  end if;

  if coalesce(q.job_type, '') = 'เคลียร์แบบ' and q.target_job_id is null then
    raise exception 'เคลียร์แบบ: ต้องระบุ target_job_id (งานเดิม) ก่อนปิดงาน';
  end if;

  if q.target_job_id is not null then   -- ผูกงานเดิม ไม่สร้างใหม่
    return q.target_job_id;
  end if;

  has_cust := to_regclass('public.customers') is not null;
  if q.target_customer_id is not null then
    v_cust := q.target_customer_id;
  elsif has_cust then
    v_tel_digits := public.phone_primary_digits(q.tel);   -- (0178) เบอร์แรกของช่อง · เดิม = ตัวเลขทั้งช่อง
    if v_tel_digits is not null then
      execute 'select id from public.customers
               where public.phone_primary_digits(phone) = $1 limit 1'
        into v_cust using v_tel_digits;
    end if;
    if v_cust is null then
      execute 'insert into public.customers (name, address, line_id, phone)
               values ($1,$2,$3,$4) returning id'
        into v_cust
        using q.customer_name, coalesce(q.address, ''), coalesce(q.line_contact, ''), coalesce(q.tel, '');
    end if;
  end if;

  insert into public.jobs (
    customer_name, customer_tel, customer_area, channel,
    assess_date, status, current_stage, customer_id, queue_entry_id, year, sequence
  ) values (
    q.customer_name, q.tel, q.address, 'OTHER',
    coalesce(q.queue_date, current_date), 'LEAD', 2, v_cust, q.id, 0, 0
  ) returning id into v_job;

  update public.queue_entries set job_id = v_job where id = q.id;
  return v_job;
end $$;

revoke all on function public._promote_queue_core(uuid) from public;
grant execute on function public._promote_queue_core(uuid) to service_role;
