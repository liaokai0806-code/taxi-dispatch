import { type DriverDocKind, type DriverDocument } from "@/lib/fleets";
import { getSupabase } from "@/lib/supabase";

export const DRIVER_FILES_BUCKET = "driver-documents";

export async function uploadDriverFile(fleetCode: string, driverKey: string, kind: DriverDocKind, file: File): Promise<DriverDocument> {
  if (!file.type.startsWith("image/") && file.type !== "application/pdf") {
    throw new Error("證件請上傳照片或 PDF。");
  }
  if (file.size > 5 * 1024 * 1024) throw new Error("單張證件請小於 5MB。");

  const safeName = file.name.replace(/[^\w.\-]+/g, "_").slice(-48) || "file";
  const folder = driverKey.replace(/[^\w\-]+/g, "_").slice(0, 48) || "driver";
  const path = `${fleetCode}/${folder}/${kind}/${Date.now()}-${safeName}`;
  const { error } = await getSupabase().storage.from(DRIVER_FILES_BUCKET).upload(path, file, {
    contentType: file.type || "application/octet-stream",
    upsert: false,
  });
  if (error) {
    const missing = /bucket/i.test(error.message);
    throw new Error(missing ? "還沒建立 Storage bucket「driver-documents」，請先執行 SQL。" : error.message);
  }
  return { kind, path, uploadedAt: new Date().toISOString(), fileName: file.name };
}

export function driverFileUrl(path: string) {
  return getSupabase().storage.from(DRIVER_FILES_BUCKET).getPublicUrl(path).data.publicUrl;
}
