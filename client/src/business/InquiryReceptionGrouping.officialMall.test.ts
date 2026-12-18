import { describe, expect, it } from "vitest";
import {
  receptionMaterialKey,
  receptionSourceSummary,
} from "./InquiryReceptionGrouping";
import { hasAdminOfficialMallInquiryAccess } from "../components/admin/adminWorkspaceNavigationModel";

describe("official_mall inquiry reception grouping", () => {
  it("groups official_mall inquiries by sourcePublicId instead of inventoryId", () => {
    const rowA = {
      id: 1,
      conversationId: 101,
      inventoryId: null,
      sourceKind: "official_mall",
      sourcePublicId: "OM_STM32F103C8T6",
      partNumber: "STM32F103C8T6",
      brand: "ST",
      status: "open",
    } as any;
    const rowB = {
      id: 2,
      conversationId: 102,
      inventoryId: null,
      sourceKind: "official_mall",
      sourcePublicId: "OM_STM32F103C8T6",
      partNumber: "STM32F103C8T6",
      brand: "ST",
      status: "open",
    } as any;
    const rowOther = {
      id: 3,
      conversationId: 103,
      inventoryId: null,
      sourceKind: "official_mall",
      sourcePublicId: "OM_LM358DR",
      partNumber: "LM358DR",
      brand: "TI",
      status: "open",
    } as any;

    expect(receptionMaterialKey(rowA)).toBe(receptionMaterialKey(rowB));
    expect(receptionMaterialKey(rowA)).not.toBe(receptionMaterialKey(rowOther));
    expect(receptionSourceSummary(rowA)).toBe("51电子网自营 · OM_STM32F103C8T6");
  });
});

describe("hasAdminOfficialMallInquiryAccess navigation projection", () => {
  it("grants only native super_admin or native admins explicitly carrying officialMall.inquiry.manage", () => {
    expect(
      hasAdminOfficialMallInquiryAccess({
        hasNativeAdminAccount: true,
        adminRole: "super_admin",
        permissions: [],
      }),
    ).toBe(true);

    expect(
      hasAdminOfficialMallInquiryAccess({
        hasNativeAdminAccount: true,
        adminRole: "merchant_mgr",
        permissions: ["materials.read", "officialMall.inquiry.manage"],
      }),
    ).toBe(true);

    expect(
      hasAdminOfficialMallInquiryAccess({
        hasNativeAdminAccount: true,
        adminRole: "merchant_mgr",
        permissions: ["materials.read", "messages.write"],
      }),
    ).toBe(false);

    expect(
      hasAdminOfficialMallInquiryAccess({
        hasNativeAdminAccount: false,
        adminRole: "super_admin",
        permissions: ["officialMall.inquiry.manage"],
      }),
    ).toBe(false);
  });
});
