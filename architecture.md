# 51电子网现有后台架构与本轮变更

沿用 React/TypeScript、tRPC、现有UI和业务网关。manager 为真实后台仓库，platform 为真实业务服务仓库；orderdemo 独立演示不参与本轮。不改变托管域名、认证或数据存储。

## 订单保存与快捷操作

右侧快捷入口以专用浅蓝描边按钮呈现，统一短文案“收款”“出货”；新单及有修改时的自动保存说明放在title，不延长常显文案。只替换对应按钮的文字、class及title，不改变register及保存/登记handler，不调整其他链接样式。

BusinessSalesOrdersPage 继续使用原 create/createCompanyStock/revise 保存链路。记录用户目标动作，完整保存订单及销售费用、读取服务端权威详情后，打开同一订单的 payOpen/shipOpen。保存和打开均受同一身份、代际、请求状态围栏；不能依据陈旧闭包中的 order/id/version执行。快捷入口不直接调用收款、出货写接口。

不确定创建或修改保留冻结payload/UUID及动作意图；只重试原请求，不另建订单。费用保存失败不自动续接收款出货；恢复后须确认全部内容已保存。既有修改原因、权限、库存批次及版本控制保持。

说明字段沿用500字限制并允许空白。删除必勾选后，前端不伪造已确认；后端需求订单及公司库存订单的create/preview允许省略或false，旧true保持原语义和请求哈希兼容，审计据实际输入记录。无DDL、无历史记录回写。

## 客户选择与消息

SalesCustomerPicker 保留context/actor/范围和关键词一致性校验，只在搜索时展示结果区域，真实结果自适应宽度并按必要分页。客户选择后沿用父级收起行为。

统一现有Sonner的底部位置、短成功时长和关闭功能，清除业务组件显式顶部配置；不新增Provider或消息实例。生产需核对真正装载的主资源，不以仅改未部署源文件作为完成。

## 保持采购与财务行为

InboundOrderEditor/BulkInboundForm 上轮统一明细结构、库位操作、计价税制、附件和采购员作用域保持。本轮两组件仅允许提示选项变动。

采购供应商修改继续使用原inbound.updateDocument完整事务，只提交成员id/revision及必要supplierName/note，并使用整单版本和固定UUID。保留原recordDocumentPayment收款方、金额校验及付款历史；本轮不修改已校正业务资料。

## 费用页与物料上传

EntriesPanel以kinds包含expense仅在费用页隐藏标题统计、长说明和CSV入口及弹窗；共享收入/销售成本面板仍保留CSV。TemplatesPanel只删除空模板长说明。费用表、手工操作、模板生成及工资Excel导出保持原链路，不改算法、后端权限或历史记录。生产只替换实际财务资源的六个JSX槽位，克隆原importmap scope并保留全部依赖；真实编译组件覆盖空态、有数据、只读与共享面板的DOM回归。

platform原生customerUploadPrivateStorage.checkedZip对Deflate(method=8)使用0x080e白名单，stored(method=0)保持0x0808，纠正把合法压缩选项bits1/2误判为危险条目的问题。加密、Zip64、CRC、本地头一致性、路径、宏/外链、解压限额仍按原规则拒绝。appendFile及storage.put继续共用同一inspectCustomerUploadFile，不绕过二次校验。原Excel仅在隔离检查器离线验收，不提交到Git或导入真实物料。

上传后端以实时front/dist/index.js为基线，只替换一个白名单表达式，其余字节经逆恢复证明不变。先以同一发布锁、SHA守卫、私有备份和原子替换上线，只滚动加载dianzi51，不重载admin；只读健康和业务验收通过后，再独立切换费用静态资源，第二步不重启任何进程。两个发布不并行，不全量构建覆盖其他热修复，不执行数据库迁移或业务写入。

## 工资来源与新增明细

PayrollPanel沿用原组件和fc-紧凑样式，只增加其他、备注列及来源/其他明细弹窗。真实员工列表、按月录入、原Excel、草稿保存、双人复核和更正版本保留，不接入独立orderdemo示例。新增字段作为现有finance_equity_years JSON中可选字段存储，不要求DDL或历史数据回填。

gross继续包含commission及工资性其他；net=gross+报销-tax-personal；公司成本为gross+employer+报销。可选新字段不设解析默认值，保留旧请求哈希和旧JSON语义。来源服务复用真实数据库注入与原admin会话及财务cap检查，不复制认证、DB或tRPC Provider；仅对白名单公司和真实staff binding读取订单。来源明细在原全局锁事务内核对资格、金额和跨年去重，保存可审计快照，已确认记录保持冻结。

工资上线以当前实时财务资源及finance独立后端模块为基线，原生共享实例桥接重编受影响财务组件，仅更换财务资源和后端finance模块import。其他生产JS、前台服务、nginx、进程配置、历史工资不变。后端兼容先行，候选只读验证后滚动加载admin，再切换前端；失败使用私有备份和基线哈希保护回滚。

## 发布策略

以2026-12-14采购付款入口上线后的实时HTML/工作台、实际主资源和front/admin API文件作为哈希基线。前端仅替换订单、客户选择、提示相关实际块，原生React、tRPC、QueryClient和通知注册保持同一个实例；其余字节通过逆恢复及未变分段证明保留。克隆新资源importmap scope并校验每条依赖解析。

后端仅修改客户确认协议、归一化及审计对应窄范围，优先精确差分，禁止覆盖原服务其他热修复。服务端先兼容新旧请求，再启用新前端；只滚动加载必要业务服务。发布用同一锁、基线漂移保护、私有备份和可执行回滚；上线前后只读业务与财务核对，不写测试业务数据。
