import { DefaultTemplate } from "@payloadcms/next/templates";
import { Gutter, SetStepNav } from "@payloadcms/ui";
import { redirect } from "next/navigation";
import type { AdminViewServerProps } from "payload";
import type { ReactNode } from "react";

interface Head {
  title: string;
  intro?: ReactNode;
  /** Buttons shown beside the title. */
  actions?: ReactNode;
}

/** The frame for one of the gym's own screens: Payload's navigation around it and a title above it. */
export function AdminPage({ view, children, ...head }: Head & { view: AdminViewServerProps; children: ReactNode }) {
  const { initPageResult, params, searchParams } = view;
  const { req, permissions, visibleEntities, locale } = initPageResult;
  if (!req.user) redirect("/admin/login");

  return (
    <DefaultTemplate
      i18n={req.i18n}
      locale={locale}
      params={params}
      payload={req.payload}
      permissions={permissions}
      req={req}
      searchParams={searchParams}
      user={req.user}
      visibleEntities={visibleEntities}
    >
      <Gutter className="gym-page">
        <SetStepNav nav={[{ label: head.title }]} />
        <PageHead {...head} />
        {children}
      </Gutter>
    </DefaultTemplate>
  );
}

export function PageHead({ title, intro, actions }: Head) {
  return (
    <header className="gym-page__head">
      <div>
        <h1 className="gym-title">{title}</h1>
        {intro ? <p className="gym-intro">{intro}</p> : null}
      </div>
      {actions ? <div className="gym-row gym-no-print">{actions}</div> : null}
    </header>
  );
}
