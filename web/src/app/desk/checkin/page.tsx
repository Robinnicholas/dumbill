import type { Metadata } from "next";
import { CheckinDesk } from "./checkin-desk";

export const metadata: Metadata = { title: "Check in" };

export default function Page() {
  return <CheckinDesk />;
}
