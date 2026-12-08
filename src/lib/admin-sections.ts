// Admin mandates: which Admin Console sections an admin may use.
//
// A Lead admin can use every section and is the only one who can make
// someone an admin, choose their sections, or remove them (the "Admins"
// tab). Every other admin uses only the sections a Lead admin ticked for
// them. Keep this list in step with set_admin_access() in migration 0041.

export const ADMIN_SECTIONS = [
  "queue",
  "users",
  "devotions",
  "books",
  "churches",
  "journeys",
  "opportunities",
  "askpd",
  "prayer",
  "translations",
  "reports",
] as const;

export type AdminSection = (typeof ADMIN_SECTIONS)[number];

export function isAdminSection(value: unknown): value is AdminSection {
  return (
    typeof value === "string" &&
    (ADMIN_SECTIONS as readonly string[]).includes(value)
  );
}

export type AdminAccessProfile = {
  role?: string | null;
  is_banned?: boolean | null;
  is_lead_admin?: boolean | null;
  admin_sections?: readonly string[] | null;
};

export function isLeadAdmin(profile: AdminAccessProfile | null | undefined) {
  return (
    !!profile &&
    profile.role === "admin" &&
    !profile.is_banned &&
    !!profile.is_lead_admin
  );
}

/** The sections this person may use, in console order; empty for non-admins. */
export function allowedAdminSections(
  profile: AdminAccessProfile | null | undefined,
): AdminSection[] {
  if (!profile || profile.role !== "admin" || profile.is_banned) return [];
  if (profile.is_lead_admin) return [...ADMIN_SECTIONS];
  const granted = new Set(profile.admin_sections ?? []);
  return ADMIN_SECTIONS.filter((s) => granted.has(s));
}

/**
 * The PD team, who read and answer Ask PD: pastors, plus admins whose
 * mandate includes Ask PD (Lead admins always do).
 */
export function isPdTeamMember(profile: AdminAccessProfile | null | undefined) {
  if (!profile || profile.is_banned) return false;
  return profile.role === "pastor" || canUseAdminSection(profile, "askpd");
}

export function canUseAdminSection(
  profile: AdminAccessProfile | null | undefined,
  section: AdminSection | readonly AdminSection[],
) {
  const allowed = allowedAdminSections(profile);
  const wanted = typeof section === "string" ? [section] : section;
  return wanted.some((s) => allowed.includes(s));
}
