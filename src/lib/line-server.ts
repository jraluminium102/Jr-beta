import crypto from "node:crypto";
import { createServiceClient } from "@/lib/supabase/admin";
import {
  normConfig, defaultConfig, addDays, thaiToday, apptFromQueue, queueKind, sameApptKinds, isQueueKind, apptFromMeasure, installAppts, sortAppts,
  linksFor, suggestContacts, suggestByPhone, preselectLine, chattedRecently, pairDenied, custPhones, phoneKey, phoneKeys, mergePhones, autoLinkPlan, linkPairKey, AUTO_LINK_BY, autoMessage, renderMessage, testWrap, isSkipped, sendDecision, logKey,
  INSTALL_PROD_STATUSES, RECENT_CHAT_DAYS, SKIP_USER, TEST_USER_PREFIX,
  type NotifyConfig, type Appt, type ApptView, type LineLink, type LineContact, type LineMatch, type LineMatchContact, type LogRow,
  type QueueRow, type MeasureRow, type InstallProdRow, type InstallAssignRow, type CustomerLite, type JobLite,
} from "@/lib/line-notify";

/**
 * แจ้งเตือนลูกค้าทางไลน์ (0180) ฝั่งเซิร์ฟเวอร์ — อ่าน/เขียนฐานข้อมูล + เรียก LINE Messaging API
 *   ตรรกะตัดสินใจทั้งหมดอยู่ใน src/lib/line-notify.ts (ฟังก์ชันล้วน)
 *   ทุกตารางของส่วนนี้ปิด RLS ไว้ → ใช้ service client เท่านั้น (route ต้องตรวจสิทธิ์ก่อนเรียก)
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Sb = { from: (t: string) => any };
type DbErr = { code?: string; message?: string } | null | undefined;

export const svc = () => createServiceClient() as unknown as Sb;

/** ตารางของส่วนนี้ยังไม่มี = ยังไม่ได้รัน 0180 */
export function isMissingTable(e: DbErr): boolean {
  if (!e) return false;
  return e.code === "42P01" || e.code === "PGRST205" || /schema cache|does not exist/i.test(e.message ?? "");
}
/** คอลัมน์เสริมของ line_contacts (0181: phones / last_text) ยังไม่มี = ทำงานแบบเดิม ไม่ล้ม */
export function isMissingColumn(e: DbErr): boolean {
  if (!e) return false;
  return e.code === "42703" || e.code === "PGRST204" || /column .* does not exist|could not find the '.*' column/i.test(e.message ?? "");
}
export const CONTACT_COLS = "line_user_id, display_name, picture_url, following, last_seen_at";
export const CONTACT_COLS_X = CONTACT_COLS + ", phones, last_text, last_text_at";
/** อ่าน line_contacts พร้อมคอลัมน์เสริม — ยังไม่รัน 0181 = อ่านซ้ำแบบไม่มีคอลัมน์เสริม */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function contactsQuery(run: (cols: string) => PromiseLike<any>): Promise<{ data: LineContact[] | null; error: DbErr; count?: number | null; extra: boolean }> {
  const r = await run(CONTACT_COLS_X);
  if (!r.error) return { ...r, extra: true };
  if (!isMissingColumn(r.error)) return { ...r, extra: false };
  return { ...(await run(CONTACT_COLS)), extra: false };
}
export const NEED_MIGRATION_MSG = "ระบบแจ้งเตือนไลน์ยังไม่พร้อม — ต้องรันไฟล์ 0180_line_notify.sql ก่อน";

// ── ค่าตั้ง + ค่าเชื่อมต่อ (app_config · service role เท่านั้น) ──────────
const CFG_KEY = "line_notify";
const SECRET_KEY = "line_channel_secret";
const TOKEN_KEY = "line_channel_token";
const CHANNEL_ID_KEY = "line_channel_id";

async function cfgGet(sb: Sb, key: string): Promise<string> {
  try {
    const { data } = await sb.from("app_config").select("value").eq("key", key).maybeSingle();
    return String((data?.value as string | undefined) ?? "");
  } catch { return ""; }
}
async function cfgSet(sb: Sb, key: string, value: string): Promise<void> {
  const { error } = await sb.from("app_config").upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) throw new Error(error.message);
}

export async function getNotifyConfig(sb: Sb = svc()): Promise<NotifyConfig> {
  const raw = await cfgGet(sb, CFG_KEY);
  return raw ? normConfig(raw) : defaultConfig();
}
export async function setNotifyConfig(cfg: NotifyConfig, sb: Sb = svc()): Promise<NotifyConfig> {
  const clean = normConfig(cfg);
  await cfgSet(sb, CFG_KEY, JSON.stringify(clean));
  return clean;
}

/**
 * ค่าเชื่อมต่อไลน์ร้าน
 *   secret    = Channel secret (ตรวจลายเซ็น webhook + ใช้ออกโทเคน)
 *   channelId = Channel ID (ตัวเลข) — มีคู่กับ secret = ระบบออกโทเคนอายุสั้นเองทุกครั้งที่ใช้ (ไม่ต้องเข้า LINE Developers Console)
 *   token     = Channel access token แบบถาวร (ไม่บังคับ · ถ้ามี ใช้ตัวนี้ก่อน)
 *   env (LINE_CHANNEL_SECRET + LINE_CHANNEL_ACCESS_TOKEN หรือ LINE_CHANNEL_ID) มาก่อน ไม่มีค่อยอ่านที่บันทึกจากหน้าเว็บ
 */
export type LineCreds = { secret: string; token: string; channelId: string; fromEnv: boolean };
export async function getLineCreds(sb: Sb = svc()): Promise<LineCreds> {
  const envS = (process.env.LINE_CHANNEL_SECRET ?? "").trim();
  const envT = (process.env.LINE_CHANNEL_ACCESS_TOKEN ?? "").trim();
  const envC = (process.env.LINE_CHANNEL_ID ?? "").trim();
  if (envS && (envT || envC)) return { secret: envS, token: envT, channelId: envC, fromEnv: true };
  const [s, t, c] = await Promise.all([cfgGet(sb, SECRET_KEY), cfgGet(sb, TOKEN_KEY), cfgGet(sb, CHANNEL_ID_KEY)]);
  return { secret: envS || s.trim(), token: envT || t.trim(), channelId: envC || c.trim(), fromEnv: false };
}
export async function setLineCreds(v: { secret?: string; token?: string; channelId?: string }, sb: Sb = svc()): Promise<void> {
  if (v.secret != null) await cfgSet(sb, SECRET_KEY, v.secret.trim());
  if (v.token != null) await cfgSet(sb, TOKEN_KEY, v.token.trim());
  if (v.channelId != null) await cfgSet(sb, CHANNEL_ID_KEY, v.channelId.trim());
  dropAccessToken();
  botCache = null;
}
/** มีค่าพอจะส่งข้อความได้ไหม (โทเคนถาวร หรือ Channel ID + Channel secret) */
export function hasSendCreds(c: LineCreds): boolean {
  return !!c.token || (!!c.channelId && !!c.secret);
}

