# Production Deployment Record: `inbound-inline-paid-summary-20261210`

- **Deployed At (UTC)**: 2026-12-10T08:13Z
- **Target ECS**: `47.97.108.147` (`https://admin.51dianzi.com/`)
- **Rollback Script**: `/opt/ops/inbound-inline-paid-summary-20261210/rollback.sh`
- **Backend (`front/dist/index.js`)**: Unchanged (`f6b7efaa5c51c0525911df07750e1a756684255f50383aa5fa807a646a9c4287`), zero PM2 restart required.

## Baseline & Conflict Protection

- Built strictly on top of live `sales-orders-layout-inbound-parity-20261210` (`cfe95ad`):
  - Baseline `index.html`: `8dbe3228495518427e49a820e6375a2cc36c6ff3f2466763860f523db0b509d1`
  - Baseline BWP: `BusinessWorkbenchPage-sales-layout-20261210-5b0b9eea614030fbeefaa570.js` (`5b0b9eea614030fbeefaa570164e7a8c8accde3d589007329e05c0284b97fe66`)
- Pre-deploy hash guard verified `LIVE_BASELINE_MATCH_NO_CONFLICT`; all 6.89 MB outside `InboundManagement` (including `BusinessSalesOrdersPage`) verified 100% byte-identical.

## Included Changes

1. **Removed Standalone Summary Card**: Removed the standalone `.inbound-statistics` white box above the status tabs on `/workbench/inbound`, reclaiming vertical space above the procurement table.
2. **Inline Right-Aligned Filtered Paid Total (方案 2)**:
   - Added `filteredPaidSummary` (`BigInt` cents aggregation over currently matched `list` rows).
   - Placed a compact right-aligned `当前已付 ¥xxx` button on the same row as the status tabs (`全部 / 在途 / 已入库 / 已作废 / 已售`), dynamically updating whenever status tabs or search/advanced filters change.
   - Clicking `当前已付` opens a right-aligned breakdown popover showing current filtered order count, in-transit paid, received paid, pending refund (if > 0), and global cumulative paid (`全库累计已付`) for cross-checking.

## Live Verified Artifacts (SHA-256)

| Artifact | Live Path on ECS | SHA-256 |
| --- | --- | --- |
| Admin HTML | `/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html` | `6cc24597642545c57395e43e2a8a7dcd9617ef823a92532054581c86a6b420ff` |
| Admin BWP Bundle | `/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/assets/BusinessWorkbenchPage-inbound-paid-inline-20261210-d38e4546d775eec349b43521.js` | `d38e4546d775eec349b435215f49d682f72ca90f861db354da5fcc7edbf1f65b` |
