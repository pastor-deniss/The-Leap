"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isAdminSection } from "@/lib/admin-sections";
import { requireLeadAdmin } from "@/lib/supabase/authorize";

// The Admins tab: Lead admins grant, change and remove admin mandates.
// set_admin_access() re-checks everything in the database (Lead admin
// only, known sections, never the last Lead admin).

const ADMINS_TAB = "/admin?tab=admins";

function sectionsFrom(formData: FormData) {
  return formData.getAll("sections").filter(isAdminSection);
}

async function setAdminAccess(
  userId: string,
  isAdmin: boolean,
  isLead: boolean,
  sections: string[],
) {
  const { supabase } = await requireLeadAdmin();

  const { error } = await supabase.rpc("set_admin_access", {
    p_user_id: userId,
    p_is_admin: isAdmin,
    p_is_lead: isLead,
    p_sections: sections,
  });

  revalidatePath("/", "layout");

  if (error) {
    console.error("Failed to update admin access", error);
    redirect(
      `${ADMINS_TAB}&error=${error.message.includes("lead admin") ? "last_lead" : "failed"}`,
    );
  }
}

/** Makes the person with this sign-up email an admin. */
export async function addAdmin(formData: FormData) {
  const { supabase } = await requireLeadAdmin();

  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const isLead = formData.get("is_lead") === "on";

  const { data: match } = await supabase
    .from("profile_emails")
    .select("id")
    .eq("email", email)
    .maybeSingle();

  if (!email || !match) {
    redirect(`${ADMINS_TAB}&error=not_found`);
  }

  await setAdminAccess(match.id, true, isLead, sectionsFrom(formData));
  redirect(ADMINS_TAB);
}

export async function updateAdminMandate(userId: string, formData: FormData) {
  await setAdminAccess(
    userId,
    true,
    formData.get("is_lead") === "on",
    sectionsFrom(formData),
  );
  redirect(ADMINS_TAB);
}

export async function removeAdmin(userId: string) {
  await setAdminAccess(userId, false, false, []);
  redirect(ADMINS_TAB);
}