// ── โทเคนอายุสั้น (stateless channel access token) ────────────
//   POST https://api.line.me/oauth2/v3/token · grant_type=client_credentials + client_id (Channel ID) + client_secret (Channel secret)
//   อายุ 15 นาที · ออกได้ไม่จำกัดจำนวน · ไม่กระทบโทเคนอื่นของแชนแนล (ระบบอื่นที่ต่อไลน์ร้านอยู่ไม่หลุด)
//   จำไว้ในหน่วยความจำของเซิร์ฟเวอร์ตัวนั้น เผื่อเวลา 2 นาที (รอบส่งหนึ่งรอบยาวไม่เกิน 1 นาที)
let tokCache: { key: string; token: string; until: number } | null = null;
export function dropAccessToken(): void { tokCache = null; }
export async function issueStatelessToken(channelId: string, secret: string, timeoutMs = 6000): Promise<{ token: string; expiresIn: number; error: string }> {
  try {
    const r = await fetch("https://api.line.me/oauth2/v3/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: channelId, client_secret: secret }).toString(),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    const j = (await r.json().catch(() => null)) as { access_token?: string; expires_in?: number; error?: string; error_description?: string; message?: string } | null;
    if (r.ok && j?.access_token) return { token: j.access_token, expiresIn: Number(j.expires_in) || 900, error: "" };
    const why = String(j?.error_description || j?.error || j?.message || "").slice(0, 160);
    return { token: "", expiresIn: 0, error: `ไลน์ไม่ออกโทเคนให้ (${r.status})${why ? " " + why : ""}` };
  } catch (e) {
    return { token: "", expiresIn: 0, error: "ต่อไลน์ไม่ได้ (" + (e instanceof Error ? e.name : "error") + ")" };
  }
}
/**
 * โทเคนที่ใช้เรียกไลน์ตอนนี้ — มี Channel ID + Channel secret = ออกโทเคนอายุสั้น (คู่นี้ถูกตรวจกับไลน์ตอนบันทึกแล้ว)
 *   ออกไม่ได้ หรือไม่มีคู่ → ใช้ Channel access token แบบถาวรที่บันทึกไว้ (ถ้ามี) · โทเคนถาวรหมดอายุ/ถูกยกเลิกทีหลัง จึงไม่ทำให้ระบบเงียบ
 */
export async function getAccessToken(creds: LineCreds, opts?: { timeoutMs?: number }): Promise<{ token: string; error: string }> {
  if (!creds.channelId || !creds.secret) return { token: creds.token, error: "" };
  const key = creds.channelId + ":" + creds.secret;
  if (tokCache && tokCache.key === key && tokCache.until > Date.now()) return { token: tokCache.token, error: "" };
  const r = await issueStatelessToken(creds.channelId, creds.secret, opts?.timeoutMs);
  if (!r.token) return creds.token ? { token: creds.token, error: "" } : { token: "", error: r.error };
  tokCache = { key, token: r.token, until: Date.now() + Math.max(60, r.expiresIn - 120) * 1000 };
  return { token: r.token, error: "" };
}

// ── LINE Messaging API ────────────────────────────────────────
const LINE_API = "https://api.line.me";
const TIMEOUT_MS = 8000;

type LineRes = { status: number; json: Record<string, unknown> | null; error: string };
async function lineCall(token: string, path: string, init?: { method?: string; body?: unknown; retryKey?: string; timeoutMs?: number }): Promise<LineRes> {
  try {
    const res = await fetch(LINE_API + path, {
      method: init?.method ?? "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init?.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(init?.retryKey ? { "X-Line-Retry-Key": init.retryKey } : {}),
      },
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(init?.timeoutMs ?? TIMEOUT_MS),
      cache: "no-store",
    });
    let json: Record<string, unknown> | null = null;
    try { json = (await res.json()) as Record<string, unknown>; } catch { /* บางคำตอบไม่มีเนื้อหา */ }
    const error = res.ok ? "" : String((json?.message as string | undefined) ?? `HTTP ${res.status}`).slice(0, 300);
    return { status: res.status, json, error };
  } catch (e) {
    return { status: 0, json: null, error: `ต่อไลน์ไม่ได้: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300) };
  }
}

// ── ตรวจการเชื่อมต่อ webhook ──────────────────────────────────
/**
 * ที่อยู่ webhook ที่ไลน์ต้องใช้ = ที่อยู่ "สาธารณะ" ของเว็บเท่านั้น
 *   เว็บนี้มีอีกที่อยู่ (jr-beta-<ชื่อบัญชี>.vercel.app) ที่ Vercel บังคับล็อกอินก่อน — คนในร้านที่ล็อกอิน Vercel เปิดได้ปกติ
 *   แต่ไลน์เข้าไม่ได้ (401) → ห้ามสร้างที่อยู่จากหน้าที่ผู้ใช้เปิดอยู่ (14 ธ.ค.69 เจ้าของคัดลอกที่อยู่แบบนั้นไปวาง ไลน์ยิงมาไม่ถึง)
 */
export const PUBLIC_SITE = (process.env.LINE_WEBHOOK_BASE ?? "").trim().replace(/\/+$/, "") || "https://jr-beta-azure.vercel.app";
export const PUBLIC_WEBHOOK_URL = PUBLIC_SITE + "/api/line/webhook";
/** สั่งไลน์ให้ใช้ที่อยู่ webhook ของเว็บเรา (แทนการเข้าไปวางเองในหน้าตั้งค่าไลน์ร้าน) */
export async function setWebhookEndpoint(): Promise<{ ok: boolean; error: string }> {
  const at = await getAccessToken(await getLineCreds(svc()));
  if (!at.token) return { ok: false, error: at.error || "ยังไม่ได้ใส่ค่าเชื่อมต่อไลน์" };
  const r = await lineCall(at.token, "/v2/bot/channel/webhook/endpoint", { method: "PUT", body: { endpoint: PUBLIC_WEBHOOK_URL } });
  return r.status === 200 ? { ok: true, error: "" } : { ok: false, error: r.error || `HTTP ${r.status}` };
}
const WEBHOOK_LAST_KEY = "line_webhook_last";
export type WebhookNote = { at: string; ok: boolean; events: number; users: number; saved: number; error: string };
/** จดผลการเรียก webhook ครั้งล่าสุด (ไว้ให้ปุ่ม "ตรวจการเชื่อมต่อ" บอกได้ว่าไลน์ยิงมาถึงไหม ติดตรงไหน) — พังก็ไม่เป็นไร */
export async function noteWebhook(sb: Sb, n: Omit<WebhookNote, "at">): Promise<void> {
  try { await cfgSet(sb, WEBHOOK_LAST_KEY, JSON.stringify({ at: new Date().toISOString(), ...n, error: String(n.error ?? "").slice(0, 200) })); } catch { /* ไม่กระทบการรับข้อความ */ }
}
export type WebhookCheck = {
  tokenError: string;
  expected: string;
  endpoint: string; active: boolean | null; endpointError: string;
  test: { success: boolean | null; statusCode: number | null; reason: string; detail: string; error: string };
  last: WebhookNote | null;
};
/** ถามไลน์ว่าตั้ง webhook ไว้ที่ไหน เปิดอยู่ไหม + ให้ไลน์ลองยิงมาที่เว็บเราจริง 1 ครั้ง (ไม่มีข้อความออกไปหาใคร) */
export async function checkWebhook(): Promise<WebhookCheck> {
  const sb = svc();
  const out: WebhookCheck = { tokenError: "", expected: PUBLIC_WEBHOOK_URL, endpoint: "", active: null, endpointError: "", test: { success: null, statusCode: null, reason: "", detail: "", error: "" }, last: null };
  const at = await getAccessToken(await getLineCreds(sb));
  if (!at.token) { out.tokenError = at.error || "ยังไม่ได้ใส่ค่าเชื่อมต่อไลน์"; return out; }
  const info = await lineCall(at.token, "/v2/bot/channel/webhook/endpoint");
  if (info.status === 200 && info.json) { out.endpoint = String(info.json.endpoint ?? ""); out.active = info.json.active === true; }
  else out.endpointError = info.error || `HTTP ${info.status}`;
  const t = await lineCall(at.token, "/v2/bot/channel/webhook/test", { method: "POST", body: {}, timeoutMs: 15000 });
  if (t.status === 200 && t.json) out.test = { success: t.json.success === true, statusCode: Number(t.json.statusCode ?? 0) || null, reason: String(t.json.reason ?? ""), detail: String(t.json.detail ?? "").slice(0, 200), error: "" };
  else out.test.error = t.error || `HTTP ${t.status}`;
  try { const raw = await cfgGet(sb, WEBHOOK_LAST_KEY); out.last = raw ? (JSON.parse(raw) as WebhookNote) : null; } catch { out.last = null; }
  return out;
}

/** ตรวจลายเซ็น webhook: base64(HMAC-SHA256(channel secret, เนื้อหาดิบ)) */
export function verifySignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!secret || !signature) return false;
  const want = crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest();
  let got: Buffer;
  try { got = Buffer.from(signature, "base64"); } catch { return false; }
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

export type BotInfo = { basicId: string; displayName: string; chatMode: string };
export async function getBotInfo(token: string): Promise<{ bot: BotInfo | null; error: string }> {
  if (!token) return { bot: null, error: "" };
  const r = await lineCall(token, "/v2/bot/info");
  if (r.status !== 200 || !r.json) return { bot: null, error: r.status === 401 ? "โทเคนไม่ถูกต้องหรือหมดอายุ" : r.error };
  return {
    bot: { basicId: String(r.json.basicId ?? ""), displayName: String(r.json.displayName ?? ""), chatMode: String(r.json.chatMode ?? "") },
    error: "",
  };
}

/** โควตาข้อความเดือนนี้ — limit null = ไม่จำกัด/อ่านไม่ได้ */
export async function getQuota(token: string): Promise<{ limit: number | null; used: number | null }> {
  if (!token) return { limit: null, used: null };
  const [q, c] = await Promise.all([lineCall(token, "/v2/bot/message/quota"), lineCall(token, "/v2/bot/message/quota/consumption")]);
  const limit = q.status === 200 && q.json?.type === "limited" && typeof q.json.value === "number" ? (q.json.value as number) : null;
  const used = c.status === 200 && typeof c.json?.totalUsage === "number" ? (c.json.totalUsage as number) : null;
  return { limit, used };
}

async function getProfile(token: string, userId: string): Promise<{ displayName: string; pictureUrl: string | null } | null> {
  const r = await lineCall(token, `/v2/bot/profile/${encodeURIComponent(userId)}`, { timeoutMs: 3000 });
  if (r.status !== 200 || !r.json) return null;
  return { displayName: String(r.json.displayName ?? ""), pictureUrl: (r.json.pictureUrl as string | undefined) ?? null };
}

export type PushResult = { ok: boolean; status: number; error: string };
/** ส่งข้อความ 1 ข้อความถึง 1 คน · retryKey = กุญแจกันส่งซ้ำ (ไลน์จำ 24 ชม. · ซ้ำ = 409 ถือว่าส่งไปแล้ว) */
export async function pushText(token: string, to: string, text: string, retryKey: string): Promise<PushResult> {
  const r = await lineCall(token, "/v2/bot/message/push", { method: "POST", retryKey, body: { to, messages: [{ type: "text", text: text.slice(0, 4500) }] } });
  if (r.status === 200 || r.status === 409) return { ok: true, status: r.status, error: "" };
  const error =
    r.status === 429 ? "ข้อความเดือนนี้ครบโควตาของไลน์แล้ว" :
    r.status === 401 ? "โทเคนไลน์ไม่ถูกต้องหรือหมดอายุ" :
    r.error || `HTTP ${r.status}`;
  return { ok: false, status: r.status, error };
}

// ── คนที่ทักเข้ามา (webhook) ───────────────────────────────────
const PROFILE_TTL_MS = 24 * 3600_000;
const LINE_UID_RE = /^U[0-9a-f]{32}$/;
export const isLineUserId = (s: unknown): s is string => typeof s === "string" && LINE_UID_RE.test(s);

/** จด/อัปเดตคนที่ทักไลน์ร้าน · follow=false = ลูกค้าบล็อก/เลิกเป็นเพื่อน */
export async function touchContact(sb: Sb, token: string | (() => Promise<string>), userId: string, ev: { follow?: boolean; at?: number; noProfile?: boolean; phones?: string[]; text?: string }): Promise<void> {
  if (!isLineUserId(userId)) return;
  if (ev.follow === false) {
    await sb.from("line_contacts").update({ following: false }).eq("line_user_id", userId);
    return;
  }
  // คอลัมน์เสริม (0181) ยังไม่มี = จดแบบเดิม (รหัสไลน์ + ชื่อ) ต่อไป
  const wantExtra = !!ev.phones?.length || !!ev.text;
  let extra = wantExtra;
  let sel = await sb.from("line_contacts").select(extra ? "line_user_id, profile_at, phones" : "line_user_id, profile_at").eq("line_user_id", userId).maybeSingle();
  if (sel.error && extra && isMissingColumn(sel.error)) {
    extra = false;
    sel = await sb.from("line_contacts").select("line_user_id, profile_at").eq("line_user_id", userId).maybeSingle();
  }
  const { data: ex, error } = sel;
  if (error) throw new Error(error.message);
  const stale = !ex?.profile_at || Date.now() - Date.parse(ex.profile_at as string) > PROFILE_TTL_MS;
  // โทเคนแบบฟังก์ชัน = ขอเมื่อต้องดึงชื่อ/รูปจริงเท่านั้น (คนที่รู้จักแล้วไม่ต้องเสียเวลาออกโทเคน)
  const tk = stale && !ev.noProfile ? (typeof token === "function" ? await token() : token) : "";
  const prof = tk ? await getProfile(tk, userId) : null;
  const seen = new Date(ev.at && Number.isFinite(ev.at) ? ev.at : Date.now()).toISOString();
  const row: Record<string, unknown> = { line_user_id: userId, following: true, last_seen_at: seen };
  if (prof) { row.display_name = prof.displayName; row.picture_url = prof.pictureUrl; row.profile_at = new Date().toISOString(); }
  const more: Record<string, unknown> = {};
  if (extra && ev.phones?.length) more.phones = mergePhones(ex?.phones as string | null, ev.phones);
  if (extra && ev.text) { more.last_text = ev.text; more.last_text_at = seen; }
  let up = await sb.from("line_contacts").upsert({ ...row, ...more }, { onConflict: "line_user_id" });
  if (up.error && Object.keys(more).length && isMissingColumn(up.error)) up = await sb.from("line_contacts").upsert(row, { onConflict: "line_user_id" });
  if (up.error) throw new Error(up.error.message);
}

// ── โหลดนัด ────────────────────────────────────────────────────
export type ApptLoad = { appts: Appt[]; warnings: string[] };

/** นัดทั้ง 3 แบบในช่วงวัน [from, to] — แหล่งไหนอ่านไม่ได้ = ข้ามแหล่งนั้น + แจ้งเตือนใน warnings (ไม่ล้มทั้งหมด) */
export async function loadAppointments(sb: Sb, from: string, to: string, cfg: NotifyConfig): Promise<ApptLoad> {
  const warnings: string[] = [];
  const JOB = "job_code, customer_name, customer_tel, customer_id, status";

  const prodInstall = async () => {
    const run = (jobSel: string) => sb.from("productions")
      .select(`id, job_id, status, planned_install_date, job:job_id(${jobSel})`)
      .gte("planned_install_date", from).lte("planned_install_date", to).in("status", INSTALL_PROD_STATUSES).limit(1000);
    let r = await run(`${JOB}, hidden_from_production`);
    if (r.error) r = await run(JOB);   // ธงซ่อนงาน (0152) ยังไม่มี = อ่านแบบไม่มีธง
    return r;
  };

  const ASSIGN = `job_id, date, job:jobs(${JOB})`;
  const measureQ = async () => {
    const run = (jobSel: string) => sb.from("productions")
      .select(`id, job_id, status, measure_scheduled, measure_time, measurer_name, job:job_id(${jobSel})`)
      .eq("status", "PENDING_MEASURE").gte("measure_scheduled", from).lte("measure_scheduled", to).limit(1000);
    let r = await run(`${JOB}, hidden_from_production`);
    if (r.error) r = await run(JOB);
    return r;
  };

  const [qR, mR, pR, aR] = await Promise.all([
    sb.from("queue_entries")
      .select("id, status, queue_date, queue_time, job_type, customer_name, tel, line_contact, contact_channel, target_customer_id, target_job_id, sales:sales_id(name)")
      .gte("queue_date", from).lte("queue_date", to).in("status", ["PENDING", "PROPOSED", "CONFIRMED"]).limit(1000),
    measureQ(),
    prodInstall(),
    sb.from("install_assignments").select(ASSIGN)
      .not("job_id", "is", null).gte("date", addDays(from, -1)).lte("date", to).limit(2000),
  ]);
  if (qR.error) warnings.push(`อ่านคิวประเมินไม่ได้: ${qR.error.message}`);
  if (mR.error) warnings.push(`อ่านนัดวัดจริงไม่ได้: ${mR.error.message}`);
  if (pR.error) warnings.push(`อ่านวันติดตั้ง (หน้าผลิต) ไม่ได้: ${pR.error.message}`);
  if (aR.error) warnings.push(`อ่านคิวช่างติดตั้งไม่ได้: ${aR.error.message}`);

  const queues = (qR.error ? [] : qR.data ?? []) as QueueRow[];
  const measures = (mR.error ? [] : mR.data ?? []) as MeasureRow[];
  let prods = (pR.error ? [] : pR.data ?? []) as InstallProdRow[];
  const assigns = (aR.error ? [] : aR.data ?? []) as InstallAssignRow[];

  // งานที่มีวันติดตั้งจากหน้าผลิต: ดูคิวช่าง "ทั้งหมดตั้งแต่วันนี้" ของงานนั้นด้วย (มีคิวช่าง = ยึดวันในคิวช่าง ไม่ใช้วันหน้าผลิต)
  //   + สถานะงานผลิตของงานที่มีคิวช่าง (งานติดปัญหา/ยังไม่ถึงขั้นติดตั้ง = ไม่ส่ง)
  const prodJobIds = [...new Set(prods.map((p) => p.job_id).filter((x): x is string => !!x))];
  const assignJobIds = [...new Set(assigns.map((a) => a.job_id).filter((x): x is string => !!x))];
  const prodStatusByJob = new Map<string, string>();
  const [moreA, stR] = await Promise.all([
    prodJobIds.length
      ? sb.from("install_assignments").select("job_id, date").in("job_id", prodJobIds).gte("date", addDays(from, -1)).limit(5000)
      : Promise.resolve({ data: [], error: null }),
    assignJobIds.length
      ? sb.from("productions").select("job_id, status").in("job_id", assignJobIds).limit(5000)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (moreA.error) {
    // เช็คคิวช่างของงานพวกนี้ไม่ได้ = ไม่รู้ว่าวันหน้าผลิตยังใช่อยู่ไหม → ไม่ใช้วันหน้าผลิตรอบนี้ (ไม่ส่งดีกว่าส่งผิดวัน)
    warnings.push(`ตรวจคิวช่างของงานที่มีวันติดตั้งไม่ได้ — ข้ามนัดติดตั้งจากหน้าผลิตรอบนี้: ${moreA.error.message}`);
    prods = [];
  } else {
    for (const a of (moreA.data ?? []) as InstallAssignRow[]) assigns.push({ job_id: a.job_id, date: a.date, job: null });
  }
  if (stR.error) warnings.push(`อ่านสถานะงานผลิตของคิวช่างไม่ได้: ${stR.error.message}`);
  for (const r of (stR.data ?? []) as { job_id: string; status: string }[]) {
    // งานเดียวมีหลายแถวผลิต: ติดปัญหาแถวใดแถวหนึ่ง = ถือว่าติดปัญหา
    if (prodStatusByJob.get(r.job_id) !== "ISSUE") prodStatusByJob.set(r.job_id, r.status);
  }

  // คิวเคลียร์แบบ ผูกกับ "งานเดิม" (target_job_id) ไม่ได้ผูกลูกค้าตรง ๆ → หาลูกค้าจากงาน ไลน์ที่ผูกไว้ตั้งแต่ตอนประเมินจึงใช้ต่อได้
  //   อ่านงานไม่ได้ = ยังส่งได้ด้วยเบอร์บนคิว (แค่ไม่ได้ไลน์ที่ผูกไว้กับลูกค้า)
  const clearJobIds = [...new Set(queues.filter((q) => queueKind(q.job_type) === "CLEAR" && q.target_job_id).map((q) => String(q.target_job_id)))];
  if (clearJobIds.length) {
    const { data, error } = await sb.from("jobs").select("id, customer_id, job_code").in("id", clearJobIds.slice(0, 500));
    if (error) warnings.push(`อ่านงานของคิวเคลียร์แบบไม่ได้: ${error.message}`);
    const byId = new Map(((data ?? []) as { id: string; customer_id: number | null; job_code: string | null }[]).map((j) => [String(j.id), j] as const));
    for (const q of queues) { const j = q.target_job_id ? byId.get(String(q.target_job_id)) : null; if (j && queueKind(q.job_type) === "CLEAR") q.job = { customer_id: j.customer_id, job_code: j.job_code }; }
  }
  const queueCustId = (q: QueueRow) => Number(q.target_customer_id ?? q.job?.customer_id);

  // ทะเบียนลูกค้า (เบอร์สำรอง + ชื่อไลน์ที่พิมพ์ไว้) ของงานวัดจริง/ติดตั้ง
  const custIds = new Set<number>();
  const addCust = (j: JobLite | null | undefined) => { const id = Number(j?.customer_id); if (Number.isFinite(id) && id > 0) custIds.add(id); };
  queues.forEach((q) => addCust({ customer_id: queueCustId(q) }));   // ลูกค้าเดิมลงคิวใหม่: ไลน์ที่ผูกไว้ตั้งแต่คิวก่อนใช้ต่อได้
  measures.forEach((m) => addCust(m.job)); prods.forEach((p) => addCust(p.job)); assigns.forEach((a) => addCust(a.job));
  const custById = new Map<number, CustomerLite>();
  let custFail = false;
  if (custIds.size) {
    const [{ data, error }, qp] = await Promise.all([
      sb.from("customers").select("id, phone, line_id, contact_channel").in("id", [...custIds]),
      queuePhonesOf(sb, [...custIds]),
    ]);
    if (error) { custFail = true; warnings.push(`อ่านทะเบียนลูกค้าไม่ได้: ${error.message}`); }
    for (const c of (data ?? []) as CustomerLite[]) custById.set(Number(c.id), { ...c, queue_phones: qp.get(Number(c.id)) ?? [] });
  }

  const appts: Appt[] = [];
  for (const q of queues) { const a = apptFromQueue(q, cfg, custById.get(queueCustId(q)) ?? null); if (a) appts.push(a); }
  for (const m of measures) {
    const a = apptFromMeasure(m, custById.get(Number(m.job?.customer_id)) ?? null);
    if (a) appts.push(a);
  }
  appts.push(...installAppts(prods, assigns, from, to, custById, prodStatusByJob));
  // อ่านทะเบียนไม่ได้ = ไม่รู้ว่าเป็นลูกค้า FB ไหม → วัดจริง/ติดตั้งไม่ส่งรอบนี้ (รอบเก็บตกลองใหม่)
  if (custFail) for (const a of appts) if (!isQueueKind(a.kind) && a.customer_id != null && !a.blocked) a.blocked = "อ่านทะเบียนลูกค้าไม่ได้ชั่วคราว";
  return { appts: sortAppts(appts), warnings };
}

/**
 * เบอร์แรกของคิวทุกใบของลูกค้า (รวมคิวที่ประเมินเสร็จแล้ว) — ไลน์ที่ผูกตอนลงคิวจดด้วยเบอร์คิว จึงตามไปถึงวัดจริง/ติดตั้งได้แม้เบอร์บนงาน/ทะเบียนถูกแก้ทีหลัง
 *   อ่านไม่ได้ = ไม่มีเบอร์เสริม (ใช้เบอร์บนงาน/รหัสลูกค้าเหมือนเดิม)
 */
async function queuePhonesOf(sb: Sb, custIds: number[]): Promise<Map<number, string[]>> {
  const out = new Map<number, string[]>();
  const want = new Set(custIds);
  for (let i = 0; i < custIds.length; i += 100) {
    const ids = custIds.slice(i, i + 100).join(",");
    const { data, error } = await sb.from("queue_entries").select("customer_id, target_customer_id, tel")
      .or(`customer_id.in.(${ids}),target_customer_id.in.(${ids})`).not("tel", "is", null).neq("status", "CANCELLED").order("created_at", { ascending: false }).limit(1000);
    if (error) { console.warn("[line] queue phones:", error.message); continue; }
    for (const r of (data ?? []) as { customer_id: number | null; target_customer_id: number | null; tel: string | null }[]) {
      const k = phoneKey(r.tel);
      if (!k) continue;
      for (const id of new Set([r.customer_id, r.target_customer_id].filter((x) => x != null).map(Number))) {
        if (!want.has(id)) continue;
        const cur = out.get(id) ?? [];
        if (!cur.includes(k)) out.set(id, [...cur, k]);
      }
    }
  }
  return out;
}

/** ลิงก์ไลน์ที่เกี่ยวกับนัดชุดนี้ (ตามเบอร์/รหัสลูกค้า) */
export async function loadLinksFor(sb: Sb, appts: Appt[]): Promise<LineLink[]> {
  const phones = [...new Set(appts.flatMap((a) => [a.phone_key, ...(a.link_phones ?? [])]).filter(Boolean))];
  const custs = [...new Set(appts.map((a) => a.customer_id).filter((x): x is number => x != null))];
  const sel = "id, line_user_id, phone_key, customer_id, label, created_by_name";
  const parts = <T,>(xs: T[]) => Array.from({ length: Math.ceil(xs.length / 100) }, (_, i) => xs.slice(i * 100, i * 100 + 100));   // กันคำขอยาวเกิน
  const rs = await Promise.all([
    ...parts(phones).map((p) => sb.from("line_links").select(sel).in("phone_key", p)),
    ...parts(custs).map((c) => sb.from("line_links").select(sel).in("customer_id", c)),
  ]);
  for (const r of rs) if (r.error) throw new Error(r.error.message);
  const byId = new Map<string, LineLink>();
  for (const l of rs.flatMap((r) => r.data ?? []) as LineLink[]) byId.set(l.id, { ...l, customer_id: l.customer_id == null ? null : Number(l.customer_id) });
  return [...byId.values()];
}

async function loadContacts(sb: Sb, ids: string[]): Promise<Map<string, LineContact>> {
  const out = new Map<string, LineContact>();
  if (!ids.length) return out;
  const { data, error } = await sb.from("line_contacts").select("line_user_id, display_name, picture_url, following, last_seen_at").in("line_user_id", ids);
  if (error) throw new Error(error.message);
  for (const c of (data ?? []) as LineContact[]) out.set(c.line_user_id, c);
  return out;
}

/** คนที่ยังเป็นเพื่อนกับร้าน และเคยพิมพ์เบอร์ใดเบอร์หนึ่งในรายการนี้มาในแชท (เบอร์เป็นเลขล้วนเท่านั้น) */
export async function contactsByPhones(sb: Sb, phones: string[]): Promise<LineContact[]> {
  const keys = phones.filter((p) => /^0\d{8,9}$/.test(p));
  const out = new Map<string, LineContact>();
  for (let i = 0; i < keys.length; i += 30) {
    const ors = keys.slice(i, i + 30).map((p) => `phones.ilike.%${p}%`).join(",");
    const { data, error } = await sb.from("line_contacts").select(CONTACT_COLS_X).eq("following", true).or(ors).limit(200);
    if (error) return [];   // คอลัมน์ยังไม่มี / อ่านไม่ได้ = ไม่แนะนำจากเบอร์ (ไม่ล้มทั้งหน้า)
    for (const c of (data ?? []) as LineContact[]) out.set(c.line_user_id, c);
  }
  return [...out.values()];
}

// ── ผูกไลน์ให้เองจากเบอร์ที่ลูกค้าพิมพ์มา ───────────────────────
const AUTO_DENY_KEY = "line_autolink_deny";   // คู่ที่คนกดเลิกผูก (ระบบห้ามผูกกลับเอง) — JSON array ไม่เกิน 500 คู่ล่าสุด
/** null = อ่านรายการไม่ได้ / ค่าเสีย → ผู้เรียกต้อง "ไม่ผูกเอง" และ "ไม่เขียนทับ" (ห้ามถือว่ารายการว่าง) */
export async function getAutoDeny(sb: Sb): Promise<string[] | null> {
  try {
    const { data, error } = await sb.from("app_config").select("value").eq("key", AUTO_DENY_KEY).maybeSingle();
    if (error) return null;
    const raw = String((data?.value as string | undefined) ?? "");
    if (!raw) return [];
    const p = JSON.parse(raw);
    return Array.isArray(p) ? p.filter((x) => typeof x === "string") : null;
  } catch { return null; }
}
export async function addAutoDeny(sb: Sb, l: { line_user_id: string; phone_key: string | null; customer_id: number | null }): Promise<void> {
  const key = linkPairKey(l.line_user_id, l.phone_key, l.customer_id == null ? null : Number(l.customer_id));
  const cur = await getAutoDeny(sb);
  if (!cur) throw new Error("อ่านรายการคู่ที่เลิกผูกไม่ได้");
  await cfgSet(sb, AUTO_DENY_KEY, JSON.stringify([...cur.filter((x) => x !== key), key].slice(-500)));
}
/**
 * ผูกไลน์ให้นัดที่ยังไม่มีไลน์ เมื่อมีคน "คนเดียว" พิมพ์เบอร์ตรงกับนัดมาในแชท (กติกาใน autoLinkPlan) — คืนรายการผูกที่รวมของใหม่แล้ว
 *   ปิดได้ที่ค่าตั้ง auto_link_phone · พลาดตรงไหน = คืนของเดิม (ไม่ทำให้หน้าเว็บ/รอบส่งล้ม)
 *   hits = ผลจาก contactsByPhones ของเบอร์ทุกนัด
 */
export async function autoLinkByPhone(sb: Sb, appts: Appt[], links: LineLink[], hits: LineContact[], cfg: Pick<NotifyConfig, "auto_link_phone">): Promise<LineLink[]> {
  if (!cfg.auto_link_phone || !hits.length) return links;
  try {
    if (!autoLinkPlan(appts, hits, links).length) return links;
    const deny = await getAutoDeny(sb);
    if (!deny) return links;   // อ่านรายการคู่ที่คนเลิกผูกไม่ได้ = ไม่ผูกเองรอบนี้ (กันผูกคู่ที่ถูกเลิกกลับมา)
    const plan = autoLinkPlan(appts, hits, links, deny);
    const out = [...links];
    for (const p of plan) {
      const { data, error } = await sb.from("line_links")
        .insert({ line_user_id: p.line_user_id, phone_key: p.phone_key, customer_id: p.customer_id, label: p.label || null, created_by: null, created_by_name: AUTO_LINK_BY })
        .select("id, line_user_id, phone_key, customer_id, label, created_by_name").single();
      if (error || !data) continue;   // คู่นี้มีอยู่แล้ว (23505) / เขียนไม่ได้ = ข้าม
      out.push({ ...(data as LineLink), customer_id: data.customer_id == null ? null : Number(data.customer_id) });
      await sb.from("audit_logs").insert({ user_id: null, action: "LINE_LINK_AUTO", table_name: "line_links", record_id: data.id, new_value: { label: p.label, by: AUTO_LINK_BY, customer_id: p.customer_id } }).then(() => null, () => null);
    }
    return out;
  } catch (e) {
    console.error("[line auto-link]", e instanceof Error ? e.message : e);
    return links;
  }
}

// ── หาไลน์ให้ฟอร์มคิว (อ่านอย่างเดียว) ──────────────────────────
/** งาน → รหัสลูกค้า (ฟอร์มคิวเคลียร์แบบรู้แค่งานเดิม) · หาไม่ได้ = null */
export async function customerOfJob(sb: Sb, jobId: string): Promise<number | null> {
  const { data, error } = await sb.from("jobs").select("customer_id").eq("id", jobId).maybeSingle();
  const id = Number(data?.customer_id);
  return !error && Number.isFinite(id) && id > 0 ? id : null;
}

export async function matchLine(sb: Sb, i: { hint: string; tel: string; customer_id: number | null }): Promise<LineMatch> {
  const none: LineMatch = { ready: false, linked: [], suggestions: [], preselect: null, recent: [] };
  const phones = phoneKeys(i.tel);
  const since = new Date(Date.now() - RECENT_CHAT_DAYS * 86400_000).toISOString();   // ชื่อ/รายชื่อ: เฉพาะคนที่คุยไม่เกิน 30 วัน
  const [cR, qp, cust] = await Promise.all([
    contactsQuery((cols) => sb.from("line_contacts").select(cols).gte("last_seen_at", since).order("last_seen_at", { ascending: false }).limit(1000)),
    i.customer_id != null ? queuePhonesOf(sb, [i.customer_id]) : Promise.resolve(new Map<number, string[]>()),
    i.customer_id != null ? sb.from("customers").select("phone").eq("id", i.customer_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  // ลูกค้าเดิม: ไลน์ที่ผูกไว้ตั้งแต่คิวก่อน ๆ ใช้ต่อได้เลย ไม่ต้องผูกใหม่
  const who = {
    phone_key: phoneKey(i.tel), customer_id: i.customer_id,
    link_phones: i.customer_id == null ? [] : custPhones({ phone: cust.data?.phone, queue_phones: qp.get(i.customer_id) }),
  };
  if (cR.error) { if (isMissingTable(cR.error)) return none; throw new Error(cR.error.message); }
  const recent = (cR.data ?? []) as LineContact[];
  const [links, hits] = await Promise.all([
    loadLinksFor(sb, [who as Appt]),
    cR.extra && phones.length ? contactsByPhones(sb, phones) : Promise.resolve([] as LineContact[]),
  ]);
  const known = new Map([...hits, ...recent].map((c) => [c.line_user_id, c] as const));
  const mine = linksFor(who, links);
  for (const [id, c] of await loadContacts(sb, mine.map((l) => l.line_user_id).filter((id) => !known.has(id)))) known.set(id, c);
  const linked: LineMatchContact[] = mine.map((l) => ({ ...(known.get(l.line_user_id) ?? { line_user_id: l.line_user_id, display_name: "", following: false }), link_id: l.id }));
  const active = [...known.values()].filter((c) => c.following);
  const seen = new Set<string>();
  const sug: LineMatchContact[] = [
    ...suggestByPhone(phones, active).map((c) => ({ ...c, by: "phone" as const })),
    ...suggestContacts(i.hint, active.filter((c) => chattedRecently(c, Date.now()))).map((c) => ({ ...c, by: "name" as const })),
  ].filter((c) => (seen.has(c.line_user_id) ? false : (seen.add(c.line_user_id), true))).slice(0, 4);
  const last: LineMatchContact[] = recent.filter((c) => c.following).slice(0, 6);
  // คนที่ผูกกับลูกค้ารายอื่นอยู่แล้ว: บอกในรายการ และไม่เลือกให้เอง
  const ids = [...new Set([...sug, ...last].map((c) => c.line_user_id))];
  const other = new Map<string, string>();
  if (ids.length) {
    const { data, error } = await sb.from("line_links").select("line_user_id, label").in("line_user_id", ids);
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as { line_user_id: string; label: string | null }[]) if (!other.has(r.line_user_id)) other.set(r.line_user_id, r.label || "ลูกค้ารายอื่น");
  }
  const tag = (c: LineMatchContact) => (other.has(c.line_user_id) ? { ...c, linked_label: other.get(c.line_user_id) } : c);
  let preselect: string | null = null;
  if (!mine.length) {
    const deny = await getAutoDeny(sb);   // อ่านไม่ได้ = ไม่เลือกให้ (กันเอาคู่ที่คนเลิกผูกกลับมา)
    if (deny) {
      const id = preselectLine(i.hint, phones, active, Date.now(), new Set(other.keys()));
      if (id && !pairDenied(id, who, deny) && sug.some((c) => c.line_user_id === id)) preselect = id;
    }
  }
  return { ready: true, linked, suggestions: mine.length ? [] : sug.map(tag), preselect, recent: last.map(tag) };
}

type FullLog = LogRow & { error?: string | null; to_name?: string | null; sent_at?: string | null; test_mode?: boolean | null; customer_name?: string | null; message?: string | null; created_by_name?: string | null };
const LOG_COLS = "id, kind, ref_id, appt_date, line_user_id, status, http_status, retry_key, error, to_name, customer_name, message, test_mode, created_at, sent_at, created_by_name";

// ── ภาพรวมสำหรับหน้าเว็บ ───────────────────────────────────────
export type Overview = {
  needsMigration: boolean;
  dbMsg?: string;
  today: string;
  tomorrow: string;
  config: NotifyConfig;
  conn: { hasSecret: boolean; hasToken: boolean; autoToken: boolean; fromEnv: boolean; bot: BotInfo | null; botError: string; quota: { limit: number | null; used: number | null } };
  contactsCount: number;
  tester: { line_user_id: string; display_name: string; following: boolean } | null;
  appts: ApptView[];
  warnings: string[];
  recent: { id: string; kind: string; appt_date: string; customer_name: string; to_name: string; status: string; error: string | null; at: string | null; test_mode: boolean; by: string }[];
};

// ชื่อบัญชีไลน์ร้านไม่ค่อยเปลี่ยน — จำไว้ 10 นาที (ลดการเรียกไลน์ทุกครั้งที่โหลดหน้า)
let botCache: { key: string; until: number; val: { bot: BotInfo | null; error: string } } | null = null;
async function cachedBotInfo(key: string, token: string): Promise<{ bot: BotInfo | null; error: string }> {
  if (botCache && botCache.key === key && botCache.until > Date.now()) return botCache.val;
  const val = await getBotInfo(token);
  if (val.bot) botCache = { key, until: Date.now() + 10 * 60_000, val };
  return val;
}

export async function buildOverview(days = 7): Promise<Overview> {
  const sb = svc();
  const today = thaiToday();
  const tomorrow = addDays(today, 1);
  const [config, creds] = await Promise.all([getNotifyConfig(sb), getLineCreds(sb)]);
  const base: Overview = {
    needsMigration: false, today, tomorrow, config,
    conn: { hasSecret: !!creds.secret, hasToken: hasSendCreds(creds), autoToken: !!creds.channelId && !!creds.secret, fromEnv: creds.fromEnv, bot: null, botError: "", quota: { limit: null, used: null } },
    contactsCount: 0, tester: null, appts: [], warnings: [], recent: [],
  };


  const to = addDays(today, Math.max(1, Math.min(days, 14)));
  const tokP = getAccessToken(creds);
  const [{ appts, warnings }, botR, quota, recentCt, logsR, recentR] = await Promise.all([
    loadAppointments(sb, today, to, config),
    tokP.then((t) => (t.token ? cachedBotInfo(creds.channelId || "token", t.token) : { bot: null, error: t.error })),
    tokP.then((t) => getQuota(t.token)),
    contactsQuery((cols) => sb.from("line_contacts").select(cols, { count: "exact" }).order("last_seen_at", { ascending: false }).limit(300)),
    sb.from("line_notify_log").select(LOG_COLS).gte("appt_date", today).lte("appt_date", to).limit(2000),
    sb.from("line_notify_log").select(LOG_COLS).neq("line_user_id", SKIP_USER).order("created_at", { ascending: false }).limit(40),
  ]);
  base.warnings = warnings;
  for (const r of [recentCt, logsR, recentR]) {
    if (!r.error) continue;
    if (isMissingTable(r.error)) return { ...base, needsMigration: true, dbMsg: `${r.error.code ?? ""} ${r.error.message ?? ""}`.trim() };
    throw new Error(r.error.message);
  }
  base.conn.bot = botR.bot; base.conn.botError = botR.error; base.conn.quota = quota;

  base.contactsCount = recentCt.count ?? (recentCt.data ?? []).length;
  const recentContacts = (recentCt.data ?? []) as LineContact[];
  const active = recentContacts.filter((c) => c.following && chattedRecently(c, Date.now()));
  // คนที่พิมพ์เบอร์ของนัดช่วงนี้มาในแชท (รวมคนที่ทักนานแล้วจนหลุด 300 คนล่าสุด) — ยังไม่รัน 0181 = ไม่มี
  const [links0, phoneHits] = await Promise.all([
    loadLinksFor(sb, appts),
    recentCt.extra ? contactsByPhones(sb, [...new Set(appts.filter((a) => !a.manual).flatMap((a) => a.phone_all))]) : Promise.resolve([] as LineContact[]),
  ]);
  // เบอร์ตรงอยู่คนเดียว = ผูกให้เลย (หน้านี้เขียนข้อมูลตรงนี้จุดเดียว · รอบส่งอัตโนมัติก็ทำแบบเดียวกัน ไม่ต้องรอคนเปิดหน้า)
  const links = await autoLinkByPhone(sb, appts, links0, phoneHits, config);
  const need = [...new Set([...links.map((l) => l.line_user_id), config.test_user_id].filter(Boolean))];
  const known = new Map([...phoneHits, ...recentContacts].map((c) => [c.line_user_id, c] as const));
  const missing = need.filter((id) => !known.has(id));
  for (const [id, c] of await loadContacts(sb, missing)) known.set(id, c);

  if (config.test_user_id) {
    const t = known.get(config.test_user_id);
    base.tester = t ? { line_user_id: t.line_user_id, display_name: t.display_name, following: t.following } : { line_user_id: config.test_user_id, display_name: "", following: false };
  }

  const logs = (logsR.data ?? []) as FullLog[];
  base.appts = appts.map((a) => {
    const mine = linksFor(a, links);
    const seen = new Set<string>();
    const recipients = mine.filter((l) => (seen.has(l.line_user_id) ? false : (seen.add(l.line_user_id), true))).map((l) => {
      const c = known.get(l.line_user_id);
      return { link_id: l.id, line_user_id: l.line_user_id, display_name: c?.display_name ?? "", picture_url: c?.picture_url ?? null, following: c?.following ?? false, auto: l.created_by_name === AUTO_LINK_BY };
    });
    // แนะนำ: คนที่พิมพ์เบอร์ตรงกับนัดมาในแชท (แน่นสุด) ก่อน แล้วค่อยคนที่ชื่อไลน์คล้ายชื่อที่จดไว้ — ให้คนกดยืนยันเองทั้งคู่
    const sugSeen = new Set<string>();
    const suggestions = recipients.length || a.manual ? [] : [
      ...suggestByPhone(a.phone_all, [...phoneHits, ...active]).map((c) => ({ c, by: "phone" as const })),
      ...suggestContacts(a.line_hint, active).map((c) => ({ c, by: "name" as const })),
    ].filter(({ c }) => (sugSeen.has(c.line_user_id) ? false : (sugSeen.add(c.line_user_id), true))).slice(0, 4).map(({ c, by }) => ({
      line_user_id: c.line_user_id, display_name: c.display_name, picture_url: c.picture_url ?? null, last_seen_at: c.last_seen_at ?? null, by,
    }));
    const sent = logs
      .filter((l) => sameApptKinds(a.kind).includes(l.kind) && l.ref_id === a.ref_id && l.appt_date === a.date && l.line_user_id !== SKIP_USER)
      .map((l) => ({ to_name: l.to_name ?? "", status: l.status, at: l.sent_at ?? l.created_at ?? null, error: l.error ?? null, test_mode: !!l.test_mode }));
    return { ...a, recipients, suggestions, skipped: isSkipped(a, logs), sent };
  });

  base.recent = ((recentR.data ?? []) as FullLog[]).map((l) => ({
    id: l.id, kind: l.kind, appt_date: l.appt_date, customer_name: l.customer_name ?? "", to_name: l.to_name ?? "",
    status: l.status, error: l.error ?? null, at: l.sent_at ?? l.created_at ?? null, test_mode: !!l.test_mode, by: l.created_by_name ?? "",
  }));
  return base;
}

// ── ส่งแจ้งเตือน ───────────────────────────────────────────────
export type RunResult = {
  date: string; mode: string; ran: boolean; reason?: string;
  total: number; sent: number; failed: number; already: number; noLink: number; skipped: number; blocked: number;
  quotaHit: boolean; partial: boolean; warnings: string[];
};

/** เวลาทำงานสูงสุดต่อรอบ (ฟังก์ชันถูกตัดที่ 60 วิ) — เกินนี้หยุด ที่เหลือรอบถัดไปเก็บต่อ (ตัวตั้งเวลารอบสอง / กดส่งเอง) */
const RUN_BUDGET_MS = 45_000;

/**
 * ส่งแจ้งเตือนของนัดวันที่ date (ปกติ = พรุ่งนี้) — เรียกซ้ำได้ ไม่ส่งซ้ำ (ประวัติการส่งกันไว้ + กุญแจกันซ้ำของไลน์)
 *   โหมด TEST: ทุกข้อความไปเข้าไลน์ผู้ทดสอบ พร้อมหัวบอกว่าของจริงจะถึงใคร
 *   ก่อนส่งแต่ละนัด เช็คซ้ำว่าโหมดยังเหมือนตอนเริ่ม และนัดนี้ยังไม่ถูกตั้ง "ไม่ต้องส่ง" (กดปิดกลางรอบ = หยุดทันที)
 */
export async function runReminders(opts: { date: string; by: string }): Promise<RunResult> {
  const started = Date.now();
  const sb = svc();
  const [cfg, creds] = await Promise.all([getNotifyConfig(sb), getLineCreds(sb)]);
  const res: RunResult = { date: opts.date, mode: cfg.mode, ran: false, total: 0, sent: 0, failed: 0, already: 0, noLink: 0, skipped: 0, blocked: 0, quotaHit: false, partial: false, warnings: [] };
  if (cfg.mode === "OFF") return { ...res, reason: "ปิดการแจ้งเตือนอยู่" };
  if (!hasSendCreds(creds)) return { ...res, reason: "ยังไม่ได้ใส่ค่าเชื่อมต่อไลน์" };
  if (cfg.mode === "TEST" && !cfg.test_user_id) return { ...res, reason: "โหมดทดสอบ: ยังไม่ได้เลือกไลน์ผู้ทดสอบ" };
  const at = await getAccessToken(creds);
  if (!at.token) return { ...res, reason: at.error || "ต่อไลน์ไม่ได้", warnings: [at.error || "ต่อไลน์ไม่ได้"] };
  const isTest = cfg.mode === "TEST";

  const { appts, warnings } = await loadAppointments(sb, opts.date, opts.date, cfg);
  res.warnings = warnings;
  const todo = appts.filter((a) => cfg.kinds[a.kind]);
  res.total = todo.length;
  let links = await loadLinksFor(sb, todo);
  // เบอร์ตรงอยู่คนเดียว = ผูกให้ก่อนส่ง (พลาด = ใช้รายการผูกเดิม ไม่หยุดรอบส่ง)
  if (cfg.auto_link_phone) {
    const hits = await contactsByPhones(sb, [...new Set(todo.flatMap((a) => a.phone_all))]).catch(() => [] as LineContact[]);
    links = await autoLinkByPhone(sb, todo, links, hits, cfg);
  }
  const contacts = await loadContacts(sb, [...new Set([...links.map((l) => l.line_user_id), cfg.test_user_id].filter(Boolean))]);
  const { data: logData, error: logErr } = await sb.from("line_notify_log").select(LOG_COLS).eq("appt_date", opts.date).limit(5000);
  if (logErr) throw new Error(logErr.message);
  const logs = (logData ?? []) as FullLog[];
  const logByKey = new Map(logs.map((l) => [logKey(l.kind, l.ref_id, l.appt_date, l.line_user_id), l] as const));
  // ข้อความเดียวกันถึงคนเดียวกันในวันนัดเดียวกัน ส่งครั้งเดียว (คิวซ้ำ 2 ใบของลูกค้าคนเดียว เวลาเดียวกัน)
  const sentText = new Set(logs.filter((l) => l.status === "SENT" && l.message).map((l) => `${l.line_user_id}|${l.message}`));
  res.ran = true;
  let stop = false;   // โควตาหมด / โทเคนใช้ไม่ได้ / โหมดถูกเปลี่ยน = หยุด

  for (const a of todo) {
    if (stop) break;
    if (Date.now() - started > RUN_BUDGET_MS) { res.partial = true; res.warnings.push("ส่งไม่ทันในรอบเดียว — รอบถัดไปจะส่งรายที่เหลือ"); break; }
    if (a.blocked) { res.blocked++; continue; }
    if (isSkipped(a, logs)) { res.skipped++; continue; }
    const real = [...new Set(linksFor(a, links).map((l) => l.line_user_id))]
      .map((id) => contacts.get(id)).filter((c): c is LineContact => !!c && c.following);
    if (!real.length) res.noLink++;
    // ยังไม่ผูกไลน์: ใช้จริง = ไม่มีที่ส่ง ข้าม · ทดสอบ = ส่งเข้าผู้ทดสอบอยู่ดี พร้อมบอกว่ายังไม่ผูก
    //   (เจ้าของ 17 ธ.ค.69: "ไหนบอกจะทดสอบเข้า nowl ไม่มีมาสักข้อความ" — เดิมข้ามเงียบ นัดส่วนใหญ่ยังไม่ผูก จึงแทบไม่มีอะไรมา)
    if (!real.length && !isTest) continue;

    // เช็คสด ๆ ก่อนส่งนัดนี้: โหมดยังเหมือนเดิม + ยังไม่ถูกตั้งไม่ต้องส่ง
    const [nowCfg, skipR] = await Promise.all([
      getNotifyConfig(sb),
      sb.from("line_notify_log").select("id").in("kind", sameApptKinds(a.kind)).eq("ref_id", a.ref_id).eq("appt_date", a.date).eq("line_user_id", SKIP_USER).eq("status", "SKIPPED").limit(1),
    ]);
    if (nowCfg.mode !== cfg.mode || nowCfg.test_user_id !== cfg.test_user_id) { stop = true; res.warnings.push("มีการเปลี่ยนโหมดระหว่างส่ง — หยุดส่งรายที่เหลือ"); break; }
    if (skipR.error) { stop = true; res.warnings.push(`เช็ครายการไม่ต้องส่งไม่ได้ — หยุด: ${skipR.error.message}`); break; }
    if (skipR.data?.length) { res.skipped++; continue; }

    const text = autoMessage(cfg.templates[a.kind], a);   // ข้อความที่ระบบส่งเอง มีป้าย (ข้อความอัตโนมัติ) ท้ายเสมอ
    if (!text) { res.failed++; continue; }
    // โหมดทดสอบ: ผู้รับ = ผู้ทดสอบ · จดด้วยรหัส "TEST:..." แยกจากการส่งจริง
    const targets = isTest
      ? [{ to: cfg.test_user_id, logUser: TEST_USER_PREFIX + cfg.test_user_id, name: contacts.get(cfg.test_user_id)?.display_name ?? "ผู้ทดสอบ", text: testWrap(text, a, real.map((c) => c.display_name || "ไม่มีชื่อ").join(", ")) }]
      : real.map((c) => ({ to: c.line_user_id, logUser: c.line_user_id, name: c.display_name, text }));

    for (const t of targets) {
      // หาประวัติของนัดนี้ทั้งแบบปัจจุบันและแบบคู่ (คิวที่ถูกแก้ประเภท ประเมิน↔เคลียร์แบบ หลังส่งไปแล้ว = ไม่ส่งซ้ำ)
      const existing = sameApptKinds(a.kind).map((k) => logByKey.get(logKey(k, a.ref_id, a.date, t.logUser))).find(Boolean);
      const decision = sendDecision(existing, Date.now());
      if (decision === "skip") { res.already++; continue; }
      const dupText = sentText.has(`${t.logUser}|${t.text}`);

      let rowId = "", retryKey = "";
      if (decision === "send-new") {
        const id = crypto.randomUUID();
        const { error } = await sb.from("line_notify_log").insert({
          id, retry_key: id, kind: a.kind, ref_id: a.ref_id, appt_date: a.date, line_user_id: t.logUser, to_name: t.name,
          customer_name: a.customer_name, message: t.text, test_mode: isTest, created_by_name: opts.by,
          ...(dupText ? { status: "SKIPPED", error: "ข้อความเดียวกันส่งถึงไลน์นี้แล้ว (นัดซ้ำวันเดียวกัน)" } : { status: "SENDING" }),
        });
        if (error) { if (error.code === "23505") res.already++; else { res.failed++; res.warnings.push(`จดประวัติไม่ได้: ${error.message}`); } continue; }
        if (dupText) { res.already++; continue; }
        rowId = id; retryKey = id;
      } else {
        if (dupText) { res.already++; continue; }
        // จองแถวเดิมแบบ "ใครเปลี่ยนได้ก่อนได้ส่ง" (สองตัวรันพร้อมกันจะมีตัวเดียวที่ผ่าน)
        //   ไม่รู้ผลรอบก่อน = ใช้กุญแจกันซ้ำเดิม (ไลน์ไม่ส่งซ้ำให้) · ไลน์ปฏิเสธรอบก่อน (4xx) = กุญแจใหม่ แล้วจดกุญแจใหม่ลงแถว
        retryKey = decision === "retry-same" ? (existing!.retry_key || existing!.id) : crypto.randomUUID();
        let q = sb.from("line_notify_log").update({ status: "SENDING", error: null, created_at: new Date().toISOString(), message: t.text, to_name: t.name, retry_key: retryKey })
          .eq("id", existing!.id).eq("status", existing!.status);
        if (existing!.created_at) q = q.eq("created_at", existing!.created_at);
        const { data, error } = await q.select("id");
        if (error || !data?.length) { res.already++; continue; }
        rowId = existing!.id;
      }

      const p = await pushText(at.token, t.to, t.text, retryKey);
      await sb.from("line_notify_log").update(
        p.ok ? { status: "SENT", http_status: p.status, error: null, sent_at: new Date().toISOString() }
             : { status: "FAILED", http_status: p.status, error: p.error },
      ).eq("id", rowId);
      if (p.ok) { res.sent++; sentText.add(`${t.logUser}|${t.text}`); continue; }
      res.failed++;
      if (p.status === 429 || p.status === 401) {
        stop = true;
        if (p.status === 401) dropAccessToken();
        if (p.status === 429) res.quotaHit = true;
        res.warnings.push(p.error);
        break;
      }
    }
  }
  return res;
}

/** ส่งข้อความตัวอย่างเข้าไลน์ผู้ทดสอบ (ไม่เกี่ยวกับนัดจริง) */
export async function sendSample(kind: Appt["kind"], by: string): Promise<PushResult & { to: string }> {
  const sb = svc();
  const [cfg, creds] = await Promise.all([getNotifyConfig(sb), getLineCreds(sb)]);
  if (!hasSendCreds(creds)) return { ok: false, status: 0, error: "ยังไม่ได้ใส่ค่าเชื่อมต่อไลน์", to: "" };
  if (!cfg.test_user_id) return { ok: false, status: 0, error: "ยังไม่ได้เลือกไลน์ผู้ทดสอบ", to: "" };
  const at = await getAccessToken(creds);
  if (!at.token) return { ok: false, status: 0, error: at.error || "ต่อไลน์ไม่ได้", to: "" };
  const date = addDays(thaiToday(), 1);
  const text = "[ตัวอย่าง] ข้อความที่ลูกค้าจะได้รับ\n──────────\n" + autoMessage(cfg.templates[kind], { date, time: kind === "INSTALL" ? "" : "10:00", customer_name: "คุณตัวอย่าง" });
  const id = crypto.randomUUID();
  const p = await pushText(at.token, cfg.test_user_id, text, id);
  if (p.status === 401) dropAccessToken();
  const c = (await loadContacts(sb, [cfg.test_user_id])).get(cfg.test_user_id);
  await sb.from("line_notify_log").insert({
    id, retry_key: id, kind: "TEST", ref_id: id, appt_date: date, line_user_id: TEST_USER_PREFIX + cfg.test_user_id, to_name: c?.display_name ?? "", customer_name: "ข้อความตัวอย่าง",
    message: text, status: p.ok ? "SENT" : "FAILED", http_status: p.status, error: p.ok ? null : p.error, test_mode: true, created_by_name: by,
    sent_at: p.ok ? new Date().toISOString() : null,
  });
  return { ...p, to: c?.display_name ?? "" };
}
