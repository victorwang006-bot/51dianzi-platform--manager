# 逻辑入库单构建器

构建器只在当前正式 baseline 上窄补采购 UI、平台 runtime 和固定 gateway。已完成 canonical 终编译、AST 范围证明及禁用身份的真实组件 SSR。线上发布状态见独立实施记录；SSR 不包含浏览器登录或视觉验收。

## 正式输入与产物目录

正式输入目录为 `/home/ubuntu/work/inbound-document-release/baseline`。四个固定哈希在 `common.mjs` 内：front ca82、admin 046、HTML 1d02、BWP 486。输入与固定哈希不符时立即停止。当前 runtime import 必须是 `inboundPackage.c884c26b04222816ef149f81.runtime.mjs`。

大产物默认写入 `/home/ubuntu/work/inbound-document-release/output`。`RELEASE_OUT_DIR` 可覆盖，但构建器拒绝把产物写进 manager/platform 源码或根工作目录。完整原生快照与临时分析日志位于 `/home/ubuntu/work/inbound-document-release/analysis`。

## 终编译命令

父代理确认 UI 源码、平台源码及最终 schema 一致后执行：

```bash
cd /home/ubuntu/work/manager
RELEASE_OUT_DIR=/home/ubuntu/work/inbound-document-release/output \
  node deploy/inbound-document-20261211/build_release.mjs --sources-ready
```

也可分别执行两个入口，使用相同的 `RELEASE_OUT_DIR`：

```bash
RELEASE_OUT_DIR=/home/ubuntu/work/inbound-document-release/output \
  node deploy/inbound-document-20261211/build_backend.mjs --sources-ready
RELEASE_OUT_DIR=/home/ubuntu/work/inbound-document-release/output \
  node deploy/inbound-document-20261211/build_frontend.mjs --sources-ready
```

仅分析而不编译：

```bash
node deploy/inbound-document-20261211/build_release.mjs --inspect
node deploy/inbound-document-20261211/test_structure.mjs
```

没有 `--sources-ready` 时，编译入口会明确报错。`--inspect` 不运行 esbuild 源码编译，也不写发布产物。

## 实际原生依赖

真正生效的采购 list 是嵌套工厂内的 `ha`，位置为当前 BWP 字符区间 2697669–2881059。外层 `sI` 先 return 到该工厂，后面的 list 是旧死代码。

| 用途 | AST 确认的原生表达式 |
| --- | --- |
| React | `d`，当前初始化 `d = He(qa())` |
| tRPC | `Ue`，引用本工厂 `__csLive["…/api/business-trpc::trpc"]` |
| 库存权限 hook | `ht` |
| 库存批次核对 action / form | `jn` / `qn` |
| 包编辑 dialog | `__i2_Dialog` |
| bulk | `go`，保留原函数，不重打 |
| 供应商快捷录入 | `__piLive.CustomerCreateForm` |
| Dialog primitives | `__piLive.uiDialog*` |
| 通知、业务 scope、买方候选、统一 UI | 当前同词法作用域的 `__csLive` 原生快照 |

`frontend-build-plan.json` 记录逐项源码 import 到原生表达式的对应关系。私有编译只包含完整 InboundManagement、完整 InboundOrderEditor 和必要入库私有 helper/物料组件。列表里的编辑器 import 桥接至真实 `__i2_Dialog`。公共 notification、identity、QueryClient 或 tRPC provider 均不编译复制。

`backend-native-imports.json` 是只读源码 AST 分析。当前额外出现的 db imports 是 `applyAdminCrmAccess` 与 `setCrmAccess`。它们可能被 tree-shaking 消除。终编译会从 emitted CJS 重新提取真正的 native 需求，合并进当前 native bridge object，再检查全 BWP/front 词法引用。若原生符号缺失，则停止构建，不复制数据库或 ALS 实例。

## 后端与 gateway

后端完整导出 `inboundRouter`、`crmSalesOrderRouter`、`companyStockService`、`personalPerformanceRouter`、`personalCommissionRouter`。构建器检查五个新 inbound methods 和各完整导出源码。db、adminDb、storage、trpc、enterpriseRequestContext 必须 external 桥接。

先只替换 current c884 runtime import 与当前 native bridge object，并证明逆恢复等于 ca82。然后调用父代理持有的 `patch_gateway.mjs`：`patchFrontGateway` 加固定 method IDs 与 read/write policies；`patchAdminGateway` 窄补 046 的 BFF routes 和 capabilities。最终 manifest 使用 old/new admin hashes，不再写 unchangedAdmin。

## 证明与验收范围

前端只替换 `ha` 和 `__i2_Dialog` 两个函数声明。全 ESM 解析、每个新增引用的 TypeScript 词法解析、所有未改区间哈希、完整 byte inverse restore 必须通过。当前 `uI` 商城 486 与两段 `__sv2_sales` 另做显式逐字节校验。bulk、native 快照、身份及通知桥接位于不可改区间。HTML 只替换正式 BWP asset URL，并做逆恢复。

`test_structure.mjs` 已通过 48 个当前 native 表达式的全词法解析、synthetic 窄补逆恢复及真实 React/QueryClient/tRPC provider harness。它没有编译 canonical 源码。终编译时 `smoke_provider.mjs` 加载实际生成的 list/dialog factories，要求两个真实组件均成功 SSR，并调用同一个真实 QueryClient 与 underlying tRPC client。smoke 无网络请求，无已登录身份；组件渲染失败或仅到达 provider 均不能通过。部署脚本再次检查这两份渲染证明。

成功后仓库外 output 目录包含新 front/admin、HTML、不可变 BWP、runtime，以及 backend/frontend/汇总 manifest。每份 manifest 记录 old/new hashes、native map、源码冻结哈希和逆恢复证明。浏览器交互、视觉表现、真实供应商检索、线上读写与部署仍由父代理验收。
