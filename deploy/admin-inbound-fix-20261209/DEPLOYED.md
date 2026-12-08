# Admin Inbound Fix Deployment (`2026-12-09`)

## Changes
1. Removed redundant top `采购入库` breadcrumb/heading bar above the filter toolbar on「采购入库」:
   - Replaced visible `.i2-page-heading` with `<h1 className="sr-only">采购入库</h1>` in `InboundManagement.tsx`.
   - Hid `.admin-workspace-shell__main:has(.inbound-management-page) > [data-admin-navigation="current-location"]` and `.inbound-management-page .i2-page-heading` in `InboundManagement.v2.css` and live `__i2_LIST_CSS`.
2. Fixed「采购总成本」display fallback when `row.costTotal` is `null` in MySQL:
   - Live backend `INSERT INTO inbound_orders` does not populate `costTotal` for fee-free inbound orders (only `UPDATE` writes `costTotal` when extra procurement fees are saved/edited).
   - Updated list cell rendering to fall back to cent-accurate BigInt `unitCostTaxIncluded × (actualQty ?? qty)` whenever `!row.priceMissing` and `row.costTotal == null`, while preserving `含费用 ¥...` display when `costTotal` exceeds base goods cost and keeping `—` for genuinely unpriced rows.

## Verification
- `npx tsc --noEmit`: passed
- `npx vitest run client/src/business/platform/client/src/pages/InboundManagement.documents.test.ts`: 13/13 passed
- `node --input-type=module --check` on `BusinessWorkbenchPage-inbound-fix-0921daaa9928ff9857aa946f.js`: passed
- Public HTTPS verification:
  - `https://admin.51dianzi.com/`: HTTP 200, SHA-256 `dd52272d9d6e6acb43e3dc071dc01869cf7e3c93480da82a71843a3e1c578bc0` (baseline `492f0fa30092739440b2fbc9c6920953d7d753f43f0ff6df136d9308631cd722`)
  - `https://admin.51dianzi.com/assets/BusinessWorkbenchPage-inbound-fix-0921daaa9928ff9857aa946f.js`: HTTP 200, SHA-256 `0921daaa9928ff9857aa946f786af18db5c35321865b57f2921d953170987ec5`
  - `https://51dianzi.com/`: HTTP 200

## Rollback
- ECS rollback script: `/opt/ops/admin-inbound-fix-20261209/rollback.sh`
