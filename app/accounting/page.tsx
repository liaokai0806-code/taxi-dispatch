import type { Metadata } from "next";
import { Suspense } from "react";
import { AccountingApp } from "@/components/accounting-app";
import { Loading } from "@/components/ui";

export const metadata: Metadata = { title: "自動對帳與抽成報表" };

export default function AccountingPage() {
  return (
    <Suspense fallback={<Loading label="正在開啟對帳報表…" />}>
      <AccountingApp />
    </Suspense>
  );
}
