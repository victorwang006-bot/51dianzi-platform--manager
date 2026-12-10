# 51电子网采购打包价上线记录

采购打包总价与销售到账回本功能已于 2026 年 12 月 10 日上线。最终发布的主站 API 正常，后台新增改价接口已接通，六个应用进程均在线。

正式入口：[采购入库工作台](https://admin.51dianzi.com/workbench/inbound)。该页面沿用后台账号登录和原有采购权限。

## 已上线的业务功能

批量导入的“本批设置”支持“按单价 / 整批打包价”。手动多物料录入支持“按单价 / 整单打包价”。打包模式隐藏逐行单价，保留料号空间，右侧汇总随总价、税务口径和采购费用联动。含税、未税切换会换算输入金额。

物料供应商默认继承顶部选择，单行可以覆盖。整批共用一个成本池，整批货款只在主单计入一次应付；非主单只保留自身供应商费用。多行创建后在主单登记付款，保留原批量接口不接收初始付款的约束。

打包销售仅以银行、现金实际到账判断回本，月结登记和预存不计入。每个池使用采购录入口径对应的固定总价，加原采购费用作为门槛，门槛不随关联销售单含税、未税口径改变。到账按支付日期、记录创建时间和支付 ID 排序，将超过成本门槛的金额分配给实际发生超额的到账记录。

纯打包订单未实现超额时，打包利润为零。混合订单先分别核算常规物料差价和打包实际超额，再按原规则合并扣除税费与销售费用。销售详情增加回本进度卡；销售列表没有增加“打包 / 混合”标签。

`inbound.updatePackageTotal` 支持修改打包总价，保留采购权限、版本校验、幂等请求、已付款保护和审计。销售列表、详情、财务预览及个人提成读取时按最新成本池动态重算。改价成功后，前端会失效采购、销售和个人中心的相关缓存。没有改写历史财务审计快照。

原有销售紧凑布局、入库单号跳转、供应商选择和个人中心采购绩效功能已保留。

## 测试与正式站验证

采购及成本权限回归为 7 个测试文件，112 项全部通过。销售回归为 8 个文件，262 项全部通过，其中共享打包算法实际执行 17 项，公司库存销售离线工厂执行 111 项。前端回归为 7 个文件，64 项全部通过，包含真实原生组件渲染和批量提交测试。

前端 `tsc --noEmit` 通过。平台全站类型检查仍有 14 条既有错误，本次销售和采购修改路径没有新增错误。选定回归共 438 项通过；没有将未执行的共享测试计入统计。

最终前端通过完整 AST、esbuild 与 V8 模块解析，47 个关键别名通过词法绑定检查。真实浏览器先在同域完整 import-map 下加载候选模块，再在正式后台 HTML 中确认新模块能够导入，默认导出为函数。

正式主站 `/api/trpc/auth.me` 返回 200。主站和后台的 `inbound.updatePackageTotal` 在无登录会话、携带正常同源请求头及主体选择头时均返回 401，路径存在且未执行匿名写入。主站、后台和新业务资源均返回 200。

后台浏览器会话未登录，未通过正式账号创建或修改真实订单。业务正向操作由组件和离线事务测试覆盖；生产验证未改动真实业务数据。

## 数据库与启动依赖

生产数据库已有 `inbound_package_pools`、`inbound_orders.packagePoolId` 及对应索引。安全迁移脚本的只读 `--check` 返回 `ready: true`、`planned: []`、`applied: 0`。本次没有执行 DDL 或回填历史订单。

首次滚动重启暴露了现有主站全量构建缺少默认技术参数 worker 文件的问题。回滚构建重启也受该问题影响。已使用服务器原有、哈希匹配的不可变 worker 补齐默认文件，恢复主站 API。最终发布脚本增加“不监听端口、不启动后台任务”的候选启动检查和双端接口检查，再切换前端入口。已有 OAuth 配置警告未改变，本次没有修改登录配置。

## 最终产物

主站入口 SHA256：`01511a4b9b3e25c59cb46d387eaa1c870ebe19bb4c862284f970a241ad15be94`。

后台服务入口 SHA256：`1c59571dd2f7f5ab84944d66aff31a08ee723937e957f04068234fc0a18e6ddd`。

后台 HTML SHA256：`ae101bf7307ce45bb5a0e93168d65cee158cf0a2357e142363f6e908d0d4d0b3`。

采购与销售运行时：`inboundPackage.89dfe5a75f4b4cec47663fb1.runtime.mjs`，SHA256 为 `89dfe5a75f4b4cec47663fb1204554d3d989bac43995f66c229b2dda436ec9b1`。

前端业务模块：`BusinessWorkbenchPage-inbound-package-20261210-6637f6b438e3c7df0ee48d73.js`，SHA256 为 `6637f6b438e3c7df0ee48d733b13592c7ff80af78d9f9d6de6d1908cb6eaac9c`。HTML 的 68 处引用和对应 import-map 作用域已同步更新。

源码位于 [平台仓库](https://github.com/victorwang006-bot/51dianzi-platform) 和 [后台仓库](https://github.com/victorwang006-bot/51dianzi-platform--manager)。平台实现提交为 [45f0e44f](https://github.com/victorwang006-bot/51dianzi-platform/commit/45f0e44f1d21ea31b64b4aa1775fef99a835bd64)。发布 manifest 随后台源码保存，生成的完整线上入口和运行时保留在服务器 stage 目录，没有将密钥或 node_modules 提交至仓库。

## 构建与回滚

本目录包含 `build_backend.mjs`、`build_frontend.mjs`、`patch_native.mjs`、`check_native_bindings.mjs`、`build_preflight.mjs`、`diagnose_startup.mjs` 和 `deploy_remote.sh`。构建器支持 `PLATFORM_REPO`、`LIVE_BASELINE_DIR`、`RELEASE_OUT_DIR`，使用发布前的原生入口快照和对应旧 BWP 构建，不能直接以已注入本次修改的入口再次打补丁。

服务器发布目录为 `/opt/ops/inbound-package-complete-20261210`，其中 `stage` 保存最终产物，`backup` 保存发布前的三个入口。需要回滚本次发布时，由服务器管理员执行：

```bash
bash /opt/ops/inbound-package-complete-20261210/rollback.sh
```

回滚后应以正常浏览器请求头检查主站 `/api/trpc/auth.me`，并确认六个应用进程在线。默认技术参数 worker 兼容文件应保留，否则发布前的全量构建也无法正常重启。
