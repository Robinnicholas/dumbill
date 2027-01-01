"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { resetDemo } from "@/lib/store";
import { toast } from "./toast";

const PLACES = [
  { href: "/", name: "Website" },
  { href: "/desk", name: "Front desk" },
  { href: "/m", name: "Member phone" },
];

/** Only for the pitch. Each of these becomes its own address in the real product. */
export function DemoBar() {
  const path = usePathname();
  return (
    <nav
      aria-label="Demo"
      className="flex flex-wrap items-center gap-x-1 bg-floor px-3 text-[13px] text-white/75 sm:px-5"
    >
      <span className="mr-2 hidden sm:inline">Demo, made-up data</span>
      {PLACES.map((p) => {
        const here = p.href === "/" ? path === "/" : path.startsWith(p.href);
        return (
          <Link
            key={p.href}
            href={p.href}
            aria-current={here ? "page" : undefined}
            className={`flex min-h-10 items-center border-b-2 px-2 font-semibold hover:text-white ${
              here ? "border-white text-white" : "border-transparent"
            }`}
          >
            {p.name}
          </Link>
        );
      })}
      <button
        type="button"
        className="ml-auto min-h-10 px-2 hover:text-white"
        onClick={() => {
          resetDemo();
          toast("Demo data reset", false);
        }}
      >
        Reset
      </button>
    </nav>
  );
}
