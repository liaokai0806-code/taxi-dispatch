import type { Metadata } from "next";
import { Suspense } from "react";
import { DriverApp } from "@/components/driver-app";
import { Loading } from "@/components/ui";

export const metadata: Metadata = { title: "司機即時派遣" };

export default function DriverPage() {
  return (
    <Suspense fallback={<Loading label="正在開啟派遣面板…" />}>
      <DriverApp />
    </Suspense>
  );
}
