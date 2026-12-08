# customer-transfer-20261207 Production Release Record

- **Release Scope**: 51电子网真实后台 (`https://admin.51dianzi.com`) 客户负责人转移（单选与批量多选）、工具栏「智捷团队/客户范围」后移至更多筛选末尾（方案 A）、移除冗余「归档」筛选与操作入口，并修复既有 `transferCustomer` 中 `customer` 变量引用缺陷。
- **Deployed At (UTC)**: `2026-12-07T10:48:18.654239+00:00`
- **Owner Task**: `u6PoD5kntVZERJfdI9uWjb`
- **Database Writes**: `false`（保留既有数据库列与历史已归档客户只读兼容）

## Verified Live Artifact Hashes

| Target / Asset | Baseline SHA-256 | Deployed SHA-256 |
| --- | --- | --- |
| `/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/dist/index.js` | `e61c73f4996a4507268e1fa3efb38fd6c9e2b13b57f7f65b90a10b3151ef3d5e` | `a26eef3723e9a79a154b049c19bc5a1b1d69114ec9e32dcc6b2c37c32dda0aea` |
| `/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin/dist/index.js` | `81460ad129e95b7810db3159bc1617d97ef16f76f58906f01d0ec4ae1529efb4` | `87549003d8b2f8ceff4fd8a60c4c0bbcaa5fbf30fc99a3d354e13af2f91fd3db` |
| `/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html` | `cb2363ef4cb26371c0ec7fb8ba26dbebcb6e3f809491a7fcdb1d76c1202da958` | `82981c41d65a18d9aaeed044cc1a666e9a3b321e973a417e11cd21aa88eb2747` |
| `/assets/BusinessWorkbenchPage-customer-transfer-1c7d892c08c88670a71dabc5.js` | *(new immutable, r3)* | `1c7d892c08c88670a71dabc598b62c8fa16b64dd1a2bb31f5e4a0cc276d1b464` |
| `/assets/BusinessWorkbenchPage-customer-transfer-c2ce4e4062f2a9406b554f4f.js` | *(new immutable, r3)* | `c2ce4e4062f2a9406b554f4f9429eea1ebca719d4afb065863f478ccc4ffd2a5` |
| `/assets/customer-transfer-20261207-129f2929f6b62477418f7daa.css` | *(new immutable, r3)* | `129f2929f6b62477418f7daac66a690bd2bf2d70a678a05c99daa99df37d3966` |

### Revision 2 (Unread Badge Immediate Refresh & Active Detail Parity)

- Verified live backend end-to-end unread pipeline: both `customer.transfer` and `customer.batchTransfer` atomically invoke `__newInformationFront.recordCrmCustomerAssignmentFact(...)` into `admin_new_information_customer_assignments`, driving `customer.newInformationFacts` (`version: "created:<createdAt>|assigned:<assignmentId>"`, `historical: false`, no `actorKey`) so the new owner immediately receives the red 「未读」 badge (`AdminNewInformationRowBadge`), light-blue unread row highlight, top-nav badge count, and 「只看未读」 inclusion.
- Upgraded `CustomerList` (`vt`/`Jw`) and active `CustomerDetail` (`IM`) transfer `onSuccess` hooks to immediately trigger unread row refetch, top-nav summary refresh, and 「只看未读」 list refresh without waiting for the 15s background poll; also aligned active `CustomerDetail` (`IM`) header/modal to show direct 「转移负责人」 for original owner / team leader / super admin and remove 「归档客户」.

### Revision 3 (Scheme A Modal Redesign & Pinned Footer Fix)

- Fixed footer clipping caused by duplicate `.d51-transfer-modal { overflow: hidden }` CSS override by moving to a three-part flex column layout (pinned header, `min-height: 0; overflow-y: auto` body, permanently pinned footer).
- Redesigned transfer modal to Scheme A: de-boxed compact handoff header (`AMY.. → Jack`), 2-column compact staff grid with uppercase avatar initials and inline search icon, refined reason pills with single-line optional note input, and dynamic primary confirm button (`确认转移给 <target>` / `确认转移 N 个客户`).

## Runtime Verification

- `dianzi51` PM2 IDs `{190, 193, 194, 200}` smoothly reloaded and verified `online` (PIDs rotated to `504266, 504267, 504302, 504303`).
- `dianzi51-admin` PM2 IDs `{191, 192}` smoothly reloaded and verified `online` (PIDs rotated to `504338, 504351`).
- Local listener health: `127.0.0.1:3000` (`51dianzi.com`) HTTP 200; `127.0.0.1:3001` (`admin.51dianzi.com`) HTTP 200 matching deployed `index.html`.
- Public HTTPS verification: `https://admin.51dianzi.com/` and all 3 immutable assets verified HTTP 200 with exact SHA-256 integrity.

## Rollback

Backed up on ECS under `/opt/ops/customer-transfer-20261207/` (`backup-front.js`, `backup-admin.js`, `backup-admin.html`, `receipt.json`).

To roll back safely with CAS verification:

```bash
bash /opt/ops/customer-transfer-20261207/rollback.sh
```
