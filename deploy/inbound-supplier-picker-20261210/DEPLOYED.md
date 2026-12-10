# Release Record: `inbound-supplier-picker-20261210`

本次发布针对后台 `/workbench/inbound` 中「新建/编辑采购入库」弹窗的「供应商与单据」区域进行改造，使采购供应商选择与「销售页面」保持一致的系统选择与快捷录入体验。原本自由输入的「供应商名称 *」文本框已替换为系统选择控件，点击后可在卡片内展开供应商检索面板，复用与销售订单完全一致的 `trpc.customer.context` 与 `trpc.customer.list`（`salesOrderPicker` 权限口径）接口，支持当前团队或全企业范围切换、按公司名称/联系人/电话搜索以及分页浏览，选中后自动带出主联系人与联系方式并保留可手动微调能力。

当系统内尚未录入目标供应商时，操作人可直接点击搜索栏右侧的「录入」按钮或在无匹配空态点击「录入“关键词”」，弹出与销售页面和首页一致的「录入供应商」表单弹窗（内嵌 `CustomerCreateForm`）。表单提交成功后会自动关闭弹窗、回填新录入的供应商名称，并同步拉取并填充该记录的主联系人与联系电话，同时刷新系统列表缓存。本次改动纯前端实现，未修改 `front/dist/index.js` 且未重启 PM2。

本次构建严格基于最新线上基线（包含并行「销售页面」`3d75225` 与「个人中心」`c861d22` 变更）进行，构建校验确认 `BulkInboundForm` 与「销售页面」所在尾部 4,286,297 字节与基线保持 100% 字节一致，远端发布时通过 `LIVE_BASELINE_MATCH_NO_CONFLICT` 校验后原子切换。线上验活结果及回滚信息如下表所示：

| 校验项 | 数值 / 状态 |
| --- | --- |
| 发布时间（UTC） | `2026-12-10T08:56Z` |
| 基线 `index.html` SHA-256 | `c91cac5c5bb450e85e7a151ae9f2973372494fdf407560826c30ccc6dc6f4071` |
| 基线 BWP 文件 | `BusinessWorkbenchPage-sales-stable-20261210-2262811580502e2caf43e3fc.js` |
| 线上 `index.html` SHA-256 | `f896c16948d6caf6787daf111cda9623ad0562e9632ca458f5aab4445fda311a`（HTTP 200） |
| 线上 BWP 文件 | `BusinessWorkbenchPage-inbound-supplier-20261210-ac6c3b745a13162ef2ec6d73.js`（7,133,162 字节，HTTP 200） |
| 线上 BWP SHA-256 | `ac6c3b745a13162ef2ec6d73a8d139b21bc02363719346dba5b27ecf18d54cab` |
| ECS 一键回滚脚本 | `/opt/ops/inbound-supplier-picker-20261210/rollback.sh` |
