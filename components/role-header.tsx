import { CarTaxiFront } from "lucide-react";
import type { ReactNode } from "react";
import { RoleSwitch } from "@/components/role-switch";
import type { Fleet } from "@/lib/fleets";

export function RoleHeader({
  fleet,
  title,
  actions,
}: {
  fleet: Fleet;
  title: string;
  actions?: ReactNode;
}) {
  return (
    <header className="bg-[#1c1915] text-white">
      <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-4">
        <span className="grid size-10 place-items-center rounded-xl" style={{ backgroundColor: fleet.brandColor }}>
          <CarTaxiFront className="size-5 text-zinc-950" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs text-amber-300">{fleet.name}</p>
          <h1 className="truncate text-xl font-semibold">{title}</h1>
        </div>
        {actions}
      </div>
      <div className="mx-auto max-w-3xl px-4 pb-4">
        <RoleSwitch />
      </div>
    </header>
  );
}
