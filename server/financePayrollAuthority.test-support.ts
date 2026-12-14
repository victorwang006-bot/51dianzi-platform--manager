import { readFileSync } from "node:fs";
import { transpileModule, ModuleKind, ScriptTarget } from "typescript";
import { calculateSalesProfit } from "../client/src/business/platform/shared/salesProfit";
import { decimalToScaled, scaledToDecimal } from "../client/src/business/platform/shared/crmSalesOrders";

/** Test-only authority: extract ONLY the reviewed pure policy/order block.
 * Never import/evaluate the mirrored service module (its DB/auth imports and all
 * runtime query functions are deliberately absent from the evaluated fragment). */
export function authoritativePurePersonalCommission(source: unknown): {
  calculationStatus: string; pendingReason: string | null; earnedAmount: string | null;
} {
  const text = readFileSync(new URL("../client/src/business/platform/front-router-types/server/services/personalCommission.ts", import.meta.url), "utf8");
  const start = text.indexOf("export function personalCommissionPolicy(");
  const end = text.indexOf("export const PERSONAL_COMMISSION_BASIS", start);
  if (start < 0 || end <= start) throw new Error("Reviewed pure authority boundaries changed");
  const fragment = text.slice(start, end);
  if (/\b(?:import|require|getDb|execute|resolveCrmDemandPolicy)\b/.test(fragment))
    throw new Error("Authority fragment is no longer isolated/pure");
  const compiled = transpileModule(fragment, { compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2020 } }).outputText;
  const exports: Record<string, any> = {};
  new Function("exports", "calculateSalesProfit", "decimalToScaled", "scaledToDecimal", compiled)(exports,
    calculateSalesProfit, decimalToScaled, scaledToDecimal);
  return exports.personalCommissionOrder(source);
}
