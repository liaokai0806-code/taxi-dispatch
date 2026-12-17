"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CarTaxiFront, LayoutDashboard, Navigation, Receipt, Store, Smartphone, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import { withFleet, type Fleet } from "@/lib/fleets";

const NAV = [
  { href: "/driver", label: "司機派遣", icon: Navigation },
  { href: "/admin", label: "總控台", icon: LayoutDashboard },
  { href: "/accounting", label: "對帳報表", icon: Receipt },
  { href: "/tenants", label: "車行管理", icon: Store },
  { href: "/book", label: "乘客叫車", icon: Smartphone },
  { href: "/pricing", label: "SaaS 方案", icon: Sparkles },
];

export function OpsShell({
  fleet,
  unknownCode,
  title,
  actions,
  children,
}: {
  fleet: Fleet;
  unknownCode: string | null;
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const pathname = usePathname();

  return (
    <div className="min-h-screen bg-[#f4f1ea]">
      <header className="sticky top-0 z-20 border-b border-black/10 bg-[#1c1915] text-white">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 pt-3">
          <span className="grid size-9 place-items-center rounded-xl" style={{ backgroundColor: fleet.brandColor }}>
            <CarTaxiFront className="size-5 text-zinc-950" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] tracking-[0.2em] text-amber-300">{fleet.name} · {fleet.city}</p>
            <h1 className="truncate text-lg font-semibold">{title}</h1>
          </div>
          <div className="flex shrink-0 items-center gap-2">{actions}</div>
        </div>
        <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-3 pt-2 pb-2">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = pathname === href;
            return (
              <Link
                key={href}
                href={withFleet(href, fleet.code)}
                className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm transition ${
                  active ? "bg-amber-400 font-semibold text-zinc-950" : "text-zinc-300 hover:bg-white/10"
                }`}
              >
                <Icon className="size-4" />
                {label}
              </Link>
            );
          })}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6">
        {unknownCode ? (
          <p className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            找不到車行代碼「{unknownCode}」，已改為載入 {fleet.name}。
          </p>
        ) : null}
        {children}
      </main>
    </div>
  );
}
