"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { GearIcon, ListIcon, PillIcon, TodayIcon } from "./Icons";

const HIDDEN = ["/sign-in", "/welcome"];

type Labels = { today: string; history: string; medicines: string; settings: string };

export function Footer({ labels }: { labels: Labels }) {
  const path = usePathname();
  if (HIDDEN.includes(path)) return null;
  const items = [
    { href: "/", label: labels.today, Icon: TodayIcon, active: path === "/" },
    { href: "/history", label: labels.history, Icon: ListIcon, active: path === "/history" },
    {
      href: "/medicines",
      label: labels.medicines,
      Icon: PillIcon,
      active: path === "/medicines" || path === "/add" || path.startsWith("/edit"),
    },
    { href: "/settings", label: labels.settings, Icon: GearIcon, active: path === "/settings" },
  ];
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-20 border-t border-ink/12 bg-bg pb-[env(safe-area-inset-bottom)]"
      style={{ viewTransitionName: "tabbar" }}
      aria-label="Main"
    >
      <ul className="mx-auto flex max-w-[720px]">
        {items.map(({ href, label, Icon, active }) => (
          <li key={href} className="flex-1">
            <Link
              href={href}
              aria-label={label}
              aria-current={active ? "page" : undefined}
              className={`flex flex-col items-center gap-1 px-1 py-3 text-xs font-semibold transition-colors duration-200 ${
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
