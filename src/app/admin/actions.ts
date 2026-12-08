"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { parsePriceCents } from "@/lib/book-price";
import { requireAdminSection, requireLeadAdmin } from "@/lib/supabase/authorize";
import { requireLeadOrRequestApproval } from "@/lib/admin-approvals";
import { translateInBackground } from "@/lib/localization/auto-translate";
import {
  ANNOUNCEMENT_IMAGE_BUCKET,
  ANNOUNCEMENT_LIVE_LIMIT,
  isAnnouncementKind,
  sanitizeAnnouncementLink,
} from "@/lib/supabase/announcements";

const RESTORED_STATUS_BY_TYPE: Record<string, string> = {
  post: "visible",
  comment: "visible",
  prayer_request: "open",
};

const TABLE_BY_TYPE: Record<string, string> = {
  post: "posts",
  comment: "comments",
  prayer_request: "prayer_requests",
};

export async function resolveReport(
  reportId: string,
  targetType: string,
  targetId: string,
  resolution: "restored" | "removed",
) {
  const { supabase } = await requireAdminSection("queue");

  const table = TABLE_BY_TYPE[targetType];
  const newStatus =
    resolution === "restored" ? RESTORED_STATUS_BY_TYPE[targetType] : "removed";

  if (table && newStatus) {
    const { error: statusError } = await supabase
      .from(table)
      .update({ status: newStatus })
      .eq("id", targetId);

    if (statusError) {
      console.error("Failed to update content status", statusError);
    }
  }

  const { error } = await supabase
    .from("reports")
    .update({ status: "resolved", resolution })
    .eq("id", reportId);

  if (error) {
    console.error("Failed to resolve report", error);
  }

  revalidatePath("/admin");
}

export async function banUser(userId: string) {
  const { supabase } = await requireAdminSection(["queue", "users"]);

  const { error } = await supabase.rpc("set_user_banned", {
    p_user_id: userId,
    p_is_banned: true,
  });

  if (error) {
    console.error("Failed to ban user", error);
  }

  revalidatePath("/admin");
}

// Adds or removes someone from the PD team (role 'pastor'), who can read
// and answer Ask PD messages. Admins are always on the team.
export async function setPdTeamMember(userId: string, isMember: boolean) {
  const { supabase } = await requireAdminSection("users");

  const { error } = await supabase.rpc("set_pd_team_member", {
    p_user_id: userId,
    p_is_member: isMember,
  });

  if (error) {
    console.error("Failed to update PD team membership", error);
  }

  revalidatePath("/admin");
}

export async function unbanUser(userId: string) {
  const { supabase } = await requireAdminSection("users");

  const { error } = await supabase.rpc("set_user_banned", {
    p_user_id: userId,
    p_is_banned: false,
  });

  if (error) {
    console.error("Failed to unban user", error);
  }

  revalidatePath("/admin");
}

function devotionFields(formData: FormData) {
  return {
    title: String(formData.get("title") ?? "").trim(),
    scripture_reference:
      String(formData.get("scripture_reference") ?? "").trim() || null,
    body: String(formData.get("body") ?? "").trim(),
    reflection: String(formData.get("reflection") ?? "").trim() || null,
    prayer: String(formData.get("prayer") ?? "").trim() || null,
    practice: String(formData.get("practice") ?? "").trim() || null,
    publish_date: String(formData.get("publish_date") ?? "").trim() || null,
  };
}

// A publish date (today or later) puts a devotion live, so for anyone but a
// Lead admin the devotion is saved as a draft and the date goes to a Lead
// admin for approval. Editing a devotion without changing its date needs
// no approval.
export async function createDevotion(formData: FormData) {
  const { supabase, user, isLead } = await requireAdminSection("devotions");

  const fields = devotionFields(formData);
  const needsApproval = !isLead && fields.publish_date !== null;

  const { data, error } = await supabase
    .from("devotions")
    .insert({
      ...fields,
      publish_date: needsApproval ? null : fields.publish_date,
      author_id: user.id,
    })
    .select("id")
    .single();

  if (error) {
    console.error("Failed to create devotion", error);
  }
  translateInBackground(supabase, "devotion", data?.id);

  revalidatePath("/admin");

  if (needsApproval && data?.id) {
    await requireLeadOrRequestApproval(supabase, isLead, "publish_devotion", data.id, {
      publish_date: fields.publish_date,
    });
  }
}

