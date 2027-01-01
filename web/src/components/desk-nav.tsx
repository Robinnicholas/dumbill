"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { gym } from "@/config/gym";

const ICONS = {
  today: "M4 6h12M4 10h12M4 14h7",
  enquiries: "M4 4h12v9H9l-4 3v-3H4z",
  checkin: "M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4M6 10h8",
  members: "M10 10a3 3 0 100-6 3 3 0 000 6zM4 17c.6-3.2 3-5 6-5s5.400 1.800 6 5",
};

const LINKS = [
  { href: "/desk", name: "Today", icon: ICONS.today },
  { href: "/desk/enquiries", name: "Enquiries", icon: ICONS.enquiries },
  { href: "/desk/checkin", name: "Check in", icon: ICONS.checkin },
  { href: "/desk/members", name: "Members", icon: ICONS.members },
];

export function DeskNav() {
  const path = usePathname();
  return (
    <nav
      aria-label="Front desk"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-sheet pb-[env(safe-area-inset-bottom)] md:static md:w-52 md:shrink-0 md:border-0 md:bg-transparent md:pb-0"
    >
      <p className="display mb-5 hidden px-3 text-lg md:block">{gym.short}</p>
      <ul className="grid grid-cols-4 md:block md:space-y-1">
        {LINKS.map((l) => {
          const here = l.href === "/desk" ? path === l.href : path.startsWith(l.href);
          return (
            <li key={l.href}>
              <Link
                href={l.href}
                aria-current={here ? "page" : undefined}
                className={`flex min-h-15 flex-col items-center justify-center gap-1 text-xs font-semibold md:min-h-11 md:flex-row md:justify-start md:gap-3 md:rounded-lg md:px-3 md:text-[15px] ${
                  here ? "text-ink md:bg-ink md:text-white" : "text-steel hover:text-ink"
                }`}
              >
                <svg
                  viewBox="0 0 20 20"
                  className="size-5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={here ? 2.2 : 1.7}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden
                >
                  <path d={l.icon} />
                </svg>
                {l.name}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
