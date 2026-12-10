# Production Deployment Record: `sales-orders-layout-inbound-parity-20261210`

- **Deployed At (UTC)**: 2026-12-10T08:01Z
- **Target ECS**: `47.97.108.147` (`https://admin.51dianzi.com/`)
- **Rollback Script**: `/opt/ops/sales-orders-layout-inbound-parity-20261210/rollback.sh`

## Included Changes

1. **Sales Orders List (`/workbench/sales`) — Inbound Parity & Compact Layout**:
   - Removed the redundant status suffix (`· 已完成` etc.) below the order number in column 1, displaying only the `YYYY-MM-DD` date; cancelled rows use `opacity: 0.6` matching Inbound Management.
   - Added `white-space: nowrap` and flex alignment to table headers and payment/shipment status cells so `● 已收款` and `● 已出货` never wrap across lines; hid redundant `待收 ¥0.00` on fully paid orders and `N/N` on fully shipped orders (retaining sub-lines for unpaid balances and partial shipments).
   - Right-aligned all numeric table headers (`数量 / 单价`, `订单金额`, `毛利`, `净利润`) and `操作` header to match their right-aligned cell values.
   - Moved concise tax labels (`含税` / `未税`) beneath unit price (e.g., `¥0.5000 含税`), removed verbose `人民币（含税）` beneath `订单金额`, and showed `含费用 ¥xxx` only when sales expenses exist.
   - Matched Inbound Management typography, spacing, and visual hierarchy: `12px` `#64748b` headers (`34px` height), `13px` primary cells (`line-height: 20px`, `padding: 6px 8px`, `54px` row height), `12px` sub-lines (`2px` gap), `600` weight `#1e293b` part numbers and order amounts, `500` weight blue order numbers, thousand-separated quantities, `10px` status dots (`#10b981` / `#f59e0b` / `#94a3b8`), tab count badges, while keeping the original `编辑 | 收款 | 出货` action buttons.

## Live Verified Artifacts (SHA-256)

| Artifact | Live Path on ECS | SHA-256 |
| --- | --- | --- |
| Admin HTML | `/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html` | `8dbe3228495518427e49a820e6375a2cc36c6ff3f2466763860f523db0b509d1` |
| Admin BWP Bundle | `/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/assets/BusinessWorkbenchPage-sales-layout-20261210-5b0b9eea614030fbeefaa570.js` | `5b0b9eea614030fbeefaa570164e7a8c8accde3d589007329e05c0284b97fe66` |

## Verification

- Vitest: `BusinessSalesOrdersPage.test.ts` — 9/9 passed.
- ESM syntax check: passed `node --input-type=module --check`.
- Live HTTP: `https://admin.51dianzi.com/` (200), `https://admin.51dianzi.com/assets/BusinessWorkbenchPage-sales-layout-20261210-5b0b9eea614030fbeefaa570.js` (200), live HTML references the new BWP filename; all 6 PM2 workers (`dianzi51` × 4, `dianzi51-admin` × 2) online.
