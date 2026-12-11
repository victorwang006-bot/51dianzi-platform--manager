# 订单可靠性窄发布

本轮修复业务及商城订单阅读确认、业务订单刷新闪烁，移除业务订单详情的提成展示。个人中心继续使用原提成服务，按订单持久负责人ID归属；当前存储字段为 `crm_sales_orders.createdByUserId`，新增 `responsibleUserId/responsibleName` 语义别名。无 schema/migration，无历史订单或财务回写。

## 正式基线

默认基线目录为 `/home/ubuntu/work/orders-reliability-release/baseline`。构建器固定校验本轮正式版本，不能替换成较早的采购或库存快照。

| 文件 | SHA-256 |
| --- | --- |
| front-index.js | fe0b3a6282fdc644a61f8e6b658a4e13db86a9a284229951d96cfe656063930a |
| admin-index.js | 0466905256417bd3cc3a7d17f36d721f315371f606c35f1ee159d833ab12e35a |
| admin-index.html | 021ea71a960e15d456b1088440b8e19d9a8b6836676d0623251f56f83d977ef5 |
| BusinessWorkbenchPage-inbound-package-20261210-466efb68f23a9caa44cafa7e.js | 466efb68f23a9caa44cafa7e5745f6c7bd998fba5cae2dfb31273e052b30e709 |

## 构建

```bash
node --experimental-vm-modules deploy/orders-reliability-20261211/build_backend.mjs
node deploy/orders-reliability-20261211/build_frontend.mjs --inspect
# 业务源码及测试完成后：
node deploy/orders-reliability-20261211/build_frontend.mjs --sources-ready
```

默认输出目录 `/home/ubuntu/work/orders-reliability-release`。后端输出新不可变 inbound runtime、front-index.js、backend-manifest.json；后台入口保持046不变。前端输出新不可变BWP、admin-index.html、frontend-manifest.json。前端不写后端文件，后端不写页面文件。

后端 bundle 原五个路由/服务导出，DB、storage、原生tRPC及企业请求上下文均桥接当前原生实例，不复制ALS。惰性初始化中 `variable=require(...)` 的赋值也纳入原生依赖收集。主站只替换既有 inbound runtime import 与必要的原生bridge对象，逆向恢复必须与正式主站字节一致。客户库存008 runtime、其原生读取指针、原授权扩展和技术资料worker均保留。

前端完整编译两份销售页标记块及其共享金额模块、纯展示 `SalesPackageRecovery`；商城只替换唯一实际 `OutboundManagement` 原生函数。原生通知、React、UI、scope、QueryClient和provider均保持同实例，不另建通知registry。通知hook和scope从旧销售函数及实际商城函数AST推导，不猜压缩符号。所有其他页面、`__i2`采购函数和紧凑combobox代码保持字节不变。HTML只替换当前BWP地址。

依赖编译白名单限定为两页面、金额/回本模块、商城金额模块及纯日期/cart工具。CSS只允许两页面及回本组件。其他import必须桥接现网原生依赖；XLSX继续复用当前不可变asset。所有新增reference identifiers用全原生TypeScript lexical resolver检查，全部ESM通过Node及AST解析。源码编译前后hash必须一致；BWP三处替换和HTML地址替换都要通过完整逆向字节恢复。

## 只读验收

`diagnose_stage.cjs` 从候选主站剥离启动入口，在临时loopback开放 `internalBusiness.context/execute`，execute只允许列出的读取方法，不允许订单写入、库存写入或未读确认。后台仍使用真实有效账号、绑定、权限与HMAC转发，不伪造浏览器session。

`diagnose_orders_read.cjs` 验证完整物料及负责人别名、重复读取稳定、详情、真实非空分页、型号筛选、个人中心本人负责人提成和匿名拒绝。之后串行执行上轮 `diagnose_customer_stock_page.cjs`，验证客户级库存/批次、筛选翻页及跨客户隔离。私有身份参数由服务器上轮权限600的diagnostic.env读取，不纳入Git；真实日志只保存在服务器OPS。

## 正式切换与回滚

独立OPS为 `/opt/ops/orders-reliability-20261211`。`deploy_remote.sh` 使用现有全局部署锁，安装不可变runtime/BWP但不先切入口；校验正式基线、完整候选读取及旧库存回归后，备份主站入口和HTML。最后再次核对基线，原子切主站并滚动重载4个主站进程，后台2进程及046入口不变。正式读取、匿名拒绝与健康检查通过后，才原子切HTML。

失败自动恢复主站与HTML；独立 `rollback.sh` 保留旧版本，不覆盖上轮客户库存rollback。结束必须验证6个进程online、正式资源hash和HTTP、旧runtime与worker未变。

## 后续构建防覆盖

旧 `deploy/inbound-package-20261210/build_frontend.mjs` 默认转交本轮前端构建器，保留相同源码完成门禁和正式baseline校验。只有明确传入 `--replay-archived-baseline` 才能重放旧269采购快照；该模式用于归档分析，不用于当前生产发布。基线出现新版本时，应先重新获取并核对正式文件，再更新窄构建的版本约束，不能静默使用旧页面。

旧后端构建器的桥接采集也已覆盖惰性require赋值；本轮后端构建始终从当前platform源码生成，保留订单完整读取与本人负责人提成逻辑。

## 最终编译产物验收与前端收口

`verify_frontend.mjs` 对最终产物中两个销售块与实际商城函数分别执行合成原生bridge的React渲染烟测，确认物料/负责人、实际页面入口、编辑器及通知module/refs/scope/account参数。实际阅读/重试行为另由页面测试使用原通知hook、原BusinessScopeProvider和两个QueryClient验证。

商城外部动态XLSX导入通过ESM格式保留为浏览器原生 `import()`，再仅把生成的最终exports移入私有模块返回对象；禁止IIFE生成浏览器不存在的 `require()`。

主发布完成后还移除了保存修改确认窗口中的残留提成金额，毛利及净利润仍保留。`refine_frontend.mjs` 比较首次发布与最终BWP，反向替换两个销售块必须完整恢复首次发布字节；商城及其他代码不变，HTML仅替换BWP地址。它在现有全局锁下只切HTML、不修改/重载后端，备份并自动回滚HTML，验收HTTP资源、六进程和保留runtime。记录位于OPS的 `frontend-refinement-proof.json`，独立回滚脚本为 `rollback-frontend.sh`。编译前机制文件用于保存当时的AST审查，正式发行以最终frontend-manifest和refinement证明为准。
