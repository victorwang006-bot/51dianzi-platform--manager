# 采购打包总价前端交付

前端源码已完成批量与手动打包计价。生产仍使用原生 BWP，必须从最终源码重新调用 `patchNative`，不能使用前面临时生成的旧 hash。该脚本只做本地转换，不发布、不提交、不修改原有 `build_release.mjs`。

## Native 接线入口

`deploy/inbound-package-20261210/patch_native.mjs` 导出 `patchNative(bwp: string): string`。主代理的 `build_frontend.mjs` 可以直接调用。变更记录在 `patchNative.lastRecords`。它从实际业务 TSX 局部编译，不执行整站 Vite build。

脚本在实际基线 `BusinessWorkbenchPage-inbound-supplier-20261210-269237a7e9073260ee531ad2.js` 上验证过。替换真正的批量 `go` 与唯一 `__i2_Dialog`；调用者名称不变。源码模块装入懒加载缓存，React 子组件身份稳定，避免每次输入重建组件失焦。原 Excel 资产路径从基线提取并保留。

列表 `nextForm` 在保存快照前追加 `__ip_formValues(row)`。默认 `yo()` 增加 `pricingMode` 与 `packageTotalCost`。两份销售 native 模块均插入详情回本卡，并在编辑打包订单时要求使用新预估，避免沿用旧价格的成本基准。没有在列表加入打包/混合标签。

`native-inbound.js` 是打包金额和接口 helper，已由脚本注入采购 factory。它依赖该作用域现有 `d` / `__i2_*`，不包含请求、DOM 全局补丁或密钥。`check_native_bindings.mjs` 用 TypeScript checker 验证真正的词法绑定；不是仅做字符串存在断言。

最终本地候选可查看 `/home/ubuntu/work/inbound-package-patched-BWP.js`，但主代理应自行生成 manifest/hash 并采用自己的发布产物。推荐在生成后执行：

```bash
node deploy/inbound-package-20261210/check_native_bindings.mjs <候选BWP.js>
```

## 状态与请求字段

批量组件新增 `pricingMode: "unit" | "package"`、`packageTotalCost: string`。整批价放在 `bulkCreate` 顶层，行 `unitCost` 传 `null`，不会触发缺单价确认。隐藏的导入单价即便无效也不阻塞打包提交。表头映射和预览均隐藏单价，料号列加宽。

批量默认供应商由 `defaultSupplierName` 传入；未主动覆盖时会持续继承顶部变化。单行显式供应商优先，空行使用默认值。`defaultSupplierContact` 同样作提交默认。`onSummaryChange` 向手动编辑器右侧回传唯一批次汇总，`embeddedSummary` 隐藏重复侧栏。导入展开时手动保存按钮禁用，必须用批量确认按钮。

手动创建单行走 `create`，多行仍走 `bulkCreate`。包价顶层字段为 `pricingMode: "package"`、`packageTotalCost: number`、`unitCostBasis`、`taxRate`；不按行重复发送包价。含税/未税切换会换算输入总价并保留含税应付，改变税率则按当前输入口径重算。金额采用 BigInt，与后端六位金额、两位应付规则一致。

改单调用 `inbound.updatePackageTotal`，字段为 `inboundOrderId`、`packageTotalCost`、`unitCostBasis`、`taxRate`、`reason`、`requestId`，有可信版本时带 `version`。版本优先取 `costs.packagePool.version`，其次取列表 `packagePoolVersion`。不调用 `revisePackageTotal`。包价修改不再向逐行 update 重复传金额。其他修改第二步失败会明确提示包价已成功，并锁住再次保存。

多行接口保持原有“不接收初始付款”的约束：先未付款创建，之后在主单登记整批货款。非主单应付只包含该行供应商费用，不重复整批货款。单行创建仍支持原有初始付款。

列表需返回 `packagePoolId`、`packagePoolCode`、`packagePricingBasis`、`packageTaxRate`、`packageTotalCostTaxIncluded`、`packageTotalCostTaxExcluded`、`packagePoolVersion`、`packagePoolItemCount`、`packagePrimaryInboundOrderId` / `isPackagePrimaryRow`。成本字段按权限移除时，不展示总价，也不要求填写总价，资料编辑仍可保存。

销售详情从 `profitBreakdown.packageRecovery.pools` 展示成本池总成本、累计银行/现金实收、距回本差额、本单实收及本单打包差价。进度条封顶 100%，不把月结登记当现金。缺少授权返回时整卡隐藏。

## 业务源码与测试

既有改动集中在 `components/inbound/{BulkInboundForm,InboundOrderEditor}.tsx`、`InboundOrderEditor.css`、`pages/{InboundManagement,BusinessSalesOrdersPage}.tsx`、`lib/{inboundOrderEditorModel,inboundOrderMoney}.ts`、`shared/{inboundBulk,crmSalesOrders}.ts`。

新增 `components/inbound/BulkInboundForm.css`、`lib/inboundPackagePricing.ts`、`components/SalesPackageRecovery.{tsx,css}` 与共享回本类型 `shared/inboundPackagePricing.ts`。新测试为 `InboundPackageEntry.test.ts`、`InboundPackageNative.test.ts`、`inboundPackagePricing.test.ts`、`SalesPackageRecovery.test.ts`，销售页面既有测试补了一条列表无标签契约。

7 个选定测试文件、64 项全部通过，日志为 `/home/ubuntu/work/inbound-front-final-tests.log`。覆盖源码组件、BigInt 金额、真实 native wrapper 的 SSR 与 ReactDOM 批量提交、无成本权限、嵌入汇总、部分成功锁定、销售回本及旧功能回归。`tsc --noEmit` 通过；`git diff --check` 通过。最终 native 转换通过全量 TypeScript AST 解析，关键 aliases 通过真实词法绑定验证。词法证据为 `/home/ubuntu/work/native-inbound-bindings.log`。

补跑旧 `BulkInboundForm.documents.test.ts` 时，有一条旧用例仍尝试选择已移除的“第2行采购员”控件而失败。`git show HEAD` 确认该控件在改动前已被过滤，故没有为该旧测试恢复已取消的逐行采购员行为。该历史不一致与包价功能无关；其余 5 条文档测试通过。

## 发布顺序与职责

先确保后端 schema/migration 与 `inbound.updatePackageTotal` 可用，BFF / 平台委托白名单及权限允许该接口，再切换 HTML 指向新不可变资产。主代理负责完整构建 manifest、服务器接线、浏览器验收和生产发布。

前端代理没有修改 deploy 原发布器，没有 commit/push/SSH，也没有发布。工作树 `server/businessRouter.ts` 的新接口允许项由主代理处理，不应当作本前端代理改动回退。