export async function updateDevotion(id: string, formData: FormData) {
  const { supabase, isLead } = await requireAdminSection("devotions");

  const fields = devotionFields(formData);

  const { data: current } = await supabase
    .from("devotions")
    .select("publish_date")
    .eq("id", id)
    .maybeSingle<{ publish_date: string | null }>();

  const dateChanged = (current?.publish_date ?? null) !== fields.publish_date;
  const needsApproval = !isLead && dateChanged && fields.publish_date !== null;

  const { error } = await supabase
    .from("devotions")
    .update({
      ...fields,
      // Keep the current date until a Lead admin approves the new one.
      publish_date: needsApproval ? (current?.publish_date ?? null) : fields.publish_date,
    })
    .eq("id", id);

  if (error) {
    console.error("Failed to update devotion", error);
  } else {
    translateInBackground(supabase, "devotion", id);
  }

  revalidatePath("/admin");

  if (needsApproval) {
    await requireLeadOrRequestApproval(supabase, isLead, "publish_devotion", id, {
      publish_date: fields.publish_date,
    });
  }
}

export async function deleteDevotion(id: string) {
  const { supabase, isLead } = await requireAdminSection("devotions");
  await requireLeadOrRequestApproval(supabase, isLead, "delete_devotion", id);

  const { error } = await supabase.from("devotions").delete().eq("id", id);

  if (error) {
    console.error("Failed to delete devotion", error);
  }

  revalidatePath("/admin");
}

// Fields shared by every announcement kind, plus the kind-specific ones
// (scripture/prayer points for Prayer, a date for Event). Fields that don't
// belong to the chosen kind are cleared, so switching an announcement from
// Prayer to News doesn't leave hidden prayer points behind.
function announcementFields(formData: FormData) {
  const kindRaw = formData.get("kind");
  const kind = isAnnouncementKind(kindRaw) ? kindRaw : "prayer";

  const prayer_points =
    kind === "prayer"
      ? String(formData.get("prayer_points") ?? "")
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean)
      : [];

  const eventDate = String(formData.get("event_date") ?? "").trim();

  return {
    kind,
    title: String(formData.get("title") ?? "").trim(),
    body: String(formData.get("body") ?? "").trim() || null,
    link_url: sanitizeAnnouncementLink(String(formData.get("link_url") ?? "")),
    link_label: String(formData.get("link_label") ?? "").trim() || null,
    event_date:
      kind === "event" && /^\d{4}-\d{2}-\d{2}$/.test(eventDate)
        ? eventDate
        : null,
    scripture_reference:
      kind === "prayer"
        ? String(formData.get("scripture_reference") ?? "").trim() || null
        : null,
    prayer_points,
  };
}

// Uploads a newly chosen image (if any). Returns the new storage path, null
// to clear the image ("remove image" ticked), or undefined to leave the
// existing image as it is.
async function announcementImageUpdate(
  supabase: Awaited<ReturnType<typeof requireAdminSection>>["supabase"],
  formData: FormData,
): Promise<string | null | undefined> {
  const file = formData.get("image");
  if (file instanceof File && file.size > 0) {
    const safeName = file.name.replace(/[^a-zA-Z0-9.-]/g, "_");
    const path = `${Date.now()}-${safeName}`;
    const { error } = await supabase.storage
      .from(ANNOUNCEMENT_IMAGE_BUCKET)
      .upload(path, file, { contentType: file.type || undefined });
    if (error) {
      console.error("Failed to upload announcement image", error);
      return undefined;
    }
    return path;
  }
  return formData.get("remove_image") === "on" ? null : undefined;
}

function revalidateAnnouncement() {
  revalidatePath("/admin");
  revalidatePath("/prayer-room");
  revalidatePath("/");
  revalidateTag("announcement", { expire: 0 });
}

export async function createAnnouncement(formData: FormData) {
  const { supabase } = await requireAdminSection("prayer");

  const image_path = await announcementImageUpdate(supabase, formData);

  const { data, error } = await supabase
    .from("prayer_movements")
    .insert({ ...announcementFields(formData), image_path: image_path ?? null })
    .select("id")
    .single();

  if (error) {
    console.error("Failed to create announcement", error);
  }
  translateInBackground(supabase, "announcement", data?.id);

  revalidateAnnouncement();
}

