import { cache } from "react";
import { redirect } from "next/navigation";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { createClient } from "./server";
import {
  allowedAdminSections,
  canUseAdminSection,
  isLeadAdmin,
  type AdminSection,
} from "@/lib/admin-sections";

/**
 * A page's root layout and the page itself each need the current user, and
 * layout can't pass data down into the page it wraps — so without dedup
 * every request paid for auth.getUser()'s network round trip (a real call to
 * Supabase Auth, not a local JWT decode) two or three times over. `cache()`
 * makes every caller within one request share the same in-flight call.
 *
 * A network blip or refresh-token race is retried once rather than treated
 * as "signed out" — requireUser() redirects to /sign-in on a null user, and
 * a transient failure shouldn't cost a real session its sign-in.
 */
export const getAuthedUser = cache(async () => {
  const supabase = await createClient();

  let { data, error } = await supabase.auth.getUser();

  if (error && isAuthRetryableFetchError(error)) {
    ({ data, error } = await supabase.auth.getUser());
  }

  return { supabase, user: data.user };
});

/**
 * Same dedup, for the profile row that authorization checks (role,
 * is_banned) live on — layout's admin-nav check and a page's own
 * requireActiveUser/requireAdmin call used to each run their own separate
 * query for the same row.
 */
export const getProfile = cache(async (userId: string) => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select("role, is_banned, preferred_language, is_lead_admin, admin_sections")
    .eq("id", userId)
    .maybeSingle();

  return data;
});

export async function requireUser() {
  const { supabase, user } = await getAuthedUser();

  if (!user) {
    redirect("/sign-in");
  }

  return { supabase, user };
}

/**
 * Like requireUser, but also fails closed on a banned (or unverifiable)
 * profile — for actions that create content (ticket 08: "a banned user
 * can't create posts, comments, prayer requests, or reactions").
 */
export async function requireActiveUser(redirectTo: string) {
  const { supabase, user } = await requireUser();

  const profile = await getProfile(user.id);

  if (!profile || profile.is_banned) {
    redirect(redirectTo);
  }

  return { supabase, user };
}

/**
 * Like requireUser, but also redirects a non-admin away — for the /admin
 * page and every action it exposes, so both enforce the same rule.
 */
export async function requireAdmin(redirectTo = "/") {
  const { supabase, user } = await requireUser();

  const profile = await getProfile(user.id);

  if (!profile || profile.role !== "admin" || profile.is_banned) {
    redirect(redirectTo);
  }

  return {
    supabase,
    user,
    isLead: isLeadAdmin(profile),
    sections: allowedAdminSections(profile),
  };
}

/**
 * Like requireAdmin, but the admin's mandate must include `section` (or,
 * given several, any one of them). Lead admins have every section. Every
 * admin action names the section it belongs to, so an admin can't use a
 * section they weren't given by calling its action directly.
 */
export async function requireAdminSection(
  section: AdminSection | readonly AdminSection[],
  redirectTo = "/admin",
) {
  const { supabase, user } = await requireUser();

  const profile = await getProfile(user.id);

  if (!canUseAdminSection(profile, section)) {
    redirect(redirectTo);
  }

  return { supabase, user, isLead: isLeadAdmin(profile) };
}

/** For the Admins tab: granting and removing admin mandates. */
export async function requireLeadAdmin(redirectTo = "/admin") {
  const { supabase, user } = await requireUser();

  const profile = await getProfile(user.id);

  if (!isLeadAdmin(profile)) {
    redirect(redirectTo);
  }

  return { supabase, user };
}

export function isPdTeamRole(role: string | null | undefined): boolean {
  return role === "pastor" || role === "admin";
}

/**
 * For the Ask PD inbox and its actions: Pastor Deniss and the PD team
 * (role 'pastor' or 'admin') only.
 */
export async function requirePdTeam(redirectTo = "/") {
  const { supabase, user } = await requireUser();

  const profile = await getProfile(user.id);

  if (!profile || profile.is_banned || !isPdTeamRole(profile.role)) {
    redirect(redirectTo);
  }

  return { supabase, user };
}
