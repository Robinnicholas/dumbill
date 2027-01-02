import { DeskNav } from "@/components/desk-nav";

export default function DeskLayout({ children }: LayoutProps<"/desk">) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 gap-10 px-4 pt-6 pb-28 sm:px-6 md:pt-10 md:pb-12">
      <DeskNav />
      <main className="min-w-0 flex-1">{children}</main>
    </div>
  );
}