// A live announcement is already on everyone's Home screen, so for anyone
// but a Lead admin an edit to one is held for approval (any new image is
// uploaded now and attached to the request). Drafts edit freely.
export async function updateAnnouncement(id: string, formData: FormData) {
  const { supabase, isLead } = await requireAdminSection("prayer");

  const image_path = await announcementImageUpdate(supabase, formData);
  const changes = {
    ...announcementFields(formData),
    ...(image_path !== undefined ? { image_path } : {}),
  };

  if (!isLead) {
    const { data: current } = await supabase
      .from("prayer_movements")
      .select("status")
      .eq("id", id)
      .maybeSingle<{ status: string }>();

    if (current?.status === "active") {
      await requireLeadOrRequestApproval(
        supabase,
        isLead,
        "edit_live_announcement",
        id,
        { announcement: changes },
      );
    }
  }

  const { error } = await supabase
    .from("prayer_movements")
    .update(changes)
    .eq("id", id);

  if (error) {
    console.error("Failed to update announcement", error);
  } else {
    translateInBackground(supabase, "announcement", id);
  }

  revalidateAnnouncement();
}

/**
 * Approvals tab only: applies a held edit to a live announcement. Callable
 * by Lead admins alone — anyone else would be the requester approving
 * their own change.
 */
export async function applyApprovedAnnouncementEdit(
  id: string,
  changes: Record<string, unknown>,
) {
  const { supabase } = await requireLeadAdmin();

  // The request's payload is written by the requester, so only the fields
  // an edit can change are applied — never status or active_until.
  const allowed = new Set([...Object.keys(announcementFields(new FormData())), "image_path"]);
  const safeChanges = Object.fromEntries(
    Object.entries(changes).filter(([key]) => allowed.has(key)),
  );

  const { error } = await supabase
    .from("prayer_movements")
    .update(safeChanges)
    .eq("id", id);

  if (error) {
    console.error("Failed to apply announcement edit", error);
  } else {
    translateInBackground(supabase, "announcement", id);
  }

  revalidateAnnouncement();
}

/** Approvals tab only: sets the publish date a Lead admin approved. */
export async function applyApprovedDevotionDate(id: string, publishDate: string | null) {
  const { supabase } = await requireLeadAdmin();

  const { error } = await supabase
    .from("devotions")
    .update({ publish_date: publishDate })
    .eq("id", id);

  if (error) {
    console.error("Failed to set approved devotion date", error);
  }

  revalidatePath("/admin");
}

// Each kind has a number of live slots on Home (one, or three for
// adverts — see ANNOUNCEMENT_LIVE_LIMIT), and Home swipes between them.
// Activating one when its kind is full archives the live one of that kind
// closest to expiring.
export async function activateAnnouncement(id: string, formData: FormData) {
  const { supabase, isLead } = await requireAdminSection("prayer");

  const daysRaw = Number.parseInt(String(formData.get("days") ?? ""), 10);
  const days = Number.isFinite(daysRaw) && daysRaw > 0 ? daysRaw : 7;
  await requireLeadOrRequestApproval(supabase, isLead, "activate_announcement", id, { days });
  const activeUntil = new Date();
  activeUntil.setDate(activeUntil.getDate() + (days - 1));
  const activeUntilStr = activeUntil.toISOString().slice(0, 10);

  const { data: target, error: kindError } = await supabase
    .from("prayer_movements")
    .select("kind")
    .eq("id", id)
    .maybeSingle<{ kind: string }>();

  if (kindError || !target || !isAnnouncementKind(target.kind)) {
    console.error("Failed to load announcement to activate", kindError);
    return;
  }

  const { data: liveOthers, error: liveError } = await supabase
    .from("prayer_movements")
    .select("id")
    .eq("status", "active")
    .eq("kind", target.kind)
    .neq("id", id)
    .order("active_until", { ascending: true, nullsFirst: true })
    .order("created_at", { ascending: true })
    .returns<{ id: string }[]>();

  if (liveError) {
    console.error("Failed to load live announcements", liveError);
  }

  const others = liveOthers ?? [];
  const toArchive = others
    .slice(0, Math.max(others.length - (ANNOUNCEMENT_LIVE_LIMIT[target.kind] - 1), 0))
    .map((row) => row.id);

  if (toArchive.length > 0) {
    const { error: archiveError } = await supabase
      .from("prayer_movements")
      .update({ status: "archived" })
      .in("id", toArchive);

    if (archiveError) {
      console.error("Failed to archive previous announcement", archiveError);
    }
  }

  const { error } = await supabase
    .from("prayer_movements")
    .update({ status: "active", active_until: activeUntilStr })
    .eq("id", id);

  if (error) {
    console.error("Failed to activate announcement", error);
  }

  revalidateAnnouncement();
}

