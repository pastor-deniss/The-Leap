import { describe, expect, it } from "vitest";
import {
  ADMIN_SECTIONS,
  allowedAdminSections,
  canUseAdminSection,
  isAdminSection,
  isLeadAdmin,
  isPdTeamMember,
} from "./admin-sections";

describe("admin mandates", () => {
  it("gives a Lead admin every section", () => {
    const lead = { role: "admin", is_lead_admin: true, admin_sections: [] };
    expect(isLeadAdmin(lead)).toBe(true);
    expect(allowedAdminSections(lead)).toEqual([...ADMIN_SECTIONS]);
  });

  it("limits other admins to their granted sections, in console order", () => {
    const admin = {
      role: "admin",
      is_lead_admin: false,
      admin_sections: ["reports", "devotions", "nonsense"],
    };
    expect(isLeadAdmin(admin)).toBe(false);
    expect(allowedAdminSections(admin)).toEqual(["devotions", "reports"]);
    expect(canUseAdminSection(admin, "devotions")).toBe(true);
    expect(canUseAdminSection(admin, "users")).toBe(false);
    expect(canUseAdminSection(admin, ["queue", "reports"])).toBe(true);
  });

  it("gives non-admins and banned admins nothing", () => {
    expect(allowedAdminSections(null)).toEqual([]);
    expect(
      allowedAdminSections({ role: "pastor", admin_sections: ["users"] }),
    ).toEqual([]);
    const banned = { role: "admin", is_lead_admin: true, is_banned: true };
    expect(isLeadAdmin(banned)).toBe(false);
    expect(allowedAdminSections(banned)).toEqual([]);
  });

  it("recognises section names", () => {
    expect(isAdminSection("journeys")).toBe(true);
    expect(isAdminSection("admins")).toBe(false);
  });

  it("puts pastors, Lead admins and admins given Ask PD on the PD team", () => {
    expect(isPdTeamMember({ role: "pastor" })).toBe(true);
    expect(isPdTeamMember({ role: "pastor", is_banned: true })).toBe(false);
    expect(isPdTeamMember({ role: "admin", is_lead_admin: true })).toBe(true);
    expect(isPdTeamMember({ role: "admin", admin_sections: ["askpd"] })).toBe(true);
    expect(isPdTeamMember({ role: "admin", admin_sections: ["journeys"] })).toBe(false);
    expect(isPdTeamMember({ role: "user" })).toBe(false);
  });
});
