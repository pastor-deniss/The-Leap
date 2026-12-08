"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireLeadAdmin } from "@/lib/supabase/authorize";
import type { ApprovalKind, ApprovalPayload } from "@/lib/admin-approvals";
import {
  activateAnnouncement,
  applyApprovedAnnouncementEdit,
  applyApprovedDevotionDate,
  deleteAnnouncement,
  deleteChurch,
  deleteDevotion,
  deleteServiceOpportunity,
  publishBook,
  unpublishBook,
  updateBookPrice,
} from "./actions";
import { deleteJourney, publishJourney, unpublishJourney } from "./journeys-actions";

// The Approvals tab. Approving runs the same admin action the requester
// tried — as the Lead admin, so it goes straight through — then marks the
// request approved. If the action stops (e.g. a journey still has days
// without content) the request stays pending.

const APPROVALS_TAB = "/admin?tab=approvals";

function formWith(fields: Record<string, string>) {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return formData;
}

async function runChange(kind: ApprovalKind, id: string, payload: ApprovalPayload) {
  switch (kind) {
    case "delete_journey":
      return deleteJourney(id);
    case "publish_journey":
      return publishJourney(id);
    case "unpublish_journey":
      return unpublishJourney(id);
    case "delete_devotion":
      return deleteDevotion(id);
    case "publish_devotion":
      return applyApprovedDevotionDate(id, payload.publish_date ?? null);
    case "edit_live_announcement":
      return applyApprovedAnnouncementEdit(id, payload.announcement ?? {});
    case "activate_announcement":
      return activateAnnouncement(id, formWith({ days: String(payload.days ?? 7) }));
    case "delete_announcement":
      return deleteAnnouncement(id);
    case "publish_book":
      return publishBook(id);
    case "unpublish_book":
      return unpublishBook(id);
    case "book_price":
      return updateBookPrice(id, formWith({ price_usd: payload.price_usd ?? "" }));
    case "delete_church":
      return deleteChurch(id);
    case "delete_opportunity":
      return deleteServiceOpportunity(id);
  }
}

async function decide(requestId: string, status: "approved" | "declined") {
  const { supabase, user } = await requireLeadAdmin();

  const { error } = await supabase
    .from("admin_change_requests")
    .update({ status, decided_by: user.id, decided_at: new Date().toISOString() })
    .eq("id", requestId)
    .eq("status", "pending");

  if (error) {
    console.error(`Failed to mark change request ${status}`, error);
  }
}

export async function approveChange(requestId: string) {
  const { supabase } = await requireLeadAdmin();

  const { data: request } = await supabase
    .from("admin_change_requests")
    .select("kind, target_id, payload")
    .eq("id", requestId)
    .eq("status", "pending")
    .maybeSingle<{ kind: ApprovalKind; target_id: string; payload: ApprovalPayload }>();

  if (request) {
    await runChange(request.kind, request.target_id, request.payload ?? {});
    await decide(requestId, "approved");
  }

  revalidatePath("/admin");
  redirect(APPROVALS_TAB);
}

export async function declineChange(requestId: string) {
  await decide(requestId, "declined");
  revalidatePath("/admin");
  redirect(APPROVALS_TAB);
}
