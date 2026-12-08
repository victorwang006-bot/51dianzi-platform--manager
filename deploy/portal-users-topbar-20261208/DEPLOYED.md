# Portal Users Topbar & Copy Cleanup — Production Release Record

- **Release Scope**: `portal-users-topbar-20261208`
- **Target**: `https://admin.51dianzi.com/` (`平台运营 > 基础资料 > 平台用户`, pure static frontend release; zero backend, DB, or PM2 changes)
- **Applied At (UTC)**: `2026-12-08T13:50:33Z`
- **ECS Host**: `47.97.108.147`
- **HTML Target**: `/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html`

## Changes

- Removed the empty `.aui-page-header` row (`data-admin-list-header="true"`, hidden heading/description copy `统计前台注册用户，并按后台权威开通状态区分普通用户与ERP用户。`, and isolated far-right refresh row) that caused a ~67px blank vertical gap below the breadcrumb.
- Removed the redundant yellow diagnostic banner (`ERP权限与后台企业绑定存在 X 项待核对：后台有绑定但主站未开通 Y 项，主站已开通但后台未绑定 Z 项。`).
- Unified the 5 user summary metrics (`注册用户` / `普通用户` / `ERP用户` / `今日注册` with parenthesized channel breakdown / `近7日登录`), search input, `搜索`, and `刷新` into one compact horizontal white toolbar card directly under the breadcrumb (gracefully wraps below `1120px`), and removed excess top padding on the table card.

## Checksums & Immutable Assets

| Artifact | SHA-256 | Size (bytes) |
| --- | --- | ---: |
| `index.html` (before) | `150aa2010e3cdded4d2f855093b8380cc43e7e19d4242e714ea36b32a65f81c8` | 602,829 |
| `index.html` (after) | `77349d90ab521392f37c473665bc73e30aa177e5ef3ea0a2bc7e5e23813e22dc` | 602,541 |
| `assets/20261106-one-click-review-images-v11-admin-4ebf4856da0f/PortalUsers-topbar-clean-40c560ea458d0cf48d8bcf3e.js` | `40c560ea458d0cf48d8bcf3e055f70a4525f60322a807a9d4ef21e9f9306de4e` | 27,414 |

## Verification

- TypeScript check: `pnpm check` (`tsc --noEmit`) — **PASSED**
- UI contract assertions in `server/frontendUserUiContract.test.ts` & `server/portalUserModerationUiContract.test.ts` for the streamlined topbar and removed copy — **PASSED**
- Static bundle build: `node deploy/portal-users-topbar-20261208/build-native.mjs` (exact inverse byte verification + `node --check` + PostCSS parse) — **PASSED**
- Remote apply & verify: `python3 /opt/ops/portal-users-topbar-20261208/release-remote.py apply` and `verify` — **VERIFIED**
- Public HTTPS verification: `https://admin.51dianzi.com/`, new `PortalUsers` chunk, and `https://51dianzi.com/` — **HTTP 200 & SHA-256 MATCH**

## Rollback

```bash
bash /opt/ops/portal-users-topbar-20261208/rollback.sh
```
