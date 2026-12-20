"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

const LINKS = [
  { href: "/", label: "客戶端" },
  { href: "/driver", label: "司機端" },
  { href: "/admin", label: "中控台" },
] as const;

export function RoleSwitch({ compact }: { compact?: boolean }) {
  const pathname = usePathname();
  const fleet = useSearchParams().get("fleet");

  return (
    <nav aria-label="切換頁面" className="grid grid-cols-3 gap-1 rounded-2xl bg-white/10 p-1">
      {LINKS.map((link) => {
        const active = link.href === "/" ? pathname === "/" || pathname === "/book" : pathname === link.href;
        const href = fleet ? `${link.href}?fleet=${encodeURIComponent(fleet)}` : link.href;
        return (
          <Link
            key={link.href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`whitespace-nowrap rounded-xl px-2 text-center font-semibold ${compact ? "py-1 text-xs" : "py-2 text-sm"} ${
              active ? "bg-amber-400 text-zinc-950" : "text-white hover:bg-white/10"
            }`}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
