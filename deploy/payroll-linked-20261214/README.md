# 正式工资：提成来源、其他及备注

目标为现有 `admin.51dianzi.com/operations/finance`，不是独立 `orderdemo` 发布。保留原紧凑界面、真实员工选择、新增/移除工资行、Excel、原复核及更正流程。没有固定 Jean / Jack / Yuki 的代码或示例工资。

## 数据口径

新增字段为年度 JSON 工资数据中的可选 `payrollOtherItems`、`payrollNote`、`payrollCommissionSources`，不设解析默认值，不要求 DDL，不回写历史记录。应发工资已包括提成及奖金/额外工资；报销不加应发，但增加实发与公司成本。个税和个人扣款之和仍不得超过应发工资。

来源按所选订单创建月展示，以真实员工绑定和持久责任 ID 归属。官方企业范围读取，银行/现金足额回款、真实逐项出货完成、完整历史政策/成本/审计证据后才关联金额。账期登记不当作回款，未知采购比例不计算，打包动态成本无法核实时不沿用旧快照。不推定跨月结算、已经发放或员工已审批权益。

来源保存及复核在原全局财务锁内核验，业务查询使用池级非锁定快照，不给实时订单加 SERIALIZABLE 共享锁。年度 JSON 中的来源快照构成跨年订单级 claims，待更正链与旧确认版本共用来源归属，防止重复计入。继承原样来源的更正草稿可先建立，但提交和批准仍须最新资格核验，不能借更正绕过。

## 构建及验证

基线位于私有工作目录 `/home/ubuntu/work/payroll-linked-20261214/baseline`，含实时 HTML、财务资源、admin index 和原 finance 运行时。可通过 `PAYROLL_WORK` 指定替代目录。

```sh
node deploy/payroll-linked-20261214/build.cjs
node deploy/payroll-linked-20261214/browser-check.cjs
bash -n deploy/payroll-linked-20261214/deploy_remote.sh
```

构建只替换真实财务资源的 `__financeGet` 和 admin index 的 finance import 字符串。复用原生 React、tRPC、QueryClient、身份、UI、已有 XLSX/Zod；保留原 imports/exports、HTML 外部字节、其余资源。manifest 保存逆恢复、未变字节、原生依赖解析、完整词法绑定检查和源码哈希。

`browser-check.cjs` 是只在私有临时目录生成的隔离内存测试页面，不进入生产资源，不连接真实业务写接口。正式环境由 `verify-read.cjs` 加载实际原生 appRouter / businessRouter，禁用临时模块启动 HTTP 服务，验证全部真实员工的来源查询、未经授权拒绝、订单/采购/通知读取，并比较前后财务 JSON 及审计指纹。验收不调用 mutate，不新增或确认真实工资。

## 发布与回滚

生产 staging 和备份位于 `/opt/ops/payroll-linked-20261214-HEtLx`。`deploy_remote.sh` 获取现有部署锁，核验实时哈希，安装内容寻址不可变资源，运行候选只读验证，备份后先切兼容后端并仅滚动 reload 两个 `dianzi51-admin` 进程，健康检查后原子切前端。使用正常浏览器 UA 避免 WAF 将 curl 识别为异常请求。最后核对公网 HTML/资源哈希及前台、nginx、其他进程 PID 不变。

脚本创建私有可执行 `rollback.sh`。旧后端使用严格 JSON schema，无法读取新增字段；因此回滚前必须由 `rollback-guard.cjs` 只读确认尚无新格式工资。若用户已保存新明细，禁止为了降级删除或回写工资数据，保留兼容后端并前向修复，不盲目回旧运行时。部署前的失败没有业务写入时可执行原子回滚。

已上线证明、最终候选 hash 和验证计数在完成后记录到同目录的 `release-proof.json`。不要将私钥、数据库连接串、登录凭证或真实财务证据写入该证明。
