import type { Metadata } from "next";
import { Suspense } from "react";
import { BookingApp } from "@/components/booking-app";
import { DEFAULT_FLEET_CODE } from "@/lib/fleets";
import { Loading } from "@/components/ui";

export const metadata: Metadata = { title: "乘客叫車" };

export default function BookPage() {
  return (
    <Suspense fallback={<Loading label="正在開啟叫車頁…" />}>
      <BookingApp defaultFleetCode={DEFAULT_FLEET_CODE} />
    </Suspense>
  );
}
