import type { Metadata } from "next";
import { Suspense } from "react";
import { TenantsApp } from "@/components/tenants-app";
import { Loading } from "@/components/ui";

export const metadata: Metadata = { title: "多租戶車行管理" };

export default function TenantsPage() {
  return (
    <Suspense fallback={<Loading label="正在載入車行設定…" />}>
      <TenantsApp />
    </Suspense>
  );
}
