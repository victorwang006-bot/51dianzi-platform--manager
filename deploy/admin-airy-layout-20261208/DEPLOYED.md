# 后台 4 个列表页「轻量指标条 + 表格一体顶栏」改造发布记录

- 发布范围：纯静态前端发布（`admin.51dianzi.com`），未修改后端、数据库或 PM2 进程。
- 发布时间：2026-12-08
- 发布基线 `index.html` SHA-256：`a4f11ea8ab6f83447b1cd24c316ad80a27406976a4483815705104c7eb13cae1`
- 发布生效 `index.html` SHA-256：`492f0fa30092739440b2fbc9c6920953d7d753f43f0ff6df136d9308631cd722`（599,364 bytes）
- 远端回滚脚本：`/opt/ops/admin-airy-layout-20261208/rollback.sh`

## 覆盖页面与新增不可变资源

| 页面 | 改造要点 | 新资源路径 | SHA-256（前 16 位） |
| --- | --- | --- | --- |
| 平台订单 (`Orders.tsx`) | 独立四等分轻量指标条 + 表格内嵌顶栏（左侧下划线状态 Tab + 右侧搜索与图标刷新）+ 16px 呼吸间距 | `/assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/Orders-airy-8d47b5660895e1bffc7e1ac3.js` | `8d47b5660895e1bf` |
| 平台用户 (`PortalUsers.tsx`) | 独立五等分轻量指标条 + 表格内嵌顶栏（左列表计数 + 右侧搜索与图标刷新）+ 16px 呼吸间距 | `/assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/PortalUsers-airy-b88284610efd1e931b30b5bf.js` | `b88284610efd1e93` |
| 评价管理 (`Reviews.tsx`) | 合并为单张主表格卡片（左侧下划线状态 Tab + 右侧搜索与图标刷新），消除多余顶部卡片 | `/assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/Reviews-airy-723cdc79794f0a5a3f7aaa01.js` | `723cdc79794f0a5a` |
| 异常日志 (`ExceptionLogs.tsx`) | 独立五等分轻量指标条（24h 标签内嵌）+ 表格内嵌顶栏（左类型/时间筛选 + 右搜索与图标刷新） | `/assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/ExceptionLogs-airy-d32710e0b492e3eb095cdf56.js` | `d32710e0b492e3eb` |

## 校验结果

- `npx tsc --noEmit` 通过。
- `client/src/pages/Orders.ui.test.ts`（4/4）与 `server/portalUserModerationUiContract.test.ts` 中 `PortalUsers.tsx` 契约测试全部通过。
- 全部 4 个新不可变分包均通过 `node --input-type=module --check` 语法校验。
- 公网 HTTPS 校验：`https://51dianzi.com/`、`https://admin.51dianzi.com/` 及全部 4 个新分包均返回 HTTP 200 且 SHA-256 完全匹配。
