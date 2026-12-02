"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { GearIcon, ListIcon, PillIcon } from "./Icons";

const HIDDEN = ["/sign-in", "/welcome"];

export function Footer({ labels }: { labels: { today: string; history: string; settings: string } }) {
  const path = usePathname();
  if (HIDDEN.includes(path)) return null;
  const items = [
    { href: "/", label: labels.today, Icon: PillIcon, active: path === "/" || path === "/add" || path.startsWith("/edit") },
    { href: "/history", label: labels.history, Icon: ListIcon, active: path === "/history" },
    { href: "/settings", label: labels.settings, Icon: GearIcon, active: path === "/settings" },
  ];
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-20 border-t border-ink/12 bg-bg pb-[env(safe-area-inset-bottom)]"
      aria-label="Main"
    >
      <ul className="mx-auto flex max-w-[720px] justify-around">
        {items.map(({ href, label, Icon, active }) => (
          <li key={href}>
            <Link
              href={href}
              aria-label={label}
              aria-current={active ? "page" : undefined}
              className={`flex flex-col items-center gap-1 px-6 py-3 text-[11px] font-semibold ${
                active ? "text-ink" : "text-ink/35"
              }`}
            >
              <Icon />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
