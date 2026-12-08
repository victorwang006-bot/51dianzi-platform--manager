# Customer Batch Selection Mode (Scheme A) — Production Release Record

- **Release Scope**: `customer-batch-select-20261208`
- **Target**: `https://admin.51dianzi.com/` (pure static frontend release; zero backend, DB, or PM2 changes)
- **Applied At (UTC)**: `2026-12-08T13:34:05Z`
- **ECS Host**: `47.97.108.147`
- **HTML Target**: `/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html`

## UX Changes (Scheme A)

- **Default browse view**: Hides the leftmost row-selection checkbox column on「客户列表」so「客户名称」aligns cleanly to the left; displays an explicit「批量操作」toggle button in the top-right toolbar (next to「录入客户」) only when the current page has transferable customers.
- **Batch selection mode**: Clicking「批量操作」switches the table to 9-column mode (`data-batch-mode="true"`), reveals the leftmost checkbox column (header select-all + permission-gated per-row checkboxes), supports clicking row blank areas and `Shift + Click` range selection, suppresses accidental detail navigation on customer-name clicks, and displays a centered floating bottom action dock (`已选 X 项 | 全选本页/取消全选 | 清空 | 转移负责人 (X) | 退出`).
- **Clean exit**: Automatically exits batch selection mode (collapsing checkboxes and clearing selection) after a successful batch transfer, on clicking「退出 / 退出批量」, or on pressing `Esc`.
- **Untouched scopes**: Single-row「转移」action, transfer confirmation modal, and「库存列表 / 商城物料」remain untouched.

## Checksums & Immutable Assets

| Artifact | SHA-256 | Size (bytes) |
| --- | --- | ---: |
| `index.html` (before) | `f420532c859422ea4ea25abc53334c682e9b3cf9ba2f7e28684b3dfad7dd1b24` | 602,829 |
| `index.html` (after) | `150aa2010e3cdded4d2f855093b8380cc43e7e19d4242e714ea36b32a65f81c8` | 602,829 |
| `assets/BusinessWorkbenchPage-batch-select-8c032219f6f7897f96d4b653.js` | `8c032219f6f7897f96d4b653b6a9507dbe754464dfecfd44c8a07c9285b6a590` | 5,600,200 |
| `assets/BusinessWorkbenchPage-batch-select-88688c7074d250b67228218a.js` | `88688c7074d250b67228218a3ec67cb8868c30c74abd6682b0250f931a9dc5d8` | 7,031,599 |
| `assets/customer-batch-select-20261208-8c9fd99dd44f1281d96c7e89.css` | `8c9fd99dd44f1281d96c7e89ca7b29f25e408d1107f7bac7d0faa59628e85faf` | 21,364 |

## Verification

- Local source unit tests: `CustomerList.render.test.ts` (Scheme A default/batch mode, Shift range selection, Escape exit, permission gating, single/batch transfer, PostCSS scoping) — **PASSED**
- Local typecheck: `pnpm check` (`tsc --noEmit`) — **PASSED**
- Static bundle build: `node deploy/customer-batch-select-20261208/build-native.mjs` (exact inverse byte verification + `node --check` + PostCSS parse) — **PASSED**
- Remote apply & verify: `python3 /opt/ops/customer-batch-select-20261208/release-remote.py apply` and `verify` — **VERIFIED**
- Public HTTPS verification: `https://admin.51dianzi.com/`, all 3 new immutable assets, and `https://51dianzi.com/` — **HTTP 200 & SHA-256 MATCH**

## Rollback

```bash
bash /opt/ops/customer-batch-select-20261208/rollback.sh
```

The rollback script atomically restores `index.html` to `f420532c859422ea4ea25abc53334c682e9b3cf9ba2f7e28684b3dfad7dd1b24` (previous immutable assets remain intact on disk).
