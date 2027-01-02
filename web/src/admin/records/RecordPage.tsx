import { Gutter, SetStepNav } from "@payloadcms/ui";
import type { ReactNode } from "react";
import { PageHead } from "../ui/Page.tsx";

interface Props {
  /** The list this record is in. */
  list: { label: string; href: string };
  title: string;
  /** What the breadcrumb calls it, when the title is long. */
  short?: string;
  intro?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}

/** The page of a record that nobody edits: its facts to read, in place of Payload's greyed-out form. */
export function RecordPage({ list, title, short = title, intro, actions, children }: Props) {
  return (
    <Gutter className="gym-page">
      <SetStepNav nav={[{ label: list.label, url: list.href }, { label: short }]} />
      <PageHead title={title} intro={intro} actions={actions} />
      {children}
    </Gutter>
  );
}
