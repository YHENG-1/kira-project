// The entity menu as the books' sidebar opens it: the entities of the business's organization (with their checklist
// counts, read when the menu opens), the person, and Sign Out.
import React, { useEffect, useState } from "react";
import type { LegalEntityInfo, CurrentUser, OrganizationInfo } from "../components/AuthGate";
import { EntityMenu } from "./EntityMenu";
import { readOrganization, type OrgEntity } from "./orgApi";

export const LegalEntityMenu: React.FC<{
  legalEntity?: LegalEntityInfo;
  legalEntities: LegalEntityInfo[];
  organizations: OrganizationInfo[];
  user: CurrentUser;
  onClose: () => void;
  onSignOut: () => void;
}> = ({ legalEntity, legalEntities, organizations, user, onClose, onSignOut }) => {
  const org = organizations.find((o) => o.slug === legalEntity?.organization) || null;
  const [details, setDetails] = useState<OrgEntity[] | null>(null);
  useEffect(() => {
    if (!org) return;
    readOrganization(org.slug).then((d) => setDetails(d.entities), () => setDetails(null));
  }, [org?.slug]);
  const mine = legalEntities.filter((b) => !org || b.organization === org.slug);
  const entities = mine.map((b) => {
    const d = details?.find((e) => e.slug === b.slug);
    return { slug: b.slug, name: b.name, icon: d?.icon, checklist: d?.checklist };
  });
  return (
    <EntityMenu
      org={org ? { slug: org.slug, name: org.name, icon: org.icon } : null}
      organizations={organizations}
      entities={entities}
      current={legalEntity?.slug}
      user={{ name: user.name, email: user.email }}
      onClose={onClose}
      onSignOut={onSignOut}
    />
  );
};
