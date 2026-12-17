import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminApp } from "@/components/admin-app";
import { Loading } from "@/components/ui";

export const metadata: Metadata = { title: "車行總控台" };

export default function AdminPage() {
  return (
    <Suspense fallback={<Loading label="正在開啟總控台…" />}>
      <AdminApp />
    </Suspense>
  );
}
