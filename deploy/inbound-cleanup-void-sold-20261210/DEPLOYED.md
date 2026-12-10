# Production Deployment Record: `inbound-cleanup-void-sold-20261210`

- **Deployed At (UTC)**: 2026-12-10T07:51Z
- **Target ECS**: `47.97.108.147` (`https://admin.51dianzi.com/` + `https://51dianzi.com/`)
- **Rollback Script**: `/opt/ops/inbound-cleanup-void-sold-20261210/rollback.sh`

## Included Changes

1. **Procurement Inbound Header Cleanup (`/workbench/inbound`)**:
   - Removed the non-actionable `作废待退款`, `付款未登记`, `库存总价值`, and `点击金额查看明细` labels from the top summary bar, keeping `已付款项` and its clickable detail popover.
2. **Legacy Inbound Order Void Fix (`inbound.cancel` / `lockInboundProcurementOrder`)**:
   - Aligned `lockInboundProcurementOrder` with `inboundProcurementWhere` so enterprise `super_admin` (`canReadLegacy`) can lock and void legacy inbound orders created before `inbound_procurement_owners` existed (such as `RK202609220001`), while preserving all ledger/lot reversal safety checks and offline refund guards.
   - Added `inboundUtils.list.invalidate()` on cancel success so status tab counters refresh immediately.
3. **New「已售」Filter Tab**:
   - Extended `inboundListStatusSchema` with `"sold"` and added `linkedSalesOrderCount` to `inbound.list` (matching non-cancelled `crm_sales_orders` via `crm_sales_order_items.inboundOrderId`/`inboundSlipNo` or active `company_stock_reservations`).
   - Added the `已售 N` tab next to `已作废` on `/workbench/inbound`.

## Live Verified Artifacts (SHA-256)

| Artifact | Live Path on ECS | SHA-256 |
| --- | --- | --- |
| Admin HTML | `/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html` | `18042d1d9fb24208a75a51d09f6fc3137d8dcaec016e31d7a28f03c8c1e7339c` |
| Admin BWP Bundle | `/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/assets/BusinessWorkbenchPage-inbound-fix-20261210-e6c594335e78b9f3392aab11.js` | `e6c594335e78b9f3392aab11dd73a897b362ed1cba52d4d7757fa0247b563292` |
| Front Entrypoint | `/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/dist/index.js` | `f6b7efaa5c51c0525911df07750e1a756684255f50383aa5fa807a646a9c4287` |
