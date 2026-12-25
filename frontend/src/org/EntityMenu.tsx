// Kira entity menu (the sidebar's top button): a 246px white card at
// the sidebar's top-left holding the organization picker, "View All Entities", the organization's entities (the one
// open highlighted, each with its checklist count), the signed-in person, My Dashboard / Send Feedback, and Sign Out.
// Kira has no "Shared with me" or "Security" pages yet, so those two rows aren't shown.
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { colorIconColor } from "../api";
import {
  DSvgAnnouncement04,
  DSvgChevronDownSolid,
  DSvgGrid01Solid,
  DSvgLogOut01,
  DSvgUser01,
} from "../components/KiraPageIcons";
// The menu also opens from the books' sidebar, whose chunk doesn't load OrgApp, so it brings its own styles.
import "./org.css";

export interface MenuOrg {
  slug: string;
  name: string;
  icon?: string;
}
export interface MenuEntity {
  slug: string;
  name: string;
  icon?: string;
  checklist?: number;
}

// Kira' ColorIcon letters: size/2 for an entity's name, (size − 4)/2 for a person, never under 11px (with 1px of
// left padding below 12px), weight 500; the colour comes from the whole name (entity) or email address (person).
const iconFont = (px: number) => ({ fontSize: Math.max(11, px), paddingLeft: Math.max(11, px) >= 12 ? 0 : 1 });

export const EntityAvatar: React.FC<{ name: string; icon?: string; size?: number; className?: string }> = ({ name, icon, size = 24, className = "" }) =>
  icon ? (
    <img className={`org-avatar ${className}`} src={icon} alt="" style={{ width: size, height: size }} />
  ) : (
    <span className={`org-avatar ${className}`} style={{ width: size, height: size, background: colorIconColor(name), ...iconFont(size / 2) }}>
      {(name || "?").charAt(0).toUpperCase()}
    </span>
  );

// `text`: Kira' ColorIcon given only fallbackText (an invite's email, a confirm's preview title) — the colour comes
// from that text and the letter is size/2, as for an entity, instead of a person's (size − 4)/2.
export const PersonAvatar: React.FC<{ name: string; email?: string; size?: number; text?: boolean }> = ({ name, email, size = 24, text }) => (
  <span className="org-person" style={{ width: size, height: size, background: colorIconColor(text ? name : email || name), ...iconFont(text ? size / 2 : (size - 4) / 2) }}>
    {(name || "?").charAt(0).toUpperCase()}
  </span>
);

export const EntityMenu: React.FC<{
  org: MenuOrg | null;
  organizations: MenuOrg[];
  entities: MenuEntity[];
  current?: string;
  user: { name: string; email: string };
  onClose: () => void;
  onSignOut: () => void;
}> = ({ org, organizations, entities, current, user, onClose, onSignOut }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [orgsOpen, setOrgsOpen] = useState(false);
  useEffect(() => {
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest?.("[data-entity-menu-button]") && onClose();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [onClose]);

  return createPortal(
    <div className="org-menu" ref={ref} role="menu" aria-label="Entities">
      <div className="org-menu-top">
        <div className="org-menu-org">
          <button type="button" aria-expanded={orgsOpen} onClick={() => setOrgsOpen((v) => !v)}>
            <span>
              <EntityAvatar name={org?.name || ""} icon={org?.icon} />
              <b>{org?.name || "Organization"}</b>
            </span>
            <DSvgChevronDownSolid size={16} className={orgsOpen ? "up" : ""} />
          </button>
          {orgsOpen && (
            <div className="org-menu-orgs">
              {organizations.map((o) => (
                <a key={o.slug} href={`/organization/@${o.slug}`} className={o.slug === org?.slug ? "on" : ""}>
                  <EntityAvatar name={o.name} icon={o.icon} />
                  <span>{o.name}</span>
                </a>
              ))}
            </div>
          )}
        </div>
      </div>
      {org && (
        <div className="org-menu-all">
          <a href={`/organization/@${org.slug}`}>
            <DSvgGrid01Solid size={24} />
            <span>View All Entities</span>
          </a>
        </div>
      )}
      <div className="org-menu-entities">
        {entities.map((e) => (
          <a key={e.slug} href={`/@${e.slug}/home`} className={e.slug === current ? "selected" : ""}>
            <span>
              <EntityAvatar name={e.name} icon={e.icon} />
              <span className="org-menu-name">{e.name}</span>
            </span>
            {!!e.checklist && <i className="org-menu-count">{e.checklist}</i>}
          </a>
        ))}
      </div>
      <div className="org-menu-section">
        <div className="org-menu-me">
          <PersonAvatar name={user.name} email={user.email} />
          <div>
            <b>{user.name}</b>
            <small>{user.email}</small>
          </div>
        </div>
        <a className="org-menu-row" href="/me">
          <DSvgUser01 size={20} />
          <span>My Dashboard</span>
        </a>
        <a className="org-menu-row" href="mailto:?subject=Kira%20feedback">
          <DSvgAnnouncement04 size={20} />
          <span>Send Feedback</span>
        </a>
      </div>
      <div className="org-menu-section">
        <button type="button" className="org-menu-row" onClick={onSignOut}>
          <DSvgLogOut01 size={20} />
          <span>Sign Out</span>
        </button>
      </div>
    </div>,
    document.body
  );
};
