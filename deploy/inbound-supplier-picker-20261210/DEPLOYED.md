# Release 8 — 采购入库供应商系统选择与快捷录入 (`inbound-supplier-picker-20261210`)

## 发布与热修复摘要

- **初始发布**：`d89d2a1`（2026-12-10 16:58 +08:00）
- **热修复上线**：2026-12-10 17:05 +08:00（修复 `__i2_Dialog` 末尾挂载「录入供应商」弹窗时多出的一个右括号 `)` 导致的 `SyntaxError: Unexpected token ')'`，并移除原带语法错误的旧产物 `BusinessWorkbenchPage-inbound-supplier-20261210-ac6c3b745a13162ef2ec6d73.js`）
- **严格校验门禁**：全量 7.13MB 产物同时通过 `esbuild` (`format: esm, target: esnext`) 与 Node V8 `vm.SourceTextModule` 严格全量解析，以及 `__i2_SupplierPicker` + `__i2_Dialog` `vm.Script` 立即解析校验。
- **并行零冲突基线**：严格保留并行任务「销售页面」(`3d75225`, `BusinessWorkbenchPage-sales-stable-20261210-2262811580502e2caf43e3fc.js`) 与「个人中心」(`c861d22`) 全部代码，后端 `front/dist/index.js` 未做任何改动、未重启 PM2。

## 线上产物 SHA-256 校验（ECS 与公网 HTTPS 100% 一致）

| 文件 | 路径 / URL | 大小 | SHA-256 |
| --- | --- | --- | --- |
| `index.html` | `https://admin.51dianzi.com/` | 600,674 B | `0990810d6727ee02ea3d90c7edda50b54d5374fb697dba00e2632e1e40aa9e16` |
| `BusinessWorkbenchPage` | `https://admin.51dianzi.com/assets/BusinessWorkbenchPage-inbound-supplier-20261210-269237a7e9073260ee531ad2.js` | 7,133,161 B | `269237a7e9073260ee531ad2ccc798021881a526803641a75a8d38ad6be69cd1` |

## 生产回滚脚本

- ECS 回滚脚本（回滚至 Release 8 前基线 `c91cac5c...`）：`/opt/ops/inbound-supplier-picker-20261210/rollback.sh`
