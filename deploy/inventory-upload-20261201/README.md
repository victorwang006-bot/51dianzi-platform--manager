# 客户原表上传修复（2026-12-01）

本次修复沿用用户既有 manager 仓库及 ECS。原文件留档不是正式库存入库；真实原件不进入 Git 或部署包，测试不调用生产库存写接口。

## 行为

原件恢复按企业/用户/客户、客户版本、模式、原文件 hash 与文件名隔离。确定 BAD_REQUEST 拒绝只释放拥有且匹配的局部记录；未知结果保留原 UUID，回选同文件继续恢复，不再阻止不同文件另行留档。旧全客户 global 恢复记录先复制并核验到对应局部键，再按原值比较后清理；损坏/冲突记录不覆盖。正式确认与队列的 batch、row UUID、版本和 CAS 防重复逻辑不变。

普通标准 `externalBook → file:///…xlsx` 外部工作簿引用在完整结构及安全检查后允许留档。原字节、SHA 与原 XML 证据保持不变；只向 SheetJS 传入移除外部链接元数据的内存解析副本，不访问本地/网络外部目标、不刷新或计算公式。宏、ActiveX、DDE/OLE、可执行嵌入、加密、ZIP/XML 结构和资源限制保留。HTTP 外部工作簿或普通外部超链接不在本次新增支持范围。

客户标准上传显式选择所选表或全部表。每表首行表头、未选表全部原行记录明确排除；合并展示行通过真实 sheetIndex/sheetName/rowNumber 绑定服务端 sourceRefs，不猜行。重复品牌列要求人工选择。缓存值仅作候选，映射公式字段须人工核实；缺失/错误缓存须手工补值或明确排除，不能静默当成功候选。UTF-8 CSV 使用文本解码，并统一合成表名为服务端 `CSV`。

## 证据

六个综合测试文件 251 passed / 1 skipped；父范围接线新增两项回归，CSV 额外回归。真实原件 118276 bytes，四表 104/269/61/43，共477数据行、954品牌缓存；断网原件测试通过，原生候选离线 probe 逐字节及同 SHA 通过。TypeScript 检查通过。一次只读连接复核指出的 emptyDraft ABI 与 CSV 合成表名问题均已定向修复。

## 增量发布

`build-native.mjs` 接受显式 `INVENTORY_LIVE_BASE` 和不存在的 `INVENTORY_NATIVE_OUT`，从当时实际服务器前台 API、后台 HTML 与两客户模块做 AST 精确差量。只替换客户 B3/T6/tk 与后端 reject/checkedXlsx/inspectCustomerUploadFile/service.parse/appendFile，并给 reject/appendFile 同一个确定校验错误类。没有新增运行时包依赖。自由变量/模块加载检查、正逆全字节差量和源码稳定性检查必须通过；其它字节保持不变。新资产按内容 hash 命名，旧资产不覆盖。

`probe-native.mjs <candidate front.js> <private original.xlsx>` 在隔离 VM 中只抽取文件校验声明，不启动生产入口、不连数据库。

`operate.py` 分为 stage / apply / verify。stage 仅固定哈希私有暂存，可有限重试。apply 持共享发布锁、核验当前哈希与四个前台实例、备份并原子替换 API/HTML，仅滚动重载 `dianzi51` 四实例；管理员 API 与无关进程保持。持久 attempt 防止未知切换重复提交；传输不明应只读检查 receipt。verify 只读核验回执、现场 hash、根页监听器及资源；原回退文件保存在服务器私有运维目录。

实际上线结果在完成后记录于仓库说明与任务最终回复；候选构建成功不等于上线成功。
