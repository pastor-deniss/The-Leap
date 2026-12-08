import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AdminSection } from "@/lib/admin-sections";

// Significant changes need a Lead admin's approval. A Lead admin's own
// change goes straight through; anyone else's becomes a pending request in
// admin_change_requests (migration 0042), which a Lead admin approves or
// declines on the Approvals tab. Keep the kinds in step with that table.

export const APPROVAL_KINDS = {
  delete_journey: { section: "journeys", table: "journeys", labelColumn: "title" },
  publish_journey: { section: "journeys", table: "journeys", labelColumn: "title" },
  unpublish_journey: { section: "journeys", table: "journeys", labelColumn: "title" },
  delete_devotion: { section: "devotions", table: "devotions", labelColumn: "title" },
  publish_devotion: { section: "devotions", table: "devotions", labelColumn: "title" },
  edit_live_announcement: { section: "prayer", table: "prayer_movements", labelColumn: "title" },
  activate_announcement: { section: "prayer", table: "prayer_movements", labelColumn: "title" },
  delete_announcement: { section: "prayer", table: "prayer_movements", labelColumn: "title" },
  publish_book: { section: "books", table: "books", labelColumn: "title" },
  unpublish_book: { section: "books", table: "books", labelColumn: "title" },
  book_price: { section: "books", table: "books", labelColumn: "title" },
  delete_church: { section: "churches", table: "churches", labelColumn: "name" },
  delete_opportunity: {
    section: "opportunities",
    table: "service_opportunities",
    labelColumn: "title",
  },
} as const satisfies Record<
  string,
  { section: AdminSection; table: string; labelColumn: string }
>;

export type ApprovalKind = keyof typeof APPROVAL_KINDS;

export type ApprovalPayload = {
  days?: number;
  price_usd?: string;
  publish_date?: string | null;
  announcement?: Record<string, unknown>;
};

/**
 * Call right after the section check in a significant admin action. For a
 * Lead admin it returns and the action carries on. For anyone else it
 * records a pending request and redirects back to their tab
 * with a "sent for approval" notice, so the action never runs.
 */
export async function requireLeadOrRequestApproval(
  supabase: SupabaseClient,
  isLead: boolean,
  kind: ApprovalKind,
  targetId: string,
  payload: ApprovalPayload = {},
) {
  if (isLead) return;

  const { section, table, labelColumn } = APPROVAL_KINDS[kind];

  const { data: target } = await supabase
    .from(table)
    .select(labelColumn)
    .eq("id", targetId)
    .maybeSingle<Record<string, string | null>>();

  const { error } = await supabase.from("admin_change_requests").insert({
    kind,
    target_id: targetId,
    target_label: target?.[labelColumn] ?? null,
    payload,
  });

  // 23505: the same change is already waiting for approval — leave it.
  if (error && error.code !== "23505") {
    console.error("Failed to request approval", error);
    redirect(`/admin?tab=${section}&notice=approval_failed`);
  }

  revalidatePath("/admin");
  redirect(`/admin?tab=${section}&notice=approval_requested`);
}
