# 2026-12-10 业务工作台授权热修

19:04 完成正式发布。用户截图中的业务导航不可用和“未取得可用授权”已经在原生后台调用链中复现并修复。此热修保留采购打包、到账回本和既有业务入口，不修改前端 HTML。

## 故障原因与最小修复

后台只读 context 投影在签名 grant 中附加 `inventoryScopeWrite`，主站既有严格 schema 不接受此字段。真实后台账号当前绑定的签名请求返回 HTTP 400，导航因此返回 SERVICE_UNAVAILABLE。只读 context 不再附加命令路径的库存写证明；非 context 的库存写交集、主站严格 schema、签名、员工绑定、商户范围和权限核验均保持原规则。

新窄 runtime 重复创建企业 AsyncLocalStorage，个人业绩和个人提成读取不到主站已绑定企业，在真实多企业员工上返回 HTTP 412。构建器现在桥接主站原生企业请求上下文函数，并断言不再重复打包该模块。仍只替换原五个业务对象，不采用浏览器企业提示作为授权。

销售新增摘要使用 repeatable-read/read-only 事务，但模块 ACL 因事务存在 rollback 方法自动添加 FOR UPDATE，导致真实请求 HTTP 503。新增显式 ACL 锁模式，销售摘要传入 none；全部企业、员工、团队、客户和需求 ACL 保留。写策略默认继续自动锁定，写策略即使收到 none 也恢复锁定。

## 正式环境验收

复用正式后台原生函数、当前有效账号、真实员工绑定和唯一商户范围进行服务端诊断；没有创建浏览器登录会话。业务导航返回一个授权商户和十二个能力，上下文正常返回。主站 internalBusiness.context、crmSalesOrder.newInformationFacts、personalPerformance.summary、personalCommission.summary 均为 HTTP 200。修复前后三项读取分别从 503、412、412 恢复为 200。

两端新增改价路由的匿名请求仍返回 401。主站 auth.me、主站首页和后台首页均为 200；六个 PM2 进程 online。没有创建或修改业务订单；原上下文路由保留正常访问审计。

本次没有使用用户的浏览器登录态进行界面验收；用户刷新后台后可直接重试原工作台。

## 回归与范围

主站八组针对性测试 262 项通过，其中新增销售只读 ACL 测试 21 项；后台导航、上游协议和工作台投影四组测试 54 项通过；独立企业上下文桥接检查 17 项通过。主站 tsc 的十四条既有未修改文件诊断保留。

扩展测试中的旧静态路由/字符串断言、数据库 mock 和旧 schema 断言失败不纳入本次通过数量；相关原有文件未因本热修改动。新针对测试、构建 ESM 检查、git diff --check 和生产正向授权调用通过。

## 发布产物与回滚

主站入口 SHA-256：`ed9c901ef554b5324c2dfd418e96f98b6fcb952e18a10bd63e5c792952f531ae`。

后台入口 SHA-256：`4fb086b362ac1f990f4ef6fca83ff24c14eafd616f3905c04aeb8ba2ae7e3f1b`。

Runtime：`inboundPackage.67becf0ee0ebd5de166d2fe4.runtime.mjs`，完整 SHA-256 为 `67becf0ee0ebd5de166d2fe401ece13d117871677b5aa80ac958e7cc16553c8a`。

发布目录为 `/opt/ops/business-authorization-hotfix-20261210`，回滚脚本为该目录下的 `rollback.sh`。回滚恢复本热修前的采购打包版本；保留既有技术参数 worker 兼容文件。发布前及切换前均核对原入口哈希，并在失败时自动恢复备份。