export async function archiveAnnouncement(id: string) {
  const { supabase } = await requireAdminSection("prayer");

  const { error } = await supabase
    .from("prayer_movements")
    .update({ status: "archived" })
    .eq("id", id);

  if (error) {
    console.error("Failed to archive announcement", error);
  }

  revalidateAnnouncement();
}

export async function deleteAnnouncement(id: string) {
  const { supabase, isLead } = await requireAdminSection("prayer");
  await requireLeadOrRequestApproval(supabase, isLead, "delete_announcement", id);

  const { error } = await supabase
    .from("prayer_movements")
    .delete()
    .eq("id", id);

  if (error) {
    console.error("Failed to delete announcement", error);
  }

  revalidateAnnouncement();
}

export async function approveAuthorApplication(
  applicationId: string,
  userId: string,
) {
  const { supabase } = await requireAdminSection("books");

  const { error: appError } = await supabase
    .from("author_applications")
    .update({ status: "approved", review_notes: null })
    .eq("id", applicationId);

  if (appError) {
    console.error("Failed to approve author application", appError);
  }

  const { error: rpcError } = await supabase.rpc("set_user_author", {
    p_user_id: userId,
    p_is_author: true,
  });

  if (rpcError) {
    console.error("Failed to grant author status", rpcError);
  }

  revalidatePath("/admin");
}

export async function rejectAuthorApplication(
  applicationId: string,
  formData: FormData,
) {
  const { supabase } = await requireAdminSection("books");

  const reviewNotes = String(formData.get("review_notes") ?? "").trim() || null;

  const { error } = await supabase
    .from("author_applications")
    .update({ status: "rejected", review_notes: reviewNotes })
    .eq("id", applicationId);

  if (error) {
    console.error("Failed to reject author application", error);
  }

  revalidatePath("/admin");
}

export async function requestAuthorInfo(
  applicationId: string,
  formData: FormData,
) {
  const { supabase } = await requireAdminSection("books");

  const reviewNotes = String(formData.get("review_notes") ?? "").trim() || null;

  const { error } = await supabase
    .from("author_applications")
    .update({ status: "more_info_requested", review_notes: reviewNotes })
    .eq("id", applicationId);

  if (error) {
    console.error("Failed to request more author info", error);
  }

  revalidatePath("/admin");
}

export async function requestBookChanges(bookId: string, formData: FormData) {
  const { supabase } = await requireAdminSection("books");

  const reviewNotes = String(formData.get("review_notes") ?? "").trim() || null;

  const { error } = await supabase
    .from("books")
    .update({ status: "changes_requested", review_notes: reviewNotes })
    .eq("id", bookId)
    .eq("status", "pending_review");

  if (error) {
    console.error("Failed to request book changes", error);
  }

  revalidatePath("/admin");
}

export async function rejectBook(bookId: string, formData: FormData) {
  const { supabase } = await requireAdminSection("books");

  const reviewNotes = String(formData.get("review_notes") ?? "").trim() || null;

  const { error } = await supabase
    .from("books")
    .update({ status: "rejected", review_notes: reviewNotes })
    .eq("id", bookId)
    .eq("status", "pending_review");

  if (error) {
    console.error("Failed to reject book", error);
  }

  revalidatePath("/admin");
}

export async function approveBook(bookId: string) {
  const { supabase } = await requireAdminSection("books");

  const { error } = await supabase
    .from("books")
    .update({ status: "approved", review_notes: null })
    .eq("id", bookId)
    .eq("status", "pending_review");

  if (error) {
    console.error("Failed to approve book", error);
  }

  revalidatePath("/admin");
}

export async function publishBook(bookId: string) {
  const { supabase, isLead } = await requireAdminSection("books");
  await requireLeadOrRequestApproval(supabase, isLead, "publish_book", bookId);

  const { error } = await supabase
    .from("books")
    .update({ status: "published" })
    .eq("id", bookId)
    .in("status", ["approved", "unpublished"]);

  if (error) {
    console.error("Failed to publish book", error);
  }

  revalidatePath("/admin");
}

