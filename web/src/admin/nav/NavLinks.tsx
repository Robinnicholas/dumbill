"use client";

import { Link, NavGroup } from "@payloadcms/ui";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/admin/follow-ups", label: "Follow-ups" },
  { href: "/admin/check-in", label: "Check-in" },
];

/** The gym's own screens, above the lists in the side menu and with the look of Payload's own links. */
export function NavLinks() {
  const pathname = usePathname();
  return (
    <NavGroup label="Today">
      {LINKS.map(({ href, label }) => {
        const here = pathname === href;
        return (
          <Link key={href} className="nav__link" href={href} prefetch={false} aria-current={here ? "page" : undefined}>
            {here ? <div className="nav__link-indicator" /> : null}
            <span className="nav__link-label">{label}</span>
          </Link>
        );
      })}
    </NavGroup>
  );
}
