# 实际发布记录

已于 2026-12-01T03:56:08.862553+00:00 完成限定 ECS 发布并取得持久 VERIFIED 回执，后续独立只读验证及实际 Nginx HTTPS 入口/新资源 hash 核验通过。

| 对象 | 实际 SHA-256 |
|---|---|
| front API | `0a6a7b9e4ef489dcc07868a3303e6435f3c895c8139139821d8854c344326dfc` |
| admin HTML | `2818aff579b7771fdb864556095fd9b61e9facb27ff79dace7acc5a7a72e739e` |
| admin API（不变） | `131651e4bfac454c55434f8e9b0ffe2597049aa527a5676defbc628320cafee4` |
| assets/BusinessWorkbenchPage-inventory-upload-b42cb52be1b0db3df89fdc14.js | `b42cb52be1b0db3df89fdc143c86a2184602edd0d6f39467c9896180f383a484` |
| assets/BusinessWorkbenchPage-inventory-upload-800b6e3abcb323697ab6b970.js | `800b6e3abcb323697ab6b9702adace0cf9dcd7d8351652c965a348e2e4ed571d` |

仅滚动重载 dianzi51 的190/193/194/200四实例；管理员191/192及所有无关worker的PID和状态不变。主站根页hash在前后健康检查中保持不变；后台根页HTTP200且hash匹配。原不可变资源未覆盖。备份、attempt和receipt位于服务器私有运维目录，未进仓库。

未执行生产库存、数据库迁移、支付或客户数据写入测试。真实原件仅在本地断网/离线测试使用，不进入Git及部署包。
