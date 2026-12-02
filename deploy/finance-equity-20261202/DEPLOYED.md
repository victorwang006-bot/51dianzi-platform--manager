# 实际上线记录

状态：VERIFIED。生产切换完成于2026-12-02 11:56:10（北京时间）；真实公共HTTPS域名验收于12:00完成，12/12通过，TLS验证保持开启。不是独立Demo发布。

代码源：`445a95245d265cd470719b796d25d13a65a6c521`，真实仓库main。后续维护文档提交不改变此次业务代码。

## 真实入口

平台运营 → 交易与服务 → 财务管理：`https://admin.51dianzi.com/operations/finance`。包含利润统计、收入销售成本、费用、工资、固定模板、年度核定、权益分配/发放台账及独立财务委派。个人中心 → 权益：`https://admin.51dianzi.com/profile?tab=equity`，只读取本人已核定数据。

第一次启动不导入样例数据。财务净收益、员工年度业绩与分配须经独立核定，员工页不把缺失记录伪装成已核定零元。

## 生产保护与变更

- 新增三个独立空表：finance_equity_years=0，finance_equity_grants=0，finance_equity_audits=0。无业务seed、无默认委派，真实业务写入测试0。
- 仅管理员PM2实例191/192重载，其他实例PID/状态/执行路径均未改。原runtime凭据文件未改。
- 后端只增加独立finance模块import与root financeEquity属性；原25个route及其他代码字节保护，前台API未变。
- 前端新增6个不可变资产，保护88个旧静态资产不改不删；HTML定点更新，现役个人资料及按订单提成原生工厂字节不变。独立顶栏与Dashboard均已接线，避免菜单被旧Profile-only selfAccount过滤器隐藏。
- 新API未认证返回401；现有auth.me可用；新页面和Profile页面HTTP200，三页HTML与6个新资产SHA256匹配固定发布包，主站HTTP200。
- 生产只读模块核验：超级管理员可读空账，普通员工仅本人，company workspace访问拒绝、公司名单/授权字段隐藏；读操作不产生years/grants/audit记录。

## 哈希

管理员API：`db453f149d83cffaa4c000071bcdb5f63bdf6556f9645b6b4c4e4e34273dc4db`。

管理员HTML：`cb2363ef4cb26371c0ec7fb8ba26dbebcb6e3f809491a7fcdb1d76c1202da958`。

前台API保持：`3aeb2a8656736091666733b504c7a16c74346a4d265180e33a84c01109c61c24`。

新增后端模块：`finance-equity-07f797f6f5048d036f7547798fe80a01a8ebcea74f1942d79d247447b0616035.mjs`。

私有生产备份及持久回执：`/opt/ops/finance-equity-20261202`。保留原API、HTML和runtime配置备份；任何回滚须检查当前CAS，禁止盲覆盖其他任务的新改动。apply已有持久attempt与VERIFIED回执，绝不重新apply；只读verify可执行。

## 质量证据与限制

最终pnpm check通过；后端42/42隔离测试（19领域、18本地事务、5schema）、最新财务/权益32项和个人资料/身份35项、新导航定向4项均通过。原生桥13/13，零网络、零生产IO；子域构建和根路径验证通过，仅QA不发布整包。宽导航回归17项旧失败已用原HEAD代码复现，不是本次引入。

除super外，包括旧finance/auditor角色都须显式新域委派。全员业绩首版采用有依据的完整真实名册手工年度核定，不伪造员工BFF身份、不从缺失接口补零。凭证为归档位置/编号文本，不冒充附件上传。CSV前端预览不是服务端最终合规证明，失败整批拒绝。付款是已付台账，不调用银行；未新增删除、反核定或取消已确认付款功能。
