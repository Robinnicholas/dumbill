"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/admin", label: "Dashboard" },
  { href: "/admin/follow-ups", label: "Follow-ups" },
  { href: "/admin/lead-board", label: "Lead board" },
  { href: "/admin/check-in", label: "Check-in" },
];

function Links({ className }: { className: string }) {
  const pathname = usePathname();
  return (
    <nav className={className} aria-label="Gym screens">
      {LINKS.map((link) => (
        <Link key={link.href} href={link.href} aria-current={pathname === link.href ? "page" : undefined}>
          {link.label}
        </Link>
      ))}
    </nav>
  );
}

/** The gym's own screens, above Payload's list of collections in the side menu. */
export function NavLinks() {
  return <Links className="gym-nav" />;
}

/** The same four screens across the top bar, where they stay in view while the side menu is closed. */
export function HeaderLinks() {
  return <Links className="gym-topnav" />;
}
