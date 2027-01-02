import { DefaultTemplate } from "@payloadcms/next/templates";
import { Gutter } from "@payloadcms/ui";
import { redirect } from "next/navigation";
import type { AdminViewServerProps } from "payload";
import type { ReactNode } from "react";
import { gymIdOf } from "../../access/gym.ts";
import { loadGymSettings } from "../data.ts";

interface Props {
  view: AdminViewServerProps;
  title: string;
  intro?: ReactNode;
  /** Buttons shown beside the title. */
  actions?: ReactNode;
  /** For a page that names the gym itself, as the receipt does. */
  withoutGym?: boolean;
  children: ReactNode;
}

/** The frame for a custom back-office screen: Payload's navigation around it, the gym's name and a title above it. */
export async function AdminPage({ view, title, intro, actions, withoutGym, children }: Props) {
  const { initPageResult, params, searchParams } = view;
  const { req, permissions, visibleEntities, locale } = initPageResult;
  if (!req.user) redirect("/admin/login");
  const gym = withoutGym ? undefined : (await loadGymSettings(req.payload, gymIdOf(req.user))).name;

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
      viewActions={req.payload.config.admin.components?.actions}
      visibleEntities={visibleEntities}
    >
      <Gutter className="gym-page">
        <PageHead gym={gym} title={title} intro={intro} actions={actions} />
        {children}
      </Gutter>
    </DefaultTemplate>
  );
}

/** `gym` is the name of the gym whose records the page shows, so nobody has to guess. */
export function PageHead({ gym, title, intro, actions }: Pick<Props, "title" | "intro" | "actions"> & { gym?: string }) {
  return (
    <header className="gym-page__head">
      <div>
        {gym ? <p className="gym-page__gym">{gym}</p> : null}
        <h1 className="gym-title">{title}</h1>
        {intro ? <p className="gym-intro">{intro}</p> : null}
      </div>
      {actions ? <div className="gym-row gym-no-print">{actions}</div> : null}
    </header>
  );
}
