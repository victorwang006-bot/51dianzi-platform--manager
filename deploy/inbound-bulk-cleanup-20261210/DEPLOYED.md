# Release Record: `inbound-bulk-cleanup-20261210`

## Scope
- **页面范围**：`/workbench/inbound`（「新建采购入库」弹窗内「Excel 导入 / 粘贴批量入库」子区域）
- **改动内容**：
  1. 将外层「供应商与单据」已选的顶部 `采购员 *`（`form.buyerUserId`）实时透传给批量入库组件（`BulkInboundForm`），不再在批量入库页面重复设置采购员；「表头对应」、可下载模板及「3. 明细预览」表中移除「采购员」列，导入行与手动新增行自动继承上方所选采购员，并清除逐行采购员校验报错。
  2. 删除「2. 本批设置」下方的「工作表」下拉选择行，保留上传 Excel 后默认自动读取首个工作表的逻辑。
- **后端影响**：零后端改动，未触碰 `front/dist/index.js`，未重启 PM2。

## Conflict-Free Verification (Parallel「销售页面」Preserved)
- 构建基线严格采用并行「销售页面」最新线上版本 `sales-orders-cancel-any-20261210`（GitHub `921921d`）：
  - 基线 `admin/dist/public/index.html` SHA-256：`7edc85fe966ba4e07489279519648dd1addb87dc482670d3c5cec2ccad1901f4`
  - 基线 `BusinessWorkbenchPage-sales-cancel-20261210-5e71006c6dcb59f41fc6a2e8.js` SHA-256：`5e71006c6dcb59f41fc6a2e8fcf309fd42364970c25202bd06805e84f4b73a6e`
- 产物字节校验确认：`BulkInboundForm` 前 2.48 MB 与弹窗后 4,284,931 字节（含完整 `BusinessSalesOrdersPage` 与 `sales-orders-cancel-any-20261210` 改动）与基线 100% 字节一致。
- 远端发布脚本执行基线锁检查通过：`LIVE_BASELINE_MATCH_NO_CONFLICT`。

## Live Production Verification (`47.97.108.147` / `https://admin.51dianzi.com/`)
- 发布时间（UTC）：`2026-12-10T08:30Z`
- 线上 `admin/dist/public/index.html`：
  - SHA-256：`c49b6427609e6553bb51c4bb379223aed2cb7538e87e905a400909e0ef377148`
  - 公网 HTTPS 状态：`200`
- 线上 `admin/dist/public/assets/BusinessWorkbenchPage-inbound-bulk-20261210-0b41c2680b5bfffc9b04e31a.js`：
  - SHA-256：`0b41c2680b5bfffc9b04e31a43a135dd715a571f573d9a872363d9840732a8d8`
  - 大小：`7,118,241` 字节
  - 公网 HTTPS 状态：`200`
- ECS 一键回滚脚本：`/opt/ops/inbound-bulk-cleanup-20261210/rollback.sh`
