import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getClipTeamToken, tokenMatches } from "@/lib/clips-server";
import ClipTeamView from "./ClipTeamView";

/**
 * ลิงก์ทีมตัดคลิป (มือถือ/คอม) — ไม่ต้องล็อกอิน (เจ้าของสั่ง 4 ธ.ค.69)
 *   เบนซ์/เวฟ เลือกชื่อตัวเอง → เห็นงานของตัวเอง กำหนดส่ง จุดที่สั่งแก้ · กด "เริ่มตัด" / วางลิงก์ "ส่งตรวจ"
 *   ผ่าน/สั่งแก้/ลบ = ออฟฟิศเท่านั้น · ข้อมูลดึงผ่าน /api/clip-team/<token>
 */
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "งานตัดคลิป · JR", robots: { index: false, follow: false } };

export default async function ClipTeamPage({ params }: { params: { token: string } }) {
  const expected = await getClipTeamToken();
  if (!tokenMatches(params.token, expected)) notFound();
  return <ClipTeamView token={params.token} />;
}
