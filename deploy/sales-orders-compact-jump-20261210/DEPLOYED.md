# Business Sales Orders Compact Layout & Inbound Slip Jump (`sales-orders-compact-jump-20261210`)

- **Deployed At (UTC)**: 2026-12-10T06:44:12Z
- **ECS Host**: `47.97.108.147` (`https://admin.51dianzi.com/`)
- **Upstream Backend Commit (`victorwang006-bot/51dianzi-platform`, `main`)**: `5c71b2148441bb9b9c5cd4b5a75dbfe1c90d8d55` (unchanged)

## Scope Delivered

1. **Compact Header Area**: Removed the redundant top `销售订单 > 业务订单` breadcrumb header block (`[data-admin-navigation="current-location"]`) and tightened `.admin-workspace-shell__main` top padding (`10px`) plus toolbar/summary vertical rhythm, matching「采购入库」.
2. **Removed Brand & DC from Sales Order List Material Column**: Removed the redundant `品牌 · DC` line below the part number in「料号 / 入库单号」to save vertical table space.
3. **Clickable Inbound Slip Link Matching Inbound Table Style**: Styled inbound slip numbers cleanly as native blue tabular links (`.__sv2_slip_link`, no pill border/box) matching「采购入库」and made them clickable to jump straight to `/workbench/inbound?slipNo=<slipNo>` (SPA navigation on normal click; native new-tab on middle/Ctrl/Cmd click).
4. **Inbound Page `?slipNo=` Deep-Link Support**: Updated「采购入库」(`InboundManagement`) to read `?slipNo=` on mount, filter the table directly to that slip number, auto-open its detail panel once loaded, and clean up the query parameter on「重置」.

## Verified Live Production SHA-256 Hashes

| Layer | Live Path | Baseline SHA-256 | Live Deployed SHA-256 |
| --- | --- | --- | --- |
| Admin HTML | `/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html` | `4c4c3a5e98771f4714dd04f6875a4cbf21cf022c050e44e1c35f2863a410c97b` | `ad560b44ade6463adf59aadb342ad84aaf23ad2f1d4a5a8cc669a66172487e1d` |
| Admin BWP Bundle | `/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/assets/BusinessWorkbenchPage-sales-compact-20261210-a90f09158d275c4efbddab97.js` | `5bb54a003967564dca7acecc22ea303aa96d5acde509f827f219d9653987efb6` | `a90f09158d275c4efbddab9771b0844846673441d82fe73f238860dbbb13af79` |

## Rollback

On ECS (`47.97.108.147`):

```bash
/opt/ops/sales-orders-compact-jump-20261210/rollback.sh
```