export async function unpublishBook(bookId: string) {
  const { supabase, isLead } = await requireAdminSection("books");
  await requireLeadOrRequestApproval(supabase, isLead, "unpublish_book", bookId);

  const { error } = await supabase
    .from("books")
    .update({ status: "unpublished" })
    .eq("id", bookId)
    .eq("status", "published");

  if (error) {
    console.error("Failed to unpublish book", error);
  }

  revalidatePath("/admin");
}

export async function updateBookPrice(bookId: string, formData: FormData) {
  const { supabase, isLead } = await requireAdminSection("books");
  await requireLeadOrRequestApproval(supabase, isLead, "book_price", bookId, {
    price_usd: String(formData.get("price_usd") ?? ""),
  });

  const priceCents = parsePriceCents(String(formData.get("price_usd") ?? ""));

  const { error } = await supabase
    .from("books")
    .update({ price_cents: priceCents })
    .eq("id", bookId);

  if (error) {
    console.error("Failed to update book price", error);
  }

  revalidatePath("/admin");
}

function churchFields(formData: FormData) {
  const memberCountRaw = String(
    formData.get("member_count_estimate") ?? "",
  ).trim();

  return {
    name: String(formData.get("name") ?? "").trim(),
    lead_pastor: String(formData.get("lead_pastor") ?? "").trim() || null,
    mission: String(formData.get("mission") ?? "").trim() || null,
    address: String(formData.get("address") ?? "").trim() || null,
    service_time: String(formData.get("service_time") ?? "").trim() || null,
    phone: String(formData.get("phone") ?? "").trim() || null,
    email: String(formData.get("email") ?? "").trim() || null,
    member_count_estimate: memberCountRaw
      ? Number.parseInt(memberCountRaw, 10)
      : null,
  };
}

export async function createChurch(formData: FormData) {
  const { supabase } = await requireAdminSection("churches");

  const { error } = await supabase.from("churches").insert(churchFields(formData));

  if (error) {
    console.error("Failed to create church", error);
  }

  revalidatePath("/admin");
}

export async function updateChurch(id: string, formData: FormData) {
  const { supabase } = await requireAdminSection("churches");

  const { error } = await supabase
    .from("churches")
    .update(churchFields(formData))
    .eq("id", id);

  if (error) {
    console.error("Failed to update church", error);
  }

  revalidatePath("/admin");
}

export async function deleteChurch(id: string) {
  const { supabase, isLead } = await requireAdminSection("churches");
  await requireLeadOrRequestApproval(supabase, isLead, "delete_church", id);

  const { error } = await supabase.from("churches").delete().eq("id", id);

  if (error) {
    console.error("Failed to delete church", error);
  }

  revalidatePath("/admin");
}

function serviceOpportunityFields(formData: FormData) {
  const status = String(formData.get("status") ?? "draft");

  return {
    title: String(formData.get("title") ?? "").trim(),
    category: String(formData.get("category") ?? "").trim() || null,
    description: String(formData.get("description") ?? "").trim() || null,
    location: String(formData.get("location") ?? "").trim() || null,
    contact_email: String(formData.get("contact_email") ?? "").trim() || null,
    contact_phone: String(formData.get("contact_phone") ?? "").trim() || null,
    link: String(formData.get("link") ?? "").trim() || null,
    status: status === "published" ? "published" : "draft",
  };
}

export async function createServiceOpportunity(formData: FormData) {
  const { supabase } = await requireAdminSection("opportunities");

  const { error } = await supabase
    .from("service_opportunities")
    .insert(serviceOpportunityFields(formData));

  if (error) {
    console.error("Failed to create service opportunity", error);
  }

  revalidatePath("/admin");
}

export async function updateServiceOpportunity(
  id: string,
  formData: FormData,
) {
  const { supabase } = await requireAdminSection("opportunities");

  const { error } = await supabase
    .from("service_opportunities")
    .update(serviceOpportunityFields(formData))
    .eq("id", id);

  if (error) {
    console.error("Failed to update service opportunity", error);
  }

  revalidatePath("/admin");
}

export async function deleteServiceOpportunity(id: string) {
  const { supabase, isLead } = await requireAdminSection("opportunities");
  await requireLeadOrRequestApproval(supabase, isLead, "delete_opportunity", id);

  const { error } = await supabase
    .from("service_opportunities")
    .delete()
    .eq("id", id);

  if (error) {
    console.error("Failed to delete service opportunity", error);
  }

  revalidatePath("/admin");
}
