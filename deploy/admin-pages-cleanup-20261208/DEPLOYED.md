# 后台 9 个页面顶部布局优化与冗余文案清理发布记录

- 发布范围：纯静态前端发布（`admin.51dianzi.com`），未修改后端、数据库或 PM2 进程。
- 发布时间：2026-12-08
- 发布基线 `index.html` SHA-256：`77349d90ab521392f37c473665bc73e30aa177e5ef3ea0a2bc7e5e23813e22dc`
- 发布生效 `index.html` SHA-256：`a4f11ea8ab6f83447b1cd24c316ad80a27406976a4483815705104c7eb13cae1`（599,535 bytes）
- 远端回滚脚本：`/opt/ops/admin-pages-cleanup-20261208/rollback.sh`
- 既有改动保留：`PortalUsers-topbar-clean-40c560ea458d0cf48d8bcf3e.js` 与客户列表「批量操作」方案 A 均完整保留。

## 覆盖页面与新增不可变资源

| 页面 | 新资源路径 | SHA-256（前 16 位） |
| --- | --- | --- |
| 平台订单 (`Orders.tsx`) | `/assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/Orders-cleanup-d94915649d2b8c1de7c6486f.js` | `d94915649d2b8c1d` |
| 物料数据库 (`Materials.tsx`) | `/assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/Materials-cleanup-0a760a507337be929e907590.js` | `0a760a507337be92` |
| 评价管理 (`Reviews.tsx`) | `/assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/Reviews-cleanup-90c762f9947edb14f93f28ba.js` | `90c762f9947edb14` |
| 异常日志 (`ExceptionLogs.tsx`) | `/assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/ExceptionLogs-cleanup-c1b4bac044b43a6fda7325b0.js` | `c1b4bac044b43a6f` |
| 运营数据 (`Analytics.tsx`) | `/assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/Analytics-cleanup-9661a0f6f7df72ecd60fc740.js` | `9661a0f6f7df72ec` |
| 管理员账户 (`Admins.tsx`) | `/assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/Admins-cleanup-aa70ee876645c1248814340a.js` | `aa70ee876645c124` |
| 组织/团队管理 (`Organization.tsx`) | `/assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/Organization-cleanup-60f6f7232acd5c421b9621be.js` | `60f6f7232acd5c42` |
| 商户管理 (`Merchants.tsx`) | `/assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/Merchants-cleanup-afd44d4d46b507b27d951b3f.js` | `afd44d4d46b507b2` |
| 企业信息 + 员工操作记录 (BWP-A) | `/assets/BusinessWorkbenchPage-cleanup-463e5af798cfe32e7cd30dd4.js` | `463e5af798cfe32e` |
| 企业信息 + 员工操作记录 (BWP-B) | `/assets/BusinessWorkbenchPage-cleanup-a4382285402e0f03973c8fcd.js` | `a4382285402e0f03` |

## 校验结果

- `pnpm check` (`tsc --noEmit`) 通过。
- `Orders.ui.test.ts`、`siteAnalyticsAdminContract.test.ts`、`merchantScrollUiContract.test.ts` 共 14 项测试全部通过。
- 全部 10 个分包均通过 `node --input-type=module --check` 语法检查，6 组嵌入式 CSS 均通过 PostCSS 解析校验。
- 公网 HTTPS 校验：`https://51dianzi.com/`、`https://admin.51dianzi.com/` 及全部 10 个新分包均返回 HTTP 200 且 SHA-256 完全匹配。
