import { describe, expect, it } from "vitest";
import { csvEntries } from "./csv";
import { profileTabFromSearch } from "./profileTab";
const header = "kind,period,amountCents,paidCents,description,proof,sourceKey,paidDate";
describe("finance CSV contract and profile query", () => {
  it("submits complete integer-cents rows without rounding and preserves cash separately", () => {
    const rows = csvEntries(`${header}\nincome,2026-12,2900,29,真实测试说明,凭证编号,SRC-1,2026-12-02`, 2026, []);
    expect(rows).toEqual([{ kind: "income", period: "2026-12", amountCents: 2900, paidCents: 29, description: "真实测试说明", proof: "凭证编号", sourceKey: "SRC-1", paidDate: "2026-12-02" }]);
  });
  it("rejects the entire batch for bad cents, source collision, foreign years and unknown columns", () => {
    const valid = "expense,2026-12,100,0,说明,凭证,SRC-1,";
    for (const bad of ["expense,2026-12,1.01,0,说明,凭证,SRC-2,", "expense,2025-12,100,0,说明,凭证,SRC-2,", "expense,2026-12,100,0,说明,凭证,SRC-1,", "expense,2026-12,1e3,0,说明,凭证,SRC-2,"]) {
      expect(() => csvEntries(`${header}\n${valid}\n${bad}`, 2026, [])).toThrow();
    }
    expect(() => csvEntries(`${header}\n${valid}`, 2026, ["SRC-1"])).toThrow("重复");
    expect(() => csvEntries(`${header},permission\n${valid},super_admin`, 2026, [])).toThrow("未知");
    expect(() => csvEntries(`${header}\nincome,2026-12,100,10,说明,凭证,SRC-2,`, 2026, [])).toThrow("日期");
  });
  it("requires complete payroll data, leaves accounting relation validation to the server", () => {
    const payrollHeader = `${header},beneficiaryId,grossCents,commissionCents,employerCostCents,taxCents,personalDeductionsCents`;
    const payroll = "payroll,2026-12,12000,0,工资说明,工资凭证,PAY-1,,101,10000,1000,2000,100,200";
    expect(csvEntries(`${payrollHeader}\n${payroll}`, 2026, [])[0]).toMatchObject({ beneficiaryId: 101, grossCents: 10000, commissionCents: 1000, taxCents: 100, personalDeductionsCents: 200 });
    expect(() => csvEntries(`${header}\npayroll,2026-12,100,0,说明,凭证,PAY-2,`, 2026, [])).toThrow();
    expect(() => csvEntries(`${payrollHeader}\n${payroll.replace("payroll", "expense")}`, 2026, [])).toThrow("非工资");
  });
  it("restores only a single legal third tab", () => {
    expect(profileTabFromSearch("?tab=equity")).toBe("equity");
    expect(profileTabFromSearch("?tab=performance")).toBe("performance");
    for (const search of ["", "?tab=equity&tab=profile", "?tab=equity/manage", "?tab=manage", "?tab=equity&tab=equity", "?tab=__proto__"]) expect(profileTabFromSearch(search)).toBe("profile");
  });
});
