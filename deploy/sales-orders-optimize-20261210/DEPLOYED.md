# Sales Orders Optimization Deployment (`sales-orders-optimize-20261210`)

- **Deployed At (UTC)**: 2026-12-10T04:29:43Z
- **ECS Host**: `47.97.108.147` (`https://admin.51dianzi.com/` + `https://51dianzi.com/`)
- **Upstream Backend Commit (`victorwang006-bot/51dianzi-platform`, `main`)**: `c4ba835161c2929c62a3bf9daec9f5037d08249b`
- **Admin Manager Canonical Commit (`victorwang006-bot/51dianzi-platform--manager`, `main`)**: `5fbcb60` + this deployment record commit

## Verified Live Production SHA-256 Hashes

| Layer | Live Path | Baseline SHA-256 | Live Deployed SHA-256 |
| --- | --- | --- | --- |
| Admin HTML | `/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html` | `dd52272d9d6e6acb43e3dc071dc01869cf7e3c93480da82a71843a3e1c578bc0` | `a018b3e91f63610d2db974fe1ad59692c63308efc852f3b617aef14697a344c0` |
| Admin BWP Bundle | `/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/assets/BusinessWorkbenchPage-sales-opt-20261210-e0c88284381766b86cb84f00.js` | `0921daaa9928ff9857aa946f786af18db5c35321865b57f2921d953170987ec5` | `e0c88284381766b86cb84f000de83690028b2aa71ebcc266a2081f63bda5af30` |
| Admin BFF Contract | `/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin/runtime/salesRevise.contracts.20261210.c3281c8cc6546a16.runtime.mjs` | `0b01da40...` | `c3281c8cc6546a1683950ac69cb5055467b537ca1a6babd2fb963432f51386f8` |
| Admin BFF Entry | `/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin/dist/index.js` | `87549003d8b2f8ceff4fd8a60c4c0bbcaa5fbf30fc99a3d354e13af2f91fd3db` | `b9e12296f1a1073318ae42a278de50b3c99ab78555610423937c4d2212f98578` |
| Front Contract | `/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/runtime/salesRevise.contracts.20261210.c3281c8cc6546a16.runtime.mjs` | `674fe207...` | `c3281c8cc6546a1683950ac69cb5055467b537ca1a6babd2fb963432f51386f8` |
| Front CrmCompanyStock Runtime | `/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/runtime/CrmCompanyStock.20261210.a9c6a0ed7cca10e3.runtime.mjs` | `45115cda1f6e3fc320803e4550be97abdc8f5fb994e420971bfbe9b63563cf50` | `a9c6a0ed7cca10e369b4bcee66ef01ccc703c8e18cb513543d1144588368d8a2` |
| Front Entry | `/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/dist/index.js` | `19336ef6426ebdffc3638550f703430ce1c7c3fea80c9cdd96fd99b5975afb0b` | `94fa1d94c0e192ed5351ebc5fe602458577fa7b31c3cdebce926a4ae3114ccc4` |

## Rollback

On ECS (`47.97.108.147`):

```bash
/opt/ops/sales-orders-optimize-20261210/rollback.sh
```
