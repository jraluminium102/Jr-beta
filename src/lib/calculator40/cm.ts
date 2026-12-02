// cm.ts — แปลงหน่วยระหว่าง "ค่าที่เก็บ (เมตร)" กับ "ที่กรอก/โชว์บนจอ (ซม.)" · pure ไม่มี React
//   เจ้าของ 2 ธ.ค.69: หน้าคิดราคาให้กรอก ซม. ทุกช่อง — หลายช่องเก็บเป็นเมตรมาตลอด (สูตร + ใบเสนอเก่าจำเป็นเมตร)
//   จึงไม่เปลี่ยนค่าที่เก็บ แปลงเฉพาะหน้าจอ (ดู src/components/calculator40/CmInput.tsx)

/** เมตร → ซม. (ทศนิยม 1 ตำแหน่ง · กันเศษลอย 0.6×100 = 60.00000000000001) */
export const mToCm = (m: unknown): number => Math.round((Number(m) || 0) * 1000) / 10;
/** ซม. → เมตร (เก็บ 4 ตำแหน่ง = ละเอียดถึง 0.1 มม. · ไม่ติดลบ) */
export const cmToM = (cm: unknown): number => Math.max(0, Math.round((Number(cm) || 0) * 100) / 10000);
/** ข้อความ ซม. จากค่าเมตร (ไว้ใส่ placeholder / คำอธิบาย) */
export const cmText = (m: unknown): string => mToCm(m).toLocaleString("th-TH", { maximumFractionDigits: 1 });
