import type { Metadata } from "next";
import { Profile } from "./profile";

export const metadata: Metadata = { title: "Member" };

export default async function Page({ params }: PageProps<"/desk/members/[id]">) {
  const { id } = await params;
  return <Profile id={id} />;
}
