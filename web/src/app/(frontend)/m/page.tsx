import type { Metadata } from "next";
import { MemberApp } from "./member-app";

export const metadata: Metadata = { title: "Member app" };

export default function Page() {
  return <MemberApp />;
}
