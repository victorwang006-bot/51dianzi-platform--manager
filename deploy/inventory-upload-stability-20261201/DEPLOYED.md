# 客户库存上传第二轮：已上线

本轮于 `2026-12-01T12:24:19.932792+00:00` 完成限定发布，回执 `VERIFIED`；随后独立只读验证 `VERIFIED_READ_ONLY` 和 HTTPS 后台入口/两份资产验证 `HTTPS_ENTRY_ASSETS_VERIFIED_READ_ONLY` 均通过。构建 manifest 是不可变构建输入，其 BUILT_NOT_DEPLOYED 字段不是当前上线状态；实际状态以本发布记录和服务器 receipt 为准。

## 实际修复

上传、上下文检查、原批次核验均有有界等待与实际 AbortController。显示当前行、阶段和等待秒数，暂停取消传输并释放 busy。派发前保存 unknown 与原 UUID；恢复仅先核验正式原批次、完整冻结字段/CAS和回执，不重建成功行，不自动盲重试。处理中隐藏继续/查看按钮，暂停后再提供继续。Abort 不代表服务器事务回滚，未知结果始终沿用原 UUID 核验。

磐鸿原件被拒绝的真实原因是合法 Excel 打印设置 `xl/printerSettings/printerSettings1.bin` 被旧 .bin 全拒规则误判。现在按内容类型、关系、来源引用、DEVMODE/图片实际结构交叉白名单处理，内存解析副本剥离非单元格打印、图片和外链元数据；原字节、hash、原行 XML 不变。宏、OLE、ActiveX、DDE、执行型公式、加密、未知嵌入和 ZIP/XML 资源限制仍有效，错误明确到部件及原因。

截图所指旧批次实际已保存 477/477 条，history imported、477 条正式回执；保存耗时 289.022 秒。没有重传用户真实批次或写生产库存数据作为测试。磐鸿本轮只做原件校验验证，不声称代用户完成生产物料导入。

## 验证和发布范围

15 个受影响测试文件：430 passed、1 skipped（未提供另一旧原件环境）；TypeScript check 通过。两份真实原件原生探针：磐鸿 18632 bytes，英博 118276 bytes/477 数据行/954 缓存证据，无外部访问且原 bytes/hash 保留。两份现役客户端候选的原生队列探针均验证保留 8 行已成功、仅顺序处理 469 行余项、原 UUID 不变、无并发写入；探针为隔离替代提交，不调用生产 API。一次只读连接复核无 blocking。未做线上故障注入或新的整站浏览器端到端验收。

基于 2026-12-01 19:56 当前现役快照，两个客户模块各仅替换 B3/T6/Yv，前台 API 仅替换 checkedXlsx；正逆差量全文件逐字节一致。复用现役依赖、唯一校验错误类与原件恢复品牌，其他字节保留。按当前 hash CAS 切换、保留私有备份、旧 immutable 资产不删除。仅前台 API 四实例重载；管理员 API 和所有 worker 文件/PID 不变。生产数据库写入：false。

后台入口：https://admin.51dianzi.com/ 。上线后强制刷新页面并重新打开上传窗口；旧队列点击“恢复原批次”先同步实际回执，不要重新上传已完成的477条。

## 线上版本

- 前台 API SHA256：`3aeb2a8656736091666733b504c7a16c74346a4d265180e33a84c01109c61c24`
- 后台 HTML SHA256：`0aa793b79ccb4fb936a53295610bcfd9e62f29e8cd3884021fa9bb4ad07a134c`
- 管理员 API 保持：`131651e4bfac454c55434f8e9b0ffe2597049aa527a5676defbc628320cafee4`
- 客户模块 `assets/BusinessWorkbenchPage-inventory-upload-0fe6c088596585c99e0d1d33.js`：`0fe6c088596585c99e0d1d33a941adb38a1e7444e48ce41fac468adbd055ba43`
- 客户模块 `assets/BusinessWorkbenchPage-inventory-upload-e5d9240a42515639fc22aee8.js`：`e5d9240a42515639fc22aee807034d843f53368aa3045805df4799862441a088`

服务器私有发布目录：`/opt/ops/inventory-upload-stability-20261201/`，含 manifest、attempt、receipt、备份和限定控制器。源文件、构建器哈希已再次比对，与已上线候选一致；原件、凭据、生产批次完整记录和编译大包不进入 Git。
