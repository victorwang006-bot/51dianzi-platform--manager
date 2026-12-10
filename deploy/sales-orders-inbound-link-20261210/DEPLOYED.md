# Business Sales Orders Inbound Link & Edit Deployment (`sales-orders-inbound-link-20261210`)

- **Deployed At (UTC)**: 2026-12-10T06:29:56Z
- **ECS Host**: `47.97.108.147` (`https://admin.51dianzi.com/` + `https://51dianzi.com/`)
- **Upstream Backend Commit (`victorwang006-bot/51dianzi-platform`, `main`)**: `5c71b2148441bb9b9c5cd4b5a75dbfe1c90d8d55`

## Scope Delivered

1. **Unified Editing for Completed & Uncompleted Orders**: Both completed (`已完成`) and uncompleted (`待交付`) business sales orders expose the unified `编辑` action and allow editing order metadata, material line pricing/quantity, shipment date, expenses, and inbound slip linkage.
2. **Always-Editable Inbound Slip Linkage on Existing Orders**: Existing orders (both `company_stock` and `demand`) support linking, modifying, or clearing `入库单号` (`inboundOrderId` / `inboundSlipNo`) per material line via inline input or received inbound slip selector (`inboundMatches`), including orders that already had a linked slip number.
3. **Company-Stock New Order Search & Auto-Association**: Creating a new business order from company stock supports searching lots by part number, inbound slip number (`io.slipNo`), or brand, displays each lot's real inbound slip number, and persists the primary `inboundOrderId` / `inboundSlipNo` on `crm_sales_order_items`.
4. **Concise Copy & Audit Logs**: List view adds `料号 / 入库单号` badge and keyword search by inbound slip number; revision audit logs record concise `入库单号：旧 → 新` changes.

## Database Migration (Idempotent Additive)

Executed prior to PM2 reload on production MySQL (`crm_sales_order_items`):

- Added column `inboundOrderId INT NULL AFTER sourceDemandItemId`
- Added column `inboundSlipNo VARCHAR(64) NULL AFTER inboundOrderId`
- Added index `idx_crm_sales_order_items_ent_inbound_slip (enterpriseId, inboundSlipNo)`
- Backfilled existing active `company_stock_reservations` → `company_stock_lots` → `inbound_orders.slipNo` into `crm_sales_order_items` (`2` rows updated out of `7` total items).

## Verified Live Production SHA-256 Hashes

| Layer | Live Path | Baseline SHA-256 | Live Deployed SHA-256 |
| --- | --- | --- | --- |
| Admin HTML | `/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html` | `a018b3e91f63610d2db974fe1ad59692c63308efc852f3b617aef14697a344c0` | `4c4c3a5e98771f4714dd04f6875a4cbf21cf022c050e44e1c35f2863a410c97b` |
| Admin BWP Bundle | `/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/assets/BusinessWorkbenchPage-sales-inbound-20261210-5bb54a003967564dca7acecc.js` | `e0c88284381766b86cb84f000de83690028b2aa71ebcc266a2081f63bda5af30` | `5bb54a003967564dca7acecc22ea303aa96d5acde509f827f219d9653987efb6` |
| Admin BFF Contract | `/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin/runtime/salesRevise.contracts.20261210b.6492602df1a8a6f7.runtime.mjs` | `c3281c8cc6546a1683950ac69cb5055467b537ca1a6babd2fb963432f51386f8` | `6492602df1a8a6f71279c214f594bc54a2fdd1b4fe76c0c12d28a82c4216dd80` |
| Admin BFF Entry | `/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin/dist/index.js` | `b9e12296f1a1073318ae42a278de50b3c99ab78555610423937c4d2212f98578` | `478fa9163d294ccee1eda2c5682743da38fe9affc0e07a43b2504830c37c57c1` |
| Front Contract | `/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/runtime/salesRevise.contracts.20261210b.6492602df1a8a6f7.runtime.mjs` | `c3281c8cc6546a1683950ac69cb5055467b537ca1a6babd2fb963432f51386f8` | `6492602df1a8a6f71279c214f594bc54a2fdd1b4fe76c0c12d28a82c4216dd80` |
| Front CrmCompanyStock Runtime | `/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/runtime/CrmCompanyStock.20261210b.3f6da8b002fd72b7.runtime.mjs` | `a9c6a0ed7cca10e369b4bcee66ef01ccc703c8e18cb513543d1144588368d8a2` | `3f6da8b002fd72b7baf740a01ee4f688c347a532dd51f4e6a3d2f7233e0d5450` |
| Front Entry | `/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/dist/index.js` | `94fa1d94c0e192ed5351ebc5fe602458577fa7b31c3cdebce926a4ae3114ccc4` | `9661702125ff18bd03a958c84431ab98d500db9bf2a86892546ac26992af88e3` |

Public HTTPS verification confirmed `https://admin.51dianzi.com/` HTML (`4c4c3a5e...`), `BusinessWorkbenchPage-sales-inbound-20261210-5bb54a003967564dca7acecc.js` (`5bb54a00...`), and `https://51dianzi.com/` (`HTTP 200`) all match bit-for-bit.

## Rollback

On ECS (`47.97.108.147`):

```bash
/opt/ops/sales-orders-inbound-link-20261210/rollback.sh
```
