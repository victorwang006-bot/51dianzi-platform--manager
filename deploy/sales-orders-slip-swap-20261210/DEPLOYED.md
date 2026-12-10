# Production Deployment Record: `sales-orders-slip-swap-20261210`

- **Deployed At (UTC)**: 2026-12-10T07:33Z
- **Target ECS**: `47.97.108.147` (`https://admin.51dianzi.com/` + `https://51dianzi.com/`)
- **Rollback Script**: `/opt/ops/sales-orders-slip-swap-20261210/rollback.sh`

## Included Changes

1. **Sales Orders List (`/workbench/sales`)**:
   - Customer name renders on a single line with ellipsis (`...`) and full-name tooltip (`title`), removing the redundant「公司库存」text.
   - Removed list-row commission sub-line (`提成 xx% · ¥xxx`), simplifying the column header from `毛利 / 提成` to `毛利` while preserving `毛利` and `净利润`.
   - Owner (`负责人`) stays single-line without wrapping; no「打包」or「混合」tags displayed.
   - Retained Release 3 compact header and clickable blue inbound slip links jumping to `/workbench/inbound?slipNo=...`.
2. **Inbound Slip Picker & Atomic Stock-Swap**:
   - Replaced cramped inline slip dropdown with a clean single-row trigger (`当前单号 + 更换/选择`) opening a dedicated `740px` **选择入库单号** modal (search,「仅同料号 / 全部入库单」toggle, aligned columns: 入库单号 / 料号 / 入库日期 / 采购单价 / 可用库存, insufficient-stock disable, unlink option, and bottom「库存变动预览」bar).
   - Added real transactional stock replenishment & deduction in `reviseSalesOrder`: switching an inbound slip atomically restores (`+qty`) the previous inbound lot's stock (`company_stock_lots` + `stock_ledger`), deducts (`-qty`) the newly selected inbound lot's stock (with `CONFLICT` guard on insufficient/unverified/frozen lots), replaces `company_stock_reservations`, merges/repoints `company_stock_consumptions` with updated lot cost snapshots, updates `companyStockAllocated`, and records exact restore/deduct quantities in the order revision audit log.
   - Enriched `companyStockCandidates.inboundMatches` (limit 50) with `inboundDate`, `unitCostTaxIncluded`, `unitCostTaxExcluded`, and `verified`.

## Live Verified Artifacts (SHA-256)

| Artifact | Live Path on ECS | SHA-256 |
| --- | --- | --- |
| Admin HTML | `/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html` | `7baa7e7ae994cb0370089046f9e1a7f763d08cdf52ffa2c2134ba308788e6182` |
| Admin BWP Bundle | `/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/assets/BusinessWorkbenchPage-sales-swap-20261210-628a008d4eac88d14f71d424.js` | `628a008d4eac88d14f71d42433def9dd3f07ac7efe1b99cb12c93b56c86ecd23` |
| Front CrmCompanyStock Runtime | `/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/runtime/CrmCompanyStock.20261210c.0f6da97509632928.runtime.mjs` | `0f6da9750963292896f51896907d9c49c9d2efafaf222fe30173f413f139aa51` |
| Front Entrypoint | `/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/dist/index.js` | `6aa517688e3a42c0a734af99f6613041f520ef0e7737d76b80b93133ce02184c` |

## Verification

- Vitest: `BusinessSalesOrdersPage.test.ts` — 8/8 passed.
- ESM syntax check: all 4 artifacts passed `node --input-type=module --check`.
- PM2: `dianzi51` (4 cluster workers reloaded cleanly, all `online`) and `dianzi51-admin` (2 workers, all `online`).
- Public HTTPS: `https://admin.51dianzi.com/` (200), `https://admin.51dianzi.com/assets/BusinessWorkbenchPage-sales-swap-20261210-628a008d4eac88d14f71d424.js` (200), `https://51dianzi.com/` (200).
