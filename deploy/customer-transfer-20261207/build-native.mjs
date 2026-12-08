#!/usr/bin/env node
/**
 * Surgical production patch builder for customer-transfer-20261207.
 * Preserves all unselected live bytes across:
 *   1. front/dist/index.js (transfer permissions, batchTransfer, transferTargets, canTransfer)
 *   2. admin/dist/index.js (customer.batchTransfer BFF route)
 *   3. BOTH live BusinessWorkbenchPage-*.js bundles (CustomerList + CustomerDetail + clean transfer modal)
 *   4. Additive scoped CSS (customer-transfer-20261207-<hash>.css)
 *   5. admin/dist/public/index.html (importmap updates + stylesheet link)
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const BASE = process.env.CUSTOMER_TRANSFER_LIVE_BASE || "/tmp/live-baseline-20261207";
const OUT = process.env.CUSTOMER_TRANSFER_OUT || "/tmp/customer-transfer-20261207-build";

assert(!fs.existsSync(OUT), `Output directory already exists (use a fresh path): ${OUT}`);

const EXPECTED_BASELINE = {
  front: "e61c73f4996a4507268e1fa3efb38fd6c9e2b13b57f7f65b90a10b3151ef3d5e",
  admin: "81460ad129e95b7810db3159bc1617d97ef16f76f58906f01d0ec4ae1529efb4",
  html: "cb2363ef4cb26371c0ec7fb8ba26dbebcb6e3f809491a7fcdb1d76c1202da958",
  asset0: {
    file: "BusinessWorkbenchPage-inventory-upload-0fe6c088596585c99e0d1d33.js",
    sha256: "0fe6c088596585c99e0d1d33a941adb38a1e7444e48ce41fac468adbd055ba43",
  },
  asset1: {
    file: "BusinessWorkbenchPage-inventory-upload-e5d9240a42515639fc22aee8.js",
    sha256: "e5d9240a42515639fc22aee807034d843f53368aa3045805df4799862441a088",
  },
};

function H(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function put(rel, content) {
  const target = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

function json(rel, value) {
  put(rel, JSON.stringify(value, null, 2) + "\n");
}

/**
 * Apply exact non-overlapping string replacements and verify inverse reconstruction
 * proves all unselected bytes are 100% untouched.
 */
function applyExactHunks(before, hunks, label) {
  const located = hunks.map(h => {
    const first = before.indexOf(h.old);
    assert(first !== -1, `[${label}] hunk "${h.name}" target not found`);
    if (!h.allowMultiple) {
      const second = before.indexOf(h.old, first + 1);
      assert(second === -1, `[${label}] hunk "${h.name}" matched multiple times (${first}, ${second})`);
    }
    return { ...h, start: first, end: first + h.old.length };
  });
  located.sort((a, b) => a.start - b.start);
  for (let i = 1; i < located.length; i++) {
    assert(
      located[i - 1].end <= located[i].start,
      `[${label}] overlapping hunks "${located[i - 1].name}" and "${located[i].name}"`,
    );
  }
  let after = "";
  let cursor = 0;
  const records = [];
  for (const h of located) {
    after += before.slice(cursor, h.start);
    const outStart = after.length;
    after += h.replacement;
    const outEnd = after.length;
    records.push({
      name: h.name,
      beforeStart: h.start,
      beforeEnd: h.end,
      afterStart: outStart,
      afterEnd: outEnd,
      beforeBytes: Buffer.byteLength(h.old),
      afterBytes: Buffer.byteLength(h.replacement),
    });
    cursor = h.end;
  }
  after += before.slice(cursor);

  // Inverse verification: reconstructing before from after using records must match byte-for-byte
  let reconstructed = "";
  let outCursor = 0;
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    const h = located[i];
    reconstructed += after.slice(outCursor, r.afterStart);
    reconstructed += h.old;
    outCursor = r.afterEnd;
  }
  reconstructed += after.slice(outCursor);
  assert.equal(reconstructed, before, `[${label}] inverse verification failed`);
  return { after, records };
}

// ============================================================================
// 1. Patch front-index.js
// ============================================================================
const frontBytes = fs.readFileSync(path.join(BASE, "front-index.js"));
assert.equal(H(frontBytes), EXPECTED_BASELINE.front, "front-index.js baseline SHA-256 mismatch");
const frontBefore = frontBytes.toString("utf8");
assert(Buffer.from(frontBefore).equals(frontBytes), "front-index.js must be valid UTF-8");

const FRONT_TRANSFER_HELPERS = `
function crmCustomerCanTransferWhere(scope, canManageAll, alias = "c") {
  const c = sql47.raw(alias);
  if (canManageAll) {
    return sql47\`\${c}.enterpriseId = \${scope.enterpriseId} AND \${c}.archivedAt IS NULL\`;
  }
  return sql47\`\${c}.enterpriseId = \${scope.enterpriseId} AND \${c}.archivedAt IS NULL AND (\${c}.assignedUserId = \${scope.actorUserId} OR EXISTS (
    SELECT 1 FROM enterprise_team_record_assignments transfer_assignment
    INNER JOIN enterprise_teams transfer_team ON transfer_team.id = transfer_assignment.teamId
      AND transfer_team.enterpriseId = transfer_assignment.enterpriseId AND transfer_team.status = 'active'
    INNER JOIN enterprise_team_members transfer_leader ON transfer_leader.enterpriseId = transfer_assignment.enterpriseId
      AND transfer_leader.teamId = transfer_assignment.teamId AND transfer_leader.userId = \${scope.actorUserId}
      AND transfer_leader.teamRole = 'leader'
    WHERE transfer_assignment.enterpriseId = \${c}.enterpriseId AND transfer_assignment.recordType = 'customer'
      AND transfer_assignment.recordId = \${c}.id
  ))\`;
}
async function loadCrmTransferTargets(db, scope) {
  const rows = resultRows(await db.execute(sql47\`
    SELECT em.userId,
           COALESCE(u.name, u.username, CONCAT('用户', u.id)) AS name
      FROM enterprise_members em
      INNER JOIN users u ON u.id = em.userId
      INNER JOIN enterprises e ON e.id = em.enterpriseId
     WHERE em.enterpriseId = \${scope.enterpriseId}
       AND em.status = 'active'
       AND u.loginDisabled = 0
       AND (
         (em.role = 'super_admin' AND em.userId = e.superAdminUserId)
         OR EXISTS (
           SELECT 1 FROM enterprise_member_permissions p
            WHERE p.enterpriseMemberId = em.id
              AND p.permissionKey IN (\${CUSTOMER_PERMISSION}, \${CUSTOMER_ALL_PERMISSION})
         )
       )
     ORDER BY em.userId
  \`));
  return rows.map((member) => ({
    userId: Number(member.userId),
    name: customerMemberDisplayName(scope.enterpriseId, Number(member.userId), member.name),
  }));
}
async function resolveCrmActorCanManageAll(db, scope) {
  const actor = resultRows(await db.execute(sql47\`
    SELECT em.id, em.role, em.status, u.loginDisabled, e.superAdminUserId
      FROM enterprise_members em
      INNER JOIN users u ON u.id = em.userId
      INNER JOIN enterprises e ON e.id = em.enterpriseId
     WHERE em.enterpriseId = \${scope.enterpriseId} AND em.userId = \${scope.actorUserId}
     LIMIT 1
  \`))[0];
  if (!actor || actor.status !== "active" || Boolean(actor.loginDisabled)) return false;
  if (actor.role === "super_admin" && Number(actor.superAdminUserId) === scope.actorUserId) return true;
  const perms = resultRows(await db.execute(sql47\`
    SELECT p.permissionKey FROM enterprise_member_permissions p
     WHERE p.enterpriseMemberId = \${actor.id} AND p.permissionKey = \${CUSTOMER_ALL_PERMISSION}
     LIMIT 1
  \`));
  return perms.length > 0;
}
async function enrichCustomerContextWithTransferTargets(scope, ctxResult) {
  const db = await requireDb6();
  const transferTargets = await loadCrmTransferTargets(db, scope);
  return { ...ctxResult, transferTargets };
}
async function enrichCustomerListWithCanTransfer(scope, listResult) {
  if (!listResult || !Array.isArray(listResult.items) || listResult.items.length === 0) return listResult;
  const ids = listResult.items.map((item) => Number(item.id)).filter((id) => Number.isSafeInteger(id) && id > 0);
  if (ids.length === 0) return listResult;
  const db = await requireDb6();
  const canManageAll = await resolveCrmActorCanManageAll(db, scope);
  const rows = resultRows(await db.execute(sql47\`
    SELECT c.id FROM crm_customers c
     WHERE c.id IN (\${sql47.join(ids.map((id) => sql47\`\${id}\`), sql47\`, \`)})
       AND \${crmCustomerCanTransferWhere(scope, canManageAll, "c")}
  \`));
  const transferableIds = new Set(rows.map((r) => Number(r.id)));
  return {
    ...listResult,
    items: listResult.items.map((item) => ({
      ...item,
      canTransfer: transferableIds.has(Number(item.id)),
    })),
  };
}
async function assertCrmCustomerTransferable(tx, scope, access2, customer2) {
  if (!customer2) {
    throw new TRPCError34({ code: "NOT_FOUND", message: "\\u5BA2\\u6237\\u4E0D\\u5B58\\u5728" });
  }
  if (customer2.archivedAt) {
    throw new TRPCError34({ code: "CONFLICT", message: "\\u5DF2\\u5F52\\u6863\\u5BA2\\u6237\\u4E0D\\u53EF\\u8F6C\\u79FB\\uFF0C\\u8BF7\\u5148\\u6062\\u590D" });
  }
  if (access2.canManageAll || Number(customer2.assignedUserId) === scope.actorUserId) {
    return;
  }
  const leaderRow = resultRows(await tx.execute(sql47\`
    SELECT 1 AS ok
      FROM enterprise_team_record_assignments a
      INNER JOIN enterprise_teams t ON t.id = a.teamId
        AND t.enterpriseId = a.enterpriseId AND t.status = 'active'
      INNER JOIN enterprise_team_members m ON m.enterpriseId = a.enterpriseId
        AND m.teamId = a.teamId AND m.userId = \${scope.actorUserId} AND m.teamRole = 'leader'
     WHERE a.enterpriseId = \${scope.enterpriseId}
       AND a.recordType = 'customer'
       AND a.recordId = \${Number(customer2.id)}
     LIMIT 1
  \`))[0];
  if (!leaderRow) {
    throw new TRPCError34({ code: "FORBIDDEN", message: "\\u4EC5\\u539F\\u8D1F\\u8D23\\u4EBA\\u3001\\u672C\\u7EC4\\u7EC4\\u957F\\u6216\\u8D85\\u7EA7\\u7BA1\\u7406\\u5458\\u53EF\\u8F6C\\u79FB\\u8BE5\\u5BA2\\u6237" });
  }
}
`;

const FRONT_OLD_GET_CUSTOMER_RETURN = `  return {
    customer: mapCustomer(customer2),
    followUps: followUps.map((row) => ({ ...row, id: Number(row.id), customerId: Number(row.customerId), authorUserId: Number(row.authorUserId), authorName: displayName(row.authorName, Number(row.authorUserId)), occurredAt: iso(row.occurredAt), createdAt: iso(row.createdAt), correctionOfId: row.correctionOfId == null ? null : Number(row.correctionOfId) })),
    audits: audits.map((row) => ({ ...row, id: Number(row.id), actorUserId: Number(row.actorUserId), actorName: displayName(row.actorName, Number(row.actorUserId)), createdAt: iso(row.createdAt) })),
    canManageAll: policy.write && policy.scope === "enterprise"
  };`;

const FRONT_NEW_GET_CUSTOMER_RETURN = `  const canManageAll = await resolveCrmActorCanManageAll(db, scope);
  const canTransferRow = resultRows(await db.execute(sql47\`
    SELECT 1 AS ok FROM crm_customers c
     WHERE c.id = \${id8} AND \${crmCustomerCanTransferWhere(scope, canManageAll, "c")}
     LIMIT 1
  \`))[0];
  const canTransfer = Boolean(canTransferRow);
  return {
    customer: { ...mapCustomer(customer2), canTransfer },
    followUps: followUps.map((row) => ({ ...row, id: Number(row.id), customerId: Number(row.customerId), authorUserId: Number(row.authorUserId), authorName: displayName(row.authorName, Number(row.authorUserId)), occurredAt: iso(row.occurredAt), createdAt: iso(row.createdAt), correctionOfId: row.correctionOfId == null ? null : Number(row.correctionOfId) })),
    audits: audits.map((row) => ({ ...row, id: Number(row.id), actorUserId: Number(row.actorUserId), actorName: displayName(row.actorName, Number(row.actorUserId)), createdAt: iso(row.createdAt) })),
    canManageAll: policy.write && policy.scope === "enterprise",
    canTransfer
  };`;

const FRONT_OLD_TRANSFER = `async function transferCustomer(scope, input) {
  if (!input.reason.trim()) throw new TRPCError34({ code: "BAD_REQUEST", message: "\\u8BF7\\u8F93\\u5165\\u8F6C\\u79FB\\u539F\\u56E0" });
  const db = await requireDb6();
  return db.transaction(async (tx) => {
    const access2 = await lockEnterpriseAndMembers(tx, scope);
    if (!access2.canManageAll) throw new TRPCError34({ code: "FORBIDDEN", message: "\\u9700\\u8981\\u5168\\u90E8\\u5BA2\\u6237\\u7BA1\\u7406\\u6743\\u9650" });
    await assertTargetHasCustomerPermission(tx, scope, access2, input.assignedUserId);
    const customer2 = assertCustomerAccess(await lockCustomer(tx, scope.enterpriseId, input.id), scope, true);
    await assertCrmCustomerPolicy(tx, scope, input.id, access2.policy, true);
    if (Number(customer2.version) !== input.version) throw new TRPCError34({ code: "CONFLICT", message: "\\u5BA2\\u6237\\u5DF2\\u88AB\\u5176\\u4ED6\\u4EBA\\u66F4\\u65B0\\uFF0C\\u8BF7\\u5237\\u65B0\\u540E\\u91CD\\u8BD5" });
    if (customer2.archivedAt) throw new TRPCError34({ code: "CONFLICT", message: "\\u5DF2\\u5F52\\u6863\\u5BA2\\u6237\\u4E0D\\u53EF\\u8F6C\\u79FB\\uFF0C\\u8BF7\\u5148\\u6062\\u590D" });
    if (Number(customer2.assignedUserId) === input.assignedUserId) return { success: true };
    await tx.execute(sql47\`
      UPDATE crm_customers SET assignedUserId = \${input.assignedUserId}, version = version + 1,
          updatedByUserId = \${scope.actorUserId}, updatedAt = \${CRM_NOW}
       WHERE enterpriseId = \${scope.enterpriseId} AND id = \${input.id}
    \`);
    await syncCrmCustomerAssignmentOwner(tx, scope.enterpriseId, input.id, input.assignedUserId);
await __newInformationFront.recordCrmCustomerAssignmentFact(tx, { ...scope, customerId: input.id,
    fromUserId: Number(customer.assignedUserId), toUserId: input.assignedUserId,
    customerVersion: Number(customer.version) + 1, assignmentKind: "transfer" });

    await insertAudit(tx, { enterpriseId: scope.enterpriseId, customerId: input.id, actorUserId: scope.actorUserId, action: "transferred", note: \`\\u8D1F\\u8D23\\u4EBA \${customer2.assignedUserId}\\u2192\${input.assignedUserId}\\uFF1B\${input.reason.trim()}\` });
    return { success: true };
  });
}`;

const FRONT_NEW_TRANSFER = `async function transferCustomer(scope, input) {
  const reason = input.reason.trim();
  if (!reason) throw new TRPCError34({ code: "BAD_REQUEST", message: "\\u8BF7\\u8F93\\u5165\\u8F6C\\u79FB\\u539F\\u56E0" });
  const db = await requireDb6();
  return db.transaction(async (tx) => {
    const access2 = await lockEnterpriseAndMembers(tx, scope);
    await assertTargetHasCustomerPermission(tx, scope, access2, input.assignedUserId);
    const customer2 = await lockCustomer(tx, scope.enterpriseId, input.id);
    await assertCrmCustomerTransferable(tx, scope, access2, customer2);
    if (Number(customer2.version) !== input.version) {
      throw new TRPCError34({ code: "CONFLICT", message: "\\u5BA2\\u6237\\u5DF2\\u88AB\\u5176\\u4ED6\\u4EBA\\u66F4\\u65B0\\uFF0C\\u8BF7\\u5237\\u65B0\\u540E\\u91CD\\u8BD5" });
    }
    if (Number(customer2.assignedUserId) === input.assignedUserId) return { success: true };
    const fromUserId = Number(customer2.assignedUserId);
    const nextVersion = Number(customer2.version) + 1;
    await tx.execute(sql47\`
      UPDATE crm_customers SET assignedUserId = \${input.assignedUserId}, version = version + 1,
          updatedByUserId = \${scope.actorUserId}, updatedAt = \${CRM_NOW}
       WHERE enterpriseId = \${scope.enterpriseId} AND id = \${input.id}
    \`);
    await syncCrmCustomerAssignmentOwner(tx, scope.enterpriseId, input.id, input.assignedUserId);
    await __newInformationFront.recordCrmCustomerAssignmentFact(tx, {
      ...scope,
      customerId: input.id,
      fromUserId,
      toUserId: input.assignedUserId,
      customerVersion: nextVersion,
      assignmentKind: "transfer"
    });
    await insertAudit(tx, {
      enterpriseId: scope.enterpriseId,
      customerId: input.id,
      actorUserId: scope.actorUserId,
      action: "transferred",
      note: \`\\u8D1F\\u8D23\\u4EBA \${fromUserId}\\u2192\${input.assignedUserId}\\uFF1B\${reason}\`
    });
    return { success: true };
  });
}
async function batchTransferCustomers(scope, input) {
  const reason = input.reason.trim();
  if (!reason) throw new TRPCError34({ code: "BAD_REQUEST", message: "\\u8BF7\\u8F93\\u5165\\u8F6C\\u79FB\\u539F\\u56E0" });
  const uniqueMap = new Map();
  for (const item of input.items) {
    if (!uniqueMap.has(item.id)) uniqueMap.set(item.id, item);
  }
  const items = Array.from(uniqueMap.values()).sort((a, b) => a.id - b.id);
  if (items.length === 0 || items.length > 100) {
    throw new TRPCError34({ code: "BAD_REQUEST", message: "\\u5355\\u6B21\\u6279\\u91CF\\u8F6C\\u79FB\\u652F\\u6301 1 \\u81F3 100 \\u4E2A\\u5BA2\\u6237" });
  }
  const db = await requireDb6();
  return db.transaction(async (tx) => {
    const access2 = await lockEnterpriseAndMembers(tx, scope);
    await assertTargetHasCustomerPermission(tx, scope, access2, input.assignedUserId);
    const locked = [];
    for (const item of items) {
      const customer2 = await lockCustomer(tx, scope.enterpriseId, item.id);
      await assertCrmCustomerTransferable(tx, scope, access2, customer2);
      if (Number(customer2.version) !== item.version) {
        throw new TRPCError34({ code: "CONFLICT", message: \`\\u5BA2\\u6237\\u300C\${customer2.name ?? item.id}\\u300D\\u5DF2\\u88AB\\u5176\\u4ED6\\u4EBA\\u66F4\\u65B0\\uFF0C\\u8BF7\\u5237\\u65B0\\u540E\\u91CD\\u8BD5\` });
      }
      locked.push(customer2);
    }
    const transferredIds = [];
    let skippedCount = 0;
    for (const customer2 of locked) {
      const cid = Number(customer2.id);
      const fromUserId = Number(customer2.assignedUserId);
      if (fromUserId === input.assignedUserId) {
        skippedCount += 1;
        continue;
      }
      const nextVersion = Number(customer2.version) + 1;
      await tx.execute(sql47\`
        UPDATE crm_customers SET assignedUserId = \${input.assignedUserId}, version = version + 1,
            updatedByUserId = \${scope.actorUserId}, updatedAt = \${CRM_NOW}
         WHERE enterpriseId = \${scope.enterpriseId} AND id = \${cid}
      \`);
      await syncCrmCustomerAssignmentOwner(tx, scope.enterpriseId, cid, input.assignedUserId);
      await __newInformationFront.recordCrmCustomerAssignmentFact(tx, {
        ...scope,
        customerId: cid,
        fromUserId,
        toUserId: input.assignedUserId,
        customerVersion: nextVersion,
        assignmentKind: "transfer"
      });
      await insertAudit(tx, {
        enterpriseId: scope.enterpriseId,
        customerId: cid,
        actorUserId: scope.actorUserId,
        action: "transferred",
        note: \`\\u6279\\u91CF\\u8F6C\\u79FB \\u8D1F\\u8D23\\u4EBA \${fromUserId}\\u2192\${input.assignedUserId}\\uFF1B\${reason}\`
      });
      transferredIds.push(cid);
    }
    return {
      success: true,
      transferredCount: transferredIds.length,
      skippedCount,
      targetUserId: input.assignedUserId,
      transferredIds
    };
  });
}`;

const frontResult = applyExactHunks(
  frontBefore,
  [
    {
      name: "inject-transfer-helpers",
      old: "async function getCustomerContext(scope) {",
      replacement: FRONT_TRANSFER_HELPERS + "\nasync function getCustomerContext(scope) {",
    },
    {
      name: "getCustomer-canTransfer",
      old: FRONT_OLD_GET_CUSTOMER_RETURN,
      replacement: FRONT_NEW_GET_CUSTOMER_RETURN,
    },
    {
      name: "transferCustomer-and-batchTransferCustomers",
      old: FRONT_OLD_TRANSFER,
      replacement: FRONT_NEW_TRANSFER,
    },
    {
      name: "batchTransferSchema",
      old: `var transferSchema = idSchema.extend({
  version: z35.number().int().positive(),
  assignedUserId: z35.number().int().positive(),
  reason: z35.string().trim().min(1, "\\u8BF7\\u8F93\\u5165\\u8F6C\\u79FB\\u539F\\u56E0").max(500)
});`,
      replacement: `var transferSchema = idSchema.extend({
  version: z35.number().int().positive(),
  assignedUserId: z35.number().int().positive(),
  reason: z35.string().trim().min(1, "\\u8BF7\\u8F93\\u5165\\u8F6C\\u79FB\\u539F\\u56E0").max(500)
});
var batchTransferSchema = z35.object({
  items: z35.array(z35.object({
    id: z35.number().int().positive(),
    version: z35.number().int().positive()
  })).min(1).max(100),
  assignedUserId: z35.number().int().positive(),
  reason: z35.string().trim().min(1, "\\u8BF7\\u8F93\\u5165\\u8F6C\\u79FB\\u539F\\u56E0").max(500)
});`,
    },
    {
      name: "customerRouter-context-enrich",
      old: `context: customerProcedure.query(({ ctx }) => __customerPicker20261117.getCustomerContext(scopeFor(ctx))),`,
      replacement: `context: customerProcedure.query(async ({ ctx }) => enrichCustomerContextWithTransferTargets(scopeFor(ctx), await __customerPicker20261117.getCustomerContext(scopeFor(ctx)))),`,
    },
    {
      name: "customerRouter-list-enrich",
      old: `list: customerProcedure.input(__customerPicker20261117.customerListInputSchema).query(({ ctx, input }) => __customerPicker20261117.listCustomers(scopeFor(ctx), input)),`,
      replacement: `list: customerProcedure.input(__customerPicker20261117.customerListInputSchema).query(async ({ ctx, input }) => enrichCustomerListWithCanTransfer(scopeFor(ctx), await __customerPicker20261117.listCustomers(scopeFor(ctx), input))),`,
    },
    {
      name: "customerRouter-batchTransfer",
      old: `transfer: customerProcedure.input(transferSchema).mutation(({ ctx, input }) => transferCustomer(scopeFor(ctx), input))\n});`,
      replacement: `transfer: customerProcedure.input(transferSchema).mutation(({ ctx, input }) => transferCustomer(scopeFor(ctx), input)),\n  batchTransfer: customerProcedure.input(batchTransferSchema).mutation(({ ctx, input }) => batchTransferCustomers(scopeFor(ctx), input))\n});`,
    },
    {
      name: "delegation-method-ids",
      old: `  "customer.archive",\n  "customer.restore",\n  "customer.transfer",\n  "customer.createMulti",`,
      replacement: `  "customer.archive",\n  "customer.restore",\n  "customer.transfer",\n  "customer.batchTransfer",\n  "customer.createMulti",`,
    },
    {
      name: "delegation-capabilities",
      old: `  "customer.archive",\n  "customer.restore",\n  "customer.transfer",\n  "customerDemand.save",`,
      replacement: `  "customer.archive",\n  "customer.restore",\n  "customer.transfer",\n  "customer.batchTransfer",\n  "customerDemand.save",`,
    },
  ],
  "front-index.js",
);

put("package/after-front.js", frontResult.after);
execFileSync(process.execPath, ["--check", path.join(OUT, "package/after-front.js")]);
json("evidence/front.json", {
  beforeSha256: H(frontBytes),
  afterSha256: H(frontResult.after),
  patches: frontResult.records,
  inverseVerified: true,
  nodeCheckPassed: true,
});

// ============================================================================
// 2. Patch admin-index.js
// ============================================================================
const adminBytes = fs.readFileSync(path.join(BASE, "admin-index.js"));
assert.equal(H(adminBytes), EXPECTED_BASELINE.admin, "admin-index.js baseline SHA-256 mismatch");
const adminBefore = adminBytes.toString("utf8");
assert(Buffer.from(adminBefore).equals(adminBytes), "admin-index.js must be valid UTF-8");

const adminResult = applyExactHunks(
  adminBefore,
  [
    {
      name: "customerBusinessRouter-batchTransfer",
      old: `    restore: businessMutation("customer.restore", "customers"),\n    transfer: businessMutation("customer.transfer", "customers")\n});`,
      replacement: `    restore: businessMutation("customer.restore", "customers"),\n    transfer: businessMutation("customer.transfer", "customers"),\n    batchTransfer: businessMutation("customer.batchTransfer", "customers")\n});`,
    },
  ],
  "admin-index.js",
);

put("package/after-admin.js", adminResult.after);
execFileSync(process.execPath, ["--check", path.join(OUT, "package/after-admin.js")]);
json("evidence/admin.json", {
  beforeSha256: H(adminBytes),
  afterSha256: H(adminResult.after),
  patches: adminResult.records,
  inverseVerified: true,
  nodeCheckPassed: true,
});

// ============================================================================
// 3. Build shared self-contained React modal component for BOTH frontend bundles
// ============================================================================
const MODAL_HELPER_CODE = `
function __D51CustomerTransferModal20261207(props) {
  const { open, onOpenChange, customers, targets, onSuccess, trpcClient, toastApi } = props;
  const h = c.createElement;
  const [searchText, setSearchText] = c.useState("");
  const [targetUserId, setTargetUserId] = c.useState(null);
  const [selectedPreset, setSelectedPreset] = c.useState("\\u5458\\u5DE5\\u79BB\\u804C");
  const [customNote, setCustomNote] = c.useState("");
  const [errorMsg, setErrorMsg] = c.useState("");
  const transferMutation = trpcClient.customer.transfer.useMutation();
  const batchTransferMutation = trpcClient.customer.batchTransfer.useMutation();
  const submitting = transferMutation.isPending || batchTransferMutation.isPending;
  const avatarInitial = (name) => {
    const cleaned = String(name || "").trim();
    return cleaned ? cleaned.slice(0, 1).toUpperCase() : "?";
  };

  const isSingle = customers.length === 1;
  const singleCustomer = isSingle ? customers[0] : null;
  const PRESETS = ["\\u5458\\u5DE5\\u79BB\\u804C", "\\u5C97\\u4F4D\\u8C03\\u6574", "\\u5BA2\\u6237\\u91CD\\u65B0\\u5206\\u914D", "\\u4E34\\u65F6\\u4EE3\\u8DDF"];

  const customerKey = customers.map((item) => item.id).join(",");
  c.useEffect(() => {
    if (!open) return;
    setSearchText("");
    setTargetUserId(null);
    setSelectedPreset("\\u5458\\u5DE5\\u79BB\\u804C");
    setCustomNote("");
    setErrorMsg("");
  }, [open, customerKey]);

  c.useEffect(() => {
    if (!open) return;
    const onKey = (ev) => {
      if (ev.key === "Escape" && !submitting) onOpenChange(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, submitting, onOpenChange]);

  const sourceOwners = c.useMemo(() => {
    const map = new Map();
    for (const item of customers) {
      const prev = map.get(item.assignedUserId);
      if (prev) prev.count += 1;
      else map.set(item.assignedUserId, { id: item.assignedUserId, name: item.assignedName || ("\\u7528\\u6237" + item.assignedUserId), count: 1 });
    }
    return Array.from(map.values());
  }, [customers]);

  const gradeStats = c.useMemo(() => {
    const counts = { A: 0, B: 0, C: 0, D: 0 };
    for (const item of customers) {
      if (item.grade in counts) counts[item.grade] += 1;
    }
    return counts;
  }, [customers]);

  const eligibleTargets = c.useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return (targets || []).filter((member) => {
      if (isSingle && singleCustomer && member.userId === singleCustomer.assignedUserId) return false;
      if (!q) return true;
      return String(member.name || "").toLowerCase().includes(q) || String(member.userId).includes(q);
    });
  }, [targets, isSingle, singleCustomer, searchText]);

  const selectedTarget = c.useMemo(
    () => (targets || []).find((m) => m.userId === targetUserId) || null,
    [targets, targetUserId],
  );

  const sameOwnerSkipCount = c.useMemo(() => {
    if (!targetUserId || isSingle) return 0;
    return customers.filter((item) => item.assignedUserId === targetUserId).length;
  }, [customers, targetUserId, isSingle]);

  const effectiveTransferCount = Math.max(0, customers.length - sameOwnerSkipCount);
  const canConfirm = Boolean(selectedTarget) && !submitting && (isSingle || effectiveTransferCount > 0);

  if (!open) return null;

  const formatErr = (err) => {
    if (err && typeof err === "object" && "message" in err && typeof err.message === "string" && err.message.trim()) {
      return err.message;
    }
    return "\\u8F6C\\u79FB\\u5931\\u8D25\\uFF0C\\u8BF7\\u7A0D\\u540E\\u91CD\\u8BD5";
  };

  const handleConfirm = async () => {
    if (submitting || customers.length === 0) return;
    setErrorMsg("");
    if (!targetUserId || !selectedTarget) {
      setErrorMsg("\\u8BF7\\u5148\\u9009\\u62E9\\u63A5\\u624B\\u9500\\u552E\\u8D1F\\u8D23\\u4EBA");
      return;
    }
    const note = customNote.trim();
    const reason = note ? selectedPreset + "\\uFF1A" + note : selectedPreset;
    try {
      if (isSingle && singleCustomer) {
        await transferMutation.mutateAsync({
          id: singleCustomer.id,
          version: singleCustomer.version,
          assignedUserId: targetUserId,
          reason,
        });
        toastApi && toastApi.success && toastApi.success("\\u5DF2\\u5C06\\u300C" + singleCustomer.name + "\\u300D\\u8F6C\\u79FB\\u7ED9 " + selectedTarget.name);
        onOpenChange(false);
        if (onSuccess) await onSuccess({ transferredCount: 1, skippedCount: 0, targetName: selectedTarget.name });
      } else {
        const res = await batchTransferMutation.mutateAsync({
          items: customers.map((item) => ({ id: item.id, version: item.version })),
          assignedUserId: targetUserId,
          reason,
        });
        const msg = res.transferredCount > 0
          ? res.skippedCount > 0
            ? "\\u5DF2\\u5C06 " + res.transferredCount + " \\u4E2A\\u5BA2\\u6237\\u8F6C\\u79FB\\u7ED9 " + selectedTarget.name + "\\uFF08\\u8DF3\\u8FC7 " + res.skippedCount + " \\u4E2A\\u539F\\u8D1F\\u8D23\\u5BA2\\u6237\\uFF09"
            : "\\u5DF2\\u5C06 " + res.transferredCount + " \\u4E2A\\u5BA2\\u6237\\u8F6C\\u79FB\\u7ED9 " + selectedTarget.name
          : "\\u6240\\u9009\\u5BA2\\u6237\\u5747\\u5DF2\\u7531 " + selectedTarget.name + " \\u8D1F\\u8D23\\uFF0C\\u65E0\\u9700\\u91CD\\u590D\\u8F6C\\u79FB";
        toastApi && toastApi.success && toastApi.success(msg);
        onOpenChange(false);
        if (onSuccess) await onSuccess({ transferredCount: res.transferredCount, skippedCount: res.skippedCount, targetName: selectedTarget.name });
      }
    } catch (error) {
      setErrorMsg(formatErr(error));
    }
  };

  const modalNode = h("div", {
    className: "d51-transfer-backdrop",
    role: "presentation",
    onMouseDown: (ev) => {
      if (ev.target === ev.currentTarget && !submitting) onOpenChange(false);
    },
  },
    h("div", {
      className: "d51-transfer-modal",
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": "d51-transfer-modal-title",
    },
      h("div", { className: "d51-transfer-modal__header" },
        h("h2", { id: "d51-transfer-modal-title", className: "d51-transfer-modal__title" },
          isSingle ? "\\u8F6C\\u79FB\\u9500\\u552E\\u8D1F\\u8D23\\u4EBA" : "\\u6279\\u91CF\\u8F6C\\u79FB\\u9500\\u552E\\u8D1F\\u8D23\\u4EBA\\uFF08" + customers.length + " \\u4E2A\\u5BA2\\u6237\\uFF09",
        ),
        h("button", {
          type: "button",
          className: "d51-transfer-modal__close",
          "aria-label": "\\u5173\\u95ED",
          disabled: submitting,
          onClick: () => onOpenChange(false),
        }, "\\u00D7"),
      ),
      h("div", { className: "d51-transfer-modal__body" },
        isSingle && singleCustomer
          ? h("div", { className: "d51-transfer-modal__card" },
              h("div", { className: "d51-transfer-modal__card-head" },
                h("span", { className: "d51-transfer-modal__customer-name", title: singleCustomer.name }, singleCustomer.name),
                h("span", { className: "d51-transfer-modal__grade-badge d51-transfer-modal__grade-badge--" + singleCustomer.grade }, singleCustomer.grade + "\\u7EA7"),
              ),
              h("div", { className: "d51-transfer-modal__flow" },
                h("div", { className: "d51-transfer-modal__owner-pill", title: "\\u5F53\\u524D\\u8D1F\\u8D23\\u4EBA\\uFF1A" + (sourceOwners[0]?.name || "\\u2014") },
                  h("span", { className: "d51-transfer-modal__avatar" }, avatarInitial(sourceOwners[0]?.name)),
                  h("span", { className: "d51-transfer-modal__owner-name" }, sourceOwners[0]?.name || "\\u2014"),
                ),
                h("span", { className: "d51-transfer-modal__arrow " + (selectedTarget ? "d51-transfer-modal__arrow--active" : ""), "aria-hidden": "true" },
                  h("svg", { viewBox: "0 0 16 16", width: 14, height: 14, fill: "none", stroke: "currentColor", strokeWidth: 1.75, strokeLinecap: "round", strokeLinejoin: "round" },
                    h("path", { d: "M3 8h10M9.5 4.5 13 8l-3.5 3.5" }),
                  ),
                ),
                h("div", {
                  className: "d51-transfer-modal__owner-pill " + (selectedTarget ? "d51-transfer-modal__owner-pill--target" : "d51-transfer-modal__owner-pill--empty"),
                  title: selectedTarget ? "\\u65B0\\u8D1F\\u8D23\\u4EBA\\uFF1A" + selectedTarget.name : "\\u5F85\\u9009\\u62E9\\u65B0\\u8D1F\\u8D23\\u4EBA",
                },
                  h("span", { className: "d51-transfer-modal__avatar " + (selectedTarget ? "d51-transfer-modal__avatar--target" : "d51-transfer-modal__avatar--empty") }, selectedTarget ? avatarInitial(selectedTarget.name) : "?"),
                  h("span", { className: "d51-transfer-modal__owner-name " + (selectedTarget ? "d51-transfer-modal__owner-name--target" : "d51-transfer-modal__owner-name--empty") }, selectedTarget ? selectedTarget.name : "\\u5F85\\u9009\\u62E9\\u65B0\\u8D1F\\u8D23\\u4EBA"),
                ),
              ),
            )
          : h("div", { className: "d51-transfer-modal__card" },
              h("div", { className: "d51-transfer-modal__card-head", style: { marginBottom: 0 } },
                h("div", { className: "d51-transfer-modal__batch-summary" },
                  h("span", null, "\\u5DF2\\u9009 " + customers.length + " \\u4E2A\\u5BA2\\u6237"),
                ),
                h("div", { className: "d51-transfer-modal__grade-list" },
                  ["A", "B", "C", "D"].map((grade) =>
                    gradeStats[grade] > 0
                      ? h("span", { key: grade, className: "d51-transfer-modal__grade-badge d51-transfer-modal__grade-badge--" + grade }, grade + "\\u7EA7 " + gradeStats[grade])
                      : null,
                  ),
                ),
              ),
              h("div", { className: "d51-transfer-modal__owners-row" },
                h("span", null, "\\u539F\\u8D1F\\u8D23\\u4EBA\\uFF1A"),
                sourceOwners.map((owner) =>
                  h("span", { key: owner.id, className: "d51-transfer-modal__owner-chip" },
                    h("span", null, owner.name),
                    h("span", { style: { color: "#64748b", fontWeight: 600 } }, "(" + owner.count + ")"),
                  ),
                ),
              ),
            ),
        h("div", { className: "d51-transfer-modal__field" },
          h("div", { className: "d51-transfer-modal__label-row" },
            h("label", { className: "d51-transfer-modal__label", htmlFor: "d51-transfer-staff-search" },
              "\\u9009\\u62E9\\u63A5\\u624B\\u9500\\u552E ",
              h("span", { className: "d51-transfer-modal__required" }, "*"),
            ),
            h("span", { className: "d51-transfer-modal__label-count" },
              searchText.trim() ? "\\u5339\\u914D " + eligibleTargets.length + " \\u4EBA" : "\\u5171 " + eligibleTargets.length + " \\u4EBA",
            ),
          ),
          h("div", { className: "d51-transfer-modal__search-wrap" },
            h("svg", {
              className: "d51-transfer-modal__search-icon",
              viewBox: "0 0 16 16",
              fill: "none",
              stroke: "currentColor",
              strokeWidth: 1.6,
              strokeLinecap: "round",
              strokeLinejoin: "round",
              "aria-hidden": "true",
            },
              h("circle", { cx: 7, cy: 7, r: 4.75 }),
              h("path", { d: "m10.7 10.7 3 3" }),
            ),
            h("input", {
              id: "d51-transfer-staff-search",
              type: "text",
              className: "d51-transfer-modal__search-input",
              placeholder: "\\u8F93\\u5165\\u59D3\\u540D\\u641C\\u7D22\\u5728\\u804C\\u9500\\u552E\\u2026",
              value: searchText,
              disabled: submitting,
              onChange: (ev) => setSearchText(ev.target.value),
            }),
          ),
          h("div", { className: "d51-transfer-modal__staff-list", role: "listbox", "aria-label": "\\u53EF\\u9009\\u63A5\\u624B\\u9500\\u552E\\u5217\\u8868" },
            eligibleTargets.length === 0
              ? h("div", { className: "d51-transfer-modal__staff-empty" },
                  (targets || []).length === 0 ? "\\u6682\\u65E0\\u53EF\\u63A5\\u624B\\u7684\\u5728\\u804C\\u9500\\u552E\\u6210\\u5458" : "\\u672A\\u627E\\u5230\\u5339\\u914D\\u7684\\u5728\\u804C\\u9500\\u552E",
                )
              : eligibleTargets.map((member) => {
                  const selected = member.userId === targetUserId;
                  return h("button", {
                    key: member.userId,
                    type: "button",
                    role: "option",
                    "aria-selected": selected,
                    disabled: submitting,
                    title: member.name,
                    className: "d51-transfer-modal__staff-item " + (selected ? "d51-transfer-modal__staff-item--selected" : ""),
                    onClick: () => { setTargetUserId(member.userId); setErrorMsg(""); },
                  },
                    h("span", { className: "d51-transfer-modal__staff-left" },
                      h("span", { className: "d51-transfer-modal__avatar " + (selected ? "d51-transfer-modal__avatar--target" : "") }, avatarInitial(member.name)),
                      h("span", { className: "d51-transfer-modal__staff-name" }, member.name),
                    ),
                    selected ? h("svg", {
                      className: "d51-transfer-modal__staff-check",
                      viewBox: "0 0 16 16",
                      width: 14,
                      height: 14,
                      fill: "none",
                      stroke: "currentColor",
                      strokeWidth: 2,
                      strokeLinecap: "round",
                      strokeLinejoin: "round",
                      "aria-hidden": "true",
                    }, h("path", { d: "M3.5 8.5 6.5 11.5 12.5 5" })) : null,
                  );
                }),
          ),
          sameOwnerSkipCount > 0 && selectedTarget
            ? h("p", { className: "d51-transfer-modal__skip-note" },
                h("span", null, "\\u6240\\u9009\\u5BA2\\u6237\\u4E2D\\u6709 " + sameOwnerSkipCount + " \\u4E2A\\u672C\\u5C31\\u7531 " + selectedTarget.name + " \\u8D1F\\u8D23\\uFF0C\\u63D0\\u4EA4\\u65F6\\u5C06\\u81EA\\u52A8\\u8DF3\\u8FC7\\u3002"),
              )
            : null,
        ),
        h("div", { className: "d51-transfer-modal__field" },
          h("label", { className: "d51-transfer-modal__label", htmlFor: "d51-transfer-reason-note" }, "\\u8F6C\\u79FB\\u539F\\u56E0"),
          h("div", { className: "d51-transfer-modal__presets" },
            PRESETS.map((preset) => {
              const active = selectedPreset === preset;
              return h("button", {
                key: preset,
                type: "button",
                disabled: submitting,
                "aria-pressed": active,
                className: "d51-transfer-modal__preset " + (active ? "d51-transfer-modal__preset--active" : ""),
                onClick: () => setSelectedPreset(preset),
              }, preset);
            }),
          ),
          h("input", {
            id: "d51-transfer-reason-note",
            type: "text",
            maxLength: 300,
            disabled: submitting,
            value: customNote,
            onChange: (ev) => setCustomNote(ev.target.value),
            placeholder: "\\u8865\\u5145\\u4EA4\\u63A5\\u5907\\u6CE8\\uFF08\\u9009\\u586B\\uFF0C\\u4F8B\\u5982\\uFF1A\\u91CD\\u70B9\\u8DDF\\u8FDB\\u62A5\\u4EF7\\u5355\\uFF09",
            className: "d51-transfer-modal__note",
          }),
        ),
        errorMsg
          ? h("div", { role: "alert", className: "d51-transfer-modal__error" }, h("span", null, errorMsg))
          : null,
      ),
      h("div", { className: "d51-transfer-modal__footer" },
        h("button", {
          type: "button",
          disabled: submitting,
          onClick: () => onOpenChange(false),
          className: "d51-transfer-modal__btn",
        }, "\\u53D6\\u6D88"),
        h("button", {
          type: "button",
          disabled: !canConfirm,
          title: !selectedTarget ? "\\u8BF7\\u5148\\u9009\\u62E9\\u63A5\\u624B\\u9500\\u552E\\u8D1F\\u8D23\\u4EBA" : void 0,
          onClick: () => void handleConfirm(),
          className: "d51-transfer-modal__btn d51-transfer-modal__btn--primary",
        }, submitting
          ? "\\u8F6C\\u79FB\\u4E2D\\u2026"
          : isSingle
            ? selectedTarget ? "\\u786E\\u8BA4\\u8F6C\\u79FB\\u7ED9 " + selectedTarget.name : "\\u786E\\u8BA4\\u8F6C\\u79FB"
            : selectedTarget ? "\\u786E\\u8BA4\\u8F6C\\u79FB " + effectiveTransferCount + " \\u4E2A\\u5BA2\\u6237" : "\\u786E\\u8BA4\\u8F6C\\u79FB"),
      ),
    ),
  );
  return typeof document !== "undefined" && eu && eu.createPortal ? eu.createPortal(modalNode, document.body) : modalNode;
}
`;

// Common CustomerDetail (Pw) hunks — byte-identical across BOTH frontend assets!
const PW_HUNKS = [
  {
    name: "pw-canTransfer-flag",
    old: `b=!!x?.archivedAt,f=!!i.data?.canManageAll,[v,N]=c.useState(null)`,
    replacement: `b=!!x?.archivedAt,f=!!i.data?.canManageAll,__canTransfer20261207=Boolean(p?.canTransfer??x?.canTransfer??f),[v,N]=c.useState(null)`,
  },
  {
    name: "pw-header-buttons-remove-archive-and-unlock-transfer",
    old: `f&&!b&&e.jsx("button",{"data-loc":"client/src/business/platform/client/src/pages/CustomerDetail.tsx:391",type:"button",className:"crm-btn crm-btn-up",onClick:()=>L("transfer"),children:"转移负责人"}),f&&!b&&e.jsx("button",{"data-loc":"client/src/business/platform/client/src/pages/CustomerDetail.tsx:391",type:"button",className:"crm-btn crm-btn-danger",onClick:()=>L("archive"),children:"归档"}),`,
    replacement: `__canTransfer20261207&&!b&&e.jsx("button",{"data-loc":"client/src/business/platform/client/src/pages/CustomerDetail.tsx:391",type:"button",className:"crm-btn crm-btn-up",onClick:()=>L("transfer"),children:"转移负责人"}),`,
  },
  {
    name: "pw-replace-transfer-and-remove-archive-dialog",
    old: `le==="transfer"&&e.jsxs(Gt,{"data-loc":"client/src/business/platform/client/src/pages/CustomerDetail.tsx:461",title:"转移销售负责人",description:"转移会保留既有跟进的原作者和历史记录。",confirmLabel:"确认转移",error:I,busy:O,onCancel:he,onConfirm:()=>void Te(),children:[e.jsxs("label",{"data-loc":"client/src/business/platform/client/src/pages/CustomerDetail.tsx:461",className:"block text-xs text-slate-600",children:["新负责人",e.jsx("select",{"data-loc":"client/src/business/platform/client/src/pages/CustomerDetail.tsx:461",className:"crm-input mt-1 w-full",value:W,onChange:se=>K(se.target.value),children:i.data?.members.map(se=>e.jsx("option",{"data-loc":"client/src/business/platform/client/src/pages/CustomerDetail.tsx:461",value:String(se.userId),children:se.name},se.userId))})]}),e.jsxs("label",{"data-loc":"client/src/business/platform/client/src/pages/CustomerDetail.tsx:461",className:"block text-xs text-slate-600",children:["转移原因",e.jsx("textarea",{"data-loc":"client/src/business/platform/client/src/pages/CustomerDetail.tsx:461",className:"crm-input mt-1 min-h-20 w-full",maxLength:500,value:Q,onChange:se=>R(se.target.value),placeholder:"请说明转移原因"})]})]}),le==="archive"&&e.jsx(Gt,{"data-loc":"client/src/business/platform/client/src/pages/CustomerDetail.tsx:462",title:"归档客户",description:"归档后客户、基础资料和跟进均为只读；可由管理员明确恢复。",confirmLabel:"确认归档",error:I,danger:!0,busy:O,onCancel:he,onConfirm:()=>void He(),children:e.jsxs("label",{"data-loc":"client/src/business/platform/client/src/pages/CustomerDetail.tsx:462",className:"block text-xs text-slate-600",children:["归档原因",e.jsx("textarea",{"data-loc":"client/src/business/platform/client/src/pages/CustomerDetail.tsx:462",className:"crm-input mt-1 min-h-20 w-full",maxLength:500,value:Q,onChange:se=>R(se.target.value),placeholder:"请填写归档原因"})]})}),`,
    replacement: `le==="transfer"&&x&&e.jsx(__D51CustomerTransferModal20261207,{open:!0,onOpenChange:se=>{if(!se)he()},customers:[{id:x.id,name:x.name,grade:x.grade,version:x.version,assignedUserId:x.assignedUserId,assignedName:x.assignedName}],targets:i.data?.transferTargets??i.data?.members??[],trpcClient:H,toastApi:M,onSuccess:async()=>{await o.customer.get.invalidate({id:n}),await o.customer.list.invalidate()}}),`,
  },
];

// Active CustomerDetail (IM) hunks — byte-identical across BOTH frontend assets!
const IM_HUNKS = [
  {
    name: "im-canTransfer-flag",
    old: `y=!!v?.archivedAt,C=g&&!!c.data?.canManageAll,`,
    replacement: `y=!!v?.archivedAt,C=g&&!!c.data?.canManageAll,__canTrIM=g&&Boolean(w?.canTransfer??v?.canTransfer??C),`,
  },
  {
    name: "im-header-unlock-transfer-and-remove-archive",
    old: `C&&p(Ko,{open:Ze,onOpenChange:be=>{be?oe(()=>it(!0)):it(!1)},children:[l(Xo,{asChild:!0,children:l("button",{type:"button",className:"crm-btn",children:"\\u66F4\\u591A"})}),l(Qo,{align:"end",children:y?l(ba,{onSelect:()=>oe(()=>br("restore")),children:"\\u6062\\u590D\\u5BA2\\u6237"}):p(ct,{children:[l(ba,{onSelect:()=>oe(()=>br("transfer")),children:"\\u8F6C\\u79FB\\u8D1F\\u8D23\\u4EBA"}),l(ba,{className:"text-red-700",onSelect:()=>oe(()=>br("archive")),children:"\\u5F52\\u6863\\u5BA2\\u6237"})]})})]})`,
    replacement: `(!y&&__canTrIM?l("button",{type:"button",className:"crm-btn",onClick:()=>oe(()=>br("transfer")),children:"\\u8F6C\\u79FB\\u8D1F\\u8D23\\u4EBA"}):null),(y&&C&&p(Ko,{open:Ze,onOpenChange:be=>{be?oe(()=>it(!0)):it(!1)},children:[l(Xo,{asChild:!0,children:l("button",{type:"button",className:"crm-btn",children:"\\u66F4\\u591A"})}),l(Qo,{align:"end",children:l(ba,{onSelect:()=>oe(()=>br("restore")),children:"\\u6062\\u590D\\u5BA2\\u6237"})})]}))`,
  },
  {
    name: "im-replace-transfer-modal-remove-archive-and-refresh-unread",
    old: `Wt==="transfer"&&p(zr,{title:"\\u8F6C\\u79FB\\u9500\\u552E\\u8D1F\\u8D23\\u4EBA",description:"\\u8F6C\\u79FB\\u4F1A\\u4FDD\\u7559\\u65E2\\u6709\\u8DDF\\u8FDB\\u7684\\u539F\\u4F5C\\u8005\\u548C\\u5386\\u53F2\\u8BB0\\u5F55\\u3002",confirmLabel:"\\u786E\\u8BA4\\u8F6C\\u79FB",error:ce,busy:Ct,onCancel:G,onConfirm:()=>void Ut(),children:[p("label",{className:"block text-xs text-slate-600",children:["\\u65B0\\u8D1F\\u8D23\\u4EBA",l("select",{className:"crm-input mt-1 w-full",value:sr,onChange:be=>Cr(be.target.value),children:c.data?.members.map(be=>l("option",{value:String(be.userId),children:be.name},be.userId))})]}),p("label",{className:"block text-xs text-slate-600",children:["\\u8F6C\\u79FB\\u539F\\u56E0",l("textarea",{className:"crm-input mt-1 min-h-20 w-full",maxLength:500,value:zt,onChange:be=>Yt(be.target.value),placeholder:"\\u8BF7\\u8BF4\\u660E\\u8F6C\\u79FB\\u539F\\u56E0"})]})]}),Wt==="archive"&&l(zr,{title:"\\u5F52\\u6863\\u5BA2\\u6237",description:"\\u5F52\\u6863\\u540E\\u5BA2\\u6237\\u3001\\u57FA\\u7840\\u8D44\\u6599\\u548C\\u8DDF\\u8FDB\\u5747\\u4E3A\\u53EA\\u8BFB\\uFF1B\\u53EF\\u7531\\u7BA1\\u7406\\u5458\\u660E\\u786E\\u6062\\u590D\\u3002",confirmLabel:"\\u786E\\u8BA4\\u5F52\\u6863",error:ce,danger:!0,busy:Ct,onCancel:G,onConfirm:()=>void Ir(),children:p("label",{className:"block text-xs text-slate-600",children:["\\u5F52\\u6863\\u539F\\u56E0",l("textarea",{className:"crm-input mt-1 min-h-20 w-full",maxLength:500,value:zt,onChange:be=>Yt(be.target.value),placeholder:"\\u8BF7\\u586B\\u5199\\u5F52\\u6863\\u539F\\u56E0"})]})}),`,
    replacement: `Wt==="transfer"&&v&&l(__D51CustomerTransferModal20261207,{open:!0,onOpenChange:be=>{if(!be)G()},customers:[{id:v.id,name:v.name,grade:v.grade,version:v.version,assignedUserId:v.assignedUserId,assignedName:v.assignedName}],targets:c.data?.transferTargets??c.data?.members??[],trpcClient:Be,toastApi:kt,onSuccess:async()=>{let be=H();await pe(be);void __apDetailRows?.query?.refetch?.();void __apDetailRows?.retrySummary?.()}}),`,
  },
];

// ============================================================================
// 3a. Patch asset0: BusinessWorkbenchPage-inventory-upload-0fe6c088...js (vt + Pw)
// ============================================================================
const asset0Bytes = fs.readFileSync(path.join(BASE, "assets", EXPECTED_BASELINE.asset0.file));
assert.equal(H(asset0Bytes), EXPECTED_BASELINE.asset0.sha256, "asset0 baseline SHA-256 mismatch");
const asset0Before = asset0Bytes.toString("utf8");

const VT_HUNKS = [
  {
    name: "asset0-inject-modal-helper",
    old: `function __DRCustomerExactEntry(props){`,
    replacement: MODAL_HELPER_CODE + "\nfunction __DRCustomerExactEntry(props){",
  },
  ...PW_HUNKS,
  ...IM_HUNKS,
  {
    name: "vt-normalize-archived-and-transfer-state",
    old: `let[c,H]=O("draftFilters",Te),[r,X]=O("appliedFilters",Te),[Ae,qt]=O("moreFiltersOpen",!1),ee=de()`,
    replacement: `let[c,H]=O("draftFilters",Te),[r,X]=O("appliedFilters",Te),[Ae,qt]=O("moreFiltersOpen",!1),[__trSel,__setTrSel]=M({}),[__trModal,__setTrModal]=M(null);h(()=>{if(c.archived)H(d=>({...d,archived:!1}));if(r.archived)X(d=>({...d,archived:!1}))},[c.archived,r.archived]);let ee=de()`,
  },
  {
    name: "vt-force-active-list-query",
    old: `archived:r.archived,due:r.due,starredOnly:r.starredOnly===!0,page:D,pageSize:$t`,
    replacement: `archived:!1,due:r.due,starredOnly:r.starredOnly===!0,page:D,pageSize:$t`,
  },
  {
    name: "vt-hasFilters-ignore-archived",
    old: `c.due!=="all"||c.archived||c.starredOnly===!0||c.updatedFrom`,
    replacement: `c.due!=="all"||c.starredOnly===!0||c.updatedFrom`,
  },
  {
    name: "vt-toolbar-actions-extra-and-scheme-a-scope",
    old: `actions:n(_,{ref:Re,type:"button",className:"customer-list-control bg-[#185FA5] hover:bg-[#0C447C]","aria-expanded":Q,"aria-controls":"customer-entry-panel",disabled:!l||Ne.busy||s.isPending||s.isError,onClick:()=>Q?le():J(!0),children:[Q?t(Ze,{className:"mr-1 h-3.5 w-3.5"}):t(Xe,{className:"mr-1 h-3.5 w-3.5"}),Q?"\\u6536\\u8D77\\u5F55\\u5165":"\\u5F55\\u5165\\u5BA2\\u6237"]}),extra:Ae?n("div",{id:"customer-list-more-filters",className:"customer-list-filter-row customer-list-more-filters",role:"group","aria-label":"\\u66F4\\u591A\\u7B5B\\u9009\\u6761\\u4EF6",children:[n(F,{value:c.stage||"all",onValueChange:e=>T("stage",e==="all"?"":e),children:[t(R,{"aria-label":"\\u6309\\u5BA2\\u6237\\u9636\\u6BB5\\u7B5B\\u9009",className:"customer-list-control w-[140px] bg-white",children:t(A,{})}),n(N,{children:[t(g,{value:"all",children:"\\u5168\\u90E8\\u9636\\u6BB5"}),rt.map(e=>t(g,{value:e,children:ue[e]},e))]})]}),W&&c.scope==="all"||S&&c.scope==="team"?n(F,{value:c.assignedUserId===String(i.scope?.actorUserId)?"me":c.assignedUserId||"all",onValueChange:e=>T("assignedUserId",e==="all"?"":e),children:[t(R,{"aria-label":"\\u6309\\u8D1F\\u8D23\\u4EBA\\u7B5B\\u9009",className:"customer-list-control w-[156px] bg-white",children:t(A,{})}),n(N,{children:[t(g,{value:"all",children:"\\u5168\\u90E8\\u8D1F\\u8D23\\u4EBA"}),t(g,{value:"me",children:"\\u6211"}),At(c).map(e=>t(g,{value:String(e.userId),children:e.name},e.userId))]})]}):null,n(F,{value:c.archived?"archived":"active",onValueChange:e=>T("archived",e==="archived"),children:[t(R,{"aria-label":"\\u6309\\u5F52\\u6863\\u72B6\\u6001\\u7B5B\\u9009",className:"customer-list-control w-[140px] bg-white",children:t(A,{})}),n(N,{children:[t(g,{value:"active",children:"\\u5728\\u6863\\u5BA2\\u6237"}),t(g,{value:"archived",children:"\\u5DF2\\u5F52\\u6863\\u5BA2\\u6237"})]})]}),n("div",{className:"customer-list-updated-dates",role:"group","aria-label":"\\u66F4\\u65B0\\u65F6\\u95F4",onKeyDown:e=>{e.key==="Enter"&&(e.preventDefault(),Le())},children:[t("span",{className:"customer-list-caption",children:"\\u66F4\\u65B0\\u65F6\\u95F4"}),t(pe,{type:"date",min:"1000-01-01",max:"9999-12-31","aria-label":"\\u66F4\\u65B0\\u65F6\\u95F4\\u5F00\\u59CB\\u65E5\\u671F","aria-invalid":G?!0:void 0,"aria-describedby":G?"customer-list-date-error":void 0,value:c.updatedFrom??"",onChange:e=>T("updatedFrom",e.target.value),className:"customer-list-control customer-list-date-input bg-white"}),t("span",{className:"customer-list-caption","aria-hidden":"true",children:"\\u81F3"}),t(pe,{type:"date",min:"1000-01-01",max:"9999-12-30","aria-label":"\\u66F4\\u65B0\\u65F6\\u95F4\\u7ED3\\u675F\\u65E5\\u671F","aria-invalid":G?!0:void 0,"aria-describedby":G?"customer-list-date-error":void 0,value:c.updatedTo??"",onChange:e=>T("updatedTo",e.target.value),className:"customer-list-control customer-list-date-input bg-white"})]}),t(_,{type:"button",size:"sm",variant:"outline",className:_t,onClick:Le,children:"\\u786E\\u5B9A"})]}):null,children:[S||W?n(F,{value:r.scope==="team"?\`team:\${r.teamId??""}\`:r.scope==="all"?"all":se?\`team:\${se.teamId}\`:"",onValueChange:e=>e.startsWith("team:")?$e("team",e.slice(5)):e==="all"?$e("all"):void 0,children:[t(R,{"aria-label":"\\u5BA2\\u6237\\u8303\\u56F4",className:"customer-list-control w-[156px] bg-white",children:t(A,{placeholder:S?"\\u8BF7\\u9009\\u62E9\\u5BA2\\u6237\\u8303\\u56F4":"\\u6211\\u8D1F\\u8D23\\u7684\\u5BA2\\u6237"})}),n(N,{children:[te.map(e=>t(g,{value:\`team:\${e.teamId}\`,children:e.name},e.teamId)),W?t(g,{value:"all",children:"\\u5168\\u4F01\\u4E1A"}):null]})]}):t("span",{className:"customer-list-caption",children:"\\u6211\\u8D1F\\u8D23\\u7684\\u5BA2\\u6237"}),`,
    replacement: `actions:n("div",{className:"customer-list-toolbar-actions",children:[t(_,{type:"button",variant:"outline",className:"customer-list-control customer-list-transfer-btn"+(Object.keys(__trSel).length>0?" customer-list-transfer-btn--active":""),disabled:!l||s.isPending||s.isError,onClick:()=>{let __list=Object.values(__trSel);if(__list.length===0){Ee.info("\\u8BF7\\u5148\\u5728\\u5217\\u8868\\u5DE6\\u4FA7\\u52FE\\u9009\\u8981\\u8F6C\\u79FB\\u7684\\u5BA2\\u6237\\uFF0C\\u6216\\u76F4\\u63A5\\u70B9\\u51FB\\u5BA2\\u6237\\u884C\\u53F3\\u4FA7\\u7684\\u300C\\u8F6C\\u79FB\\u300D\\u6309\\u94AE");return}__setTrModal(__list)},children:Object.keys(__trSel).length>0?"\\u8F6C\\u79FB\\u8D1F\\u8D23\\u4EBA ("+Object.keys(__trSel).length+")":"\\u8F6C\\u79FB\\u8D1F\\u8D23\\u4EBA"}),n(_,{ref:Re,type:"button",className:"customer-list-control bg-[#185FA5] hover:bg-[#0C447C]","aria-expanded":Q,"aria-controls":"customer-entry-panel",disabled:!l||Ne.busy||s.isPending||s.isError,onClick:()=>Q?le():J(!0),children:[Q?t(Ze,{className:"mr-1 h-3.5 w-3.5"}):t(Xe,{className:"mr-1 h-3.5 w-3.5"}),Q?"\\u6536\\u8D77\\u5F55\\u5165":"\\u5F55\\u5165\\u5BA2\\u6237"]})]}),extra:Ae?n("div",{id:"customer-list-more-filters",className:"customer-list-filter-row customer-list-more-filters",role:"group","aria-label":"\\u66F4\\u591A\\u7B5B\\u9009\\u6761\\u4EF6",children:[n(F,{value:c.stage||"all",onValueChange:e=>T("stage",e==="all"?"":e),children:[t(R,{"aria-label":"\\u6309\\u5BA2\\u6237\\u9636\\u6BB5\\u7B5B\\u9009",className:"customer-list-control w-[140px] bg-white",children:t(A,{})}),n(N,{children:[t(g,{value:"all",children:"\\u5168\\u90E8\\u9636\\u6BB5"}),rt.map(e=>t(g,{value:e,children:ue[e]},e))]})]}),W&&c.scope==="all"||S&&c.scope==="team"?n(F,{value:c.assignedUserId===String(i.scope?.actorUserId)?"me":c.assignedUserId||"all",onValueChange:e=>T("assignedUserId",e==="all"?"":e),children:[t(R,{"aria-label":"\\u6309\\u8D1F\\u8D23\\u4EBA\\u7B5B\\u9009",className:"customer-list-control w-[156px] bg-white",children:t(A,{})}),n(N,{children:[t(g,{value:"all",children:"\\u5168\\u90E8\\u8D1F\\u8D23\\u4EBA"}),t(g,{value:"me",children:"\\u6211"}),At(c).map(e=>t(g,{value:String(e.userId),children:e.name},e.userId))]})]}):null,n("div",{className:"customer-list-updated-dates",role:"group","aria-label":"\\u66F4\\u65B0\\u65F6\\u95F4",onKeyDown:e=>{e.key==="Enter"&&(e.preventDefault(),Le())},children:[t("span",{className:"customer-list-caption",children:"\\u66F4\\u65B0\\u65F6\\u95F4"}),t(pe,{type:"date",min:"1000-01-01",max:"9999-12-31","aria-label":"\\u66F4\\u65B0\\u65F6\\u95F4\\u5F00\\u59CB\\u65E5\\u671F","aria-invalid":G?!0:void 0,"aria-describedby":G?"customer-list-date-error":void 0,value:c.updatedFrom??"",onChange:e=>T("updatedFrom",e.target.value),className:"customer-list-control customer-list-date-input bg-white"}),t("span",{className:"customer-list-caption","aria-hidden":"true",children:"\\u81F3"}),t(pe,{type:"date",min:"1000-01-01",max:"9999-12-30","aria-label":"\\u66F4\\u65B0\\u65F6\\u95F4\\u7ED3\\u675F\\u65E5\\u671F","aria-invalid":G?!0:void 0,"aria-describedby":G?"customer-list-date-error":void 0,value:c.updatedTo??"",onChange:e=>T("updatedTo",e.target.value),className:"customer-list-control customer-list-date-input bg-white"})]}),t(_,{type:"button",size:"sm",variant:"outline",className:_t,onClick:Le,children:"\\u786E\\u5B9A"}),S||W?n("div",{className:"customer-list-scope-group",children:[t("span",{className:"customer-list-scope-divider","aria-hidden":"true"}),n(F,{value:r.scope==="team"?\`team:\${r.teamId??""}\`:r.scope==="all"?"all":se?\`team:\${se.teamId}\`:"",onValueChange:e=>{__setTrSel({});e.startsWith("team:")?$e("team",e.slice(5)):e==="all"?$e("all"):void 0},children:[t(R,{"aria-label":"\\u5BA2\\u6237\\u8303\\u56F4",className:"customer-list-control w-[156px] bg-white",children:t(A,{placeholder:S?"\\u8BF7\\u9009\\u62E9\\u5BA2\\u6237\\u8303\\u56F4":"\\u6211\\u8D1F\\u8D23\\u7684\\u5BA2\\u6237"})}),n(N,{children:[te.map(e=>t(g,{value:\`team:\${e.teamId}\`,children:e.name},e.teamId)),W?t(g,{value:"all",children:"\\u5168\\u4F01\\u4E1A"}):null]})]})]}):null]}):null,children:[!Ae&&(S||W)?t("button",{type:"button",className:"customer-list-scope-chip",title:"\\u70B9\\u51FB\\u5C55\\u5F00\\u66F4\\u591A\\u7B5B\\u9009\\u5207\\u6362\\u5BA2\\u6237\\u8303\\u56F4",onClick:()=>qt(!0),children:"\\u8303\\u56F4\\uFF1A"+(r.scope==="all"?"\\u5168\\u4F01\\u4E1A":(te.find(e=>String(e.teamId)===r.teamId)?.name??se?.name??"\\u5F53\\u524D\\u56E2\\u961F"))}):(!S&&!W?t("span",{className:"customer-list-caption",children:"\\u6211\\u8D1F\\u8D23\\u7684\\u5BA2\\u6237"}):null),`,
  },
  {
    name: "vt-selection-bar-and-9col-table-and-row-transfer",
    old: `t("div",{ref:ke,className:"customer-list-table-scroll","data-page-memory-scroll":"customer-list-table",role:"region",tabIndex:0,"aria-label":"\\u5BA2\\u6237\\u5217\\u8868\\uFF0C\\u53EF\\u6A2A\\u5411\\u6EDA\\u52A8\\u67E5\\u770B\\u5168\\u90E8\\u5217",children:n(ht,{style: { minWidth: "var(--customer-list-table-min-width, 1312px)" },className:"admin-table-readable customer-list-table",containerClassName:"customer-list-table-inner","aria-label":"\\u5BA2\\u6237\\u5217\\u8868",children:[n("colgroup",{children:[t("col",{className:"customer-list-col-name"}),t("col",{className:"customer-list-col-industry"}),t("col",{className:"customer-list-col-contacts"}),t("col",{className:"customer-list-col-stage"}),t("col",{className:"customer-list-col-owner"}),t("col",{className:"customer-list-col-supply"}),t("col",{className:"customer-list-col-demand"}),t("col",{className:"customer-list-col-actions"})]}),t(Lt,{children:n(Ie,{className:"bg-slate-50 hover:bg-slate-50",children:[t(I,{children:"\\u5BA2\\u6237\\u540D\\u79F0"}),t(I,{children:"\\u6240\\u5C5E\\u884C\\u4E1A"}),t(I,{children:"\\u8054\\u7CFB\\u4EBA / \\u7535\\u8BDD"}),t(I,{children:"\\u7B49\\u7EA7 / \\u9636\\u6BB5"}),t(I,{children:"\\u8D1F\\u8D23\\u4EBA"}),t(I,{className:"text-center","data-testid":"supply-header",children:"\\u4F9B\\u5E94\\u5E93\\u5B58"}),t(I,{className:"customer-list-demand-column text-center","data-testid":"demand-header",children:"\\u9700\\u6C42\\u5F55\\u5165"}),t(I,{className:"customer-list-actions-column text-right","data-testid":"actions-header",children:"\\u8DDF\\u8FDB"})]})}),t(St,{children:__niDisplayed.map(e=>{let o=__cc20261118.needs(e,he.get(e.id))===true,d=e.starUserId===e.assignedUserId&&e.isStarred===!0;return n(Ie,{"data-customer-unread":__niRows.getRow("customer:"+e.id).isNew?"true":void 0,ref:__niRows.getRow("customer:"+e.id).ref,"data-page-memory-row":String(e.id),children:[n(x,{`,
    replacement: `n("div",{children:[Object.keys(__trSel).length>0?n("div",{className:"customer-list-selection-bar",role:"region","aria-label":"\\u6279\\u91CF\\u9009\\u62E9\\u64CD\\u4F5C\\u680F",children:[n("div",{className:"customer-list-selection-bar__info",children:[t("span",{className:"customer-list-selection-bar__count",children:"\\u5DF2\\u9009\\u62E9 "+Object.keys(__trSel).length+" \\u4E2A\\u5BA2\\u6237"}),t("button",{type:"button",className:"customer-list-selection-bar__clear",onClick:()=>__setTrSel({}),children:"\\u6E05\\u7A7A\\u9009\\u62E9"})]}),t("button",{type:"button",className:"customer-list-selection-bar__action",onClick:()=>__setTrModal(Object.values(__trSel)),children:"\\u8F6C\\u79FB\\u8D1F\\u8D23\\u4EBA ("+Object.keys(__trSel).length+")"})]}):null,t("div",{ref:ke,className:"customer-list-table-scroll","data-page-memory-scroll":"customer-list-table",role:"region",tabIndex:0,"aria-label":"\\u5BA2\\u6237\\u5217\\u8868\\uFF0C\\u53EF\\u6A2A\\u5411\\u6EDA\\u52A8\\u67E5\\u770B\\u5168\\u90E8\\u5217",children:n(ht,{style: { minWidth: "var(--customer-list-table-min-width, 1370px)" },className:"admin-table-readable customer-list-table",containerClassName:"customer-list-table-inner","aria-label":"\\u5BA2\\u6237\\u5217\\u8868",children:[n("colgroup",{children:[t("col",{className:"customer-list-col-select"}),t("col",{className:"customer-list-col-name"}),t("col",{className:"customer-list-col-industry"}),t("col",{className:"customer-list-col-contacts"}),t("col",{className:"customer-list-col-stage"}),t("col",{className:"customer-list-col-owner"}),t("col",{className:"customer-list-col-supply"}),t("col",{className:"customer-list-col-demand"}),t("col",{className:"customer-list-col-actions"})]}),t(Lt,{children:n(Ie,{className:"bg-slate-50 hover:bg-slate-50",children:[t(I,{className:"customer-list-select-column",children:(()=>{let __elig=__niDisplayed.filter(row=>!row.archivedAt&&Boolean(row.canTransfer??(s.data?.canManageAll||row.assignedUserId===i.scope?.actorUserId)));let __all=__elig.length>0&&__elig.every(row=>Boolean(__trSel[row.id]));return t("input",{type:"checkbox",className:"customer-list-checkbox","aria-label":"\\u5168\\u9009\\u5F53\\u524D\\u9875\\u53EF\\u8F6C\\u79FB\\u5BA2\\u6237",disabled:__elig.length===0,checked:__all,onChange:ev=>{if(ev.target.checked){let __next={...__trSel};for(let row of __elig)__next[row.id]={id:row.id,name:row.name,grade:row.grade,version:row.version,assignedUserId:row.assignedUserId,assignedName:row.assignedName};__setTrSel(__next)}else{let __next={...__trSel};for(let row of __elig)delete __next[row.id];__setTrSel(__next)}}})})()}),t(I,{children:"\\u5BA2\\u6237\\u540D\\u79F0"}),t(I,{children:"\\u6240\\u5C5E\\u884C\\u4E1A"}),t(I,{children:"\\u8054\\u7CFB\\u4EBA / \\u7535\\u8BDD"}),t(I,{children:"\\u7B49\\u7EA7 / \\u9636\\u6BB5"}),t(I,{children:"\\u8D1F\\u8D23\\u4EBA"}),t(I,{className:"customer-list-supply-column text-center","data-testid":"supply-header",children:"\\u4F9B\\u5E94\\u5E93\\u5B58"}),t(I,{className:"customer-list-demand-column text-center","data-testid":"demand-header",children:"\\u9700\\u6C42\\u5F55\\u5165"}),t(I,{className:"customer-list-actions-column text-right","data-testid":"actions-header",children:"\\u64CD\\u4F5C"})]})}),t(St,{children:__niDisplayed.map(e=>{let o=__cc20261118.needs(e,he.get(e.id))===true,d=e.starUserId===e.assignedUserId&&e.isStarred===!0,__rowCanTr=!e.archivedAt&&Boolean(e.canTransfer??(s.data?.canManageAll||e.assignedUserId===i.scope?.actorUserId)),__rowChecked=Boolean(__trSel[e.id]);return n(Ie,{"data-customer-unread":__niRows.getRow("customer:"+e.id).isNew?"true":void 0,"data-customer-selected":__rowChecked?"true":void 0,ref:__niRows.getRow("customer:"+e.id).ref,"data-page-memory-row":String(e.id),children:[t(x,{className:"customer-list-select-column",children:t("input",{type:"checkbox",className:"customer-list-checkbox","aria-label":"\\u9009\\u62E9\\u5BA2\\u6237\\uFF1A"+(e.name||"\\u672A\\u547D\\u540D\\u5BA2\\u6237"),disabled:!__rowCanTr,title:__rowCanTr?"\\u52FE\\u9009\\u7528\\u4E8E\\u6279\\u91CF\\u8F6C\\u79FB\\u8D1F\\u8D23\\u4EBA":"\\u4EC5\\u539F\\u8D1F\\u8D23\\u4EBA\\u3001\\u672C\\u7EC4\\u7EC4\\u957F\\u6216\\u8D85\\u7EA7\\u7BA1\\u7406\\u5458\\u53EF\\u8F6C\\u79FB\\u8BE5\\u5BA2\\u6237",checked:__rowChecked,onChange:ev=>{__setTrSel(prev=>{let next={...prev};if(ev.target.checked)next[e.id]={id:e.id,name:e.name,grade:e.grade,version:e.version,assignedUserId:e.assignedUserId,assignedName:e.assignedName};else delete next[e.id];return next})}})}),n(x,{`,
  },
  {
    name: "vt-supply-cell-class-and-row-transfer-action-and-close-wrapper",
    old: `t(x,{className:"text-center","data-testid":"supply-cell",children:t(mt,{summary:f.canRead?Oe.get(e.id):(()=>{let L=Oe.get(e.id);return L?{...L,canViewStock:!1,channelId:null,materialCount:null}:void 0})(),canWrite:f.canWrite&&j.canWrite,archived:!!e.archivedAt,loading:j.loading,failed:j.failed,onRetry:()=>Et(L=>L+1),needsIndustry:!wt.safeParse(e.industryCode).success,onCompleteProfile:()=>m(me(e.id,"company")),onUpload:()=>{f.identity&&Fe({id:e.id,version:e.version,authorityKey:f.identity.key})},onViewStock:L=>m(ft(L,"materials"))})}),t(x,{className:"customer-list-demand-column text-center","data-testid":"demand-cell",children:t(B,{disabledReason:e.archivedAt?"\\u8BE5\\u5BA2\\u6237\\u5DF2\\u5F52\\u6863\\uFF0C\\u4E0D\\u80FD\\u5F55\\u5165\\u9700\\u6C42":void 0,onClick:()=>Tt({id:e.id,name:e.name,archivedAt:e.archivedAt}),children:"\\u9700\\u6C42\\u5F55\\u5165"})}),t(x,{className:"customer-list-actions-column text-right","data-testid":"actions-cell",children:t("div",{className:"flex items-center justify-end gap-1 whitespace-nowrap",children:t(B,{disabledReason:e.archivedAt?"\\u8BE5\\u5BA2\\u6237\\u5DF2\\u5F52\\u6863\\uFF0C\\u4E0D\\u80FD\\u65B0\\u589E\\u8DDF\\u8FDB":void 0,onClick:()=>m(me(e.id,"followups","follow=1")),children:"\\u8DDF\\u8FDB"})})})]},e.id)})})]})}),C?`,
    replacement: `t(x,{className:"customer-list-supply-column text-center","data-testid":"supply-cell",children:t(mt,{summary:f.canRead?Oe.get(e.id):(()=>{let L=Oe.get(e.id);return L?{...L,canViewStock:!1,channelId:null,materialCount:null}:void 0})(),canWrite:f.canWrite&&j.canWrite,archived:!!e.archivedAt,loading:j.loading,failed:j.failed,onRetry:()=>Et(L=>L+1),needsIndustry:!wt.safeParse(e.industryCode).success,onCompleteProfile:()=>m(me(e.id,"company")),onUpload:()=>{f.identity&&Fe({id:e.id,version:e.version,authorityKey:f.identity.key})},onViewStock:L=>m(ft(L,"materials"))})}),t(x,{className:"customer-list-demand-column text-center","data-testid":"demand-cell",children:t(B,{disabledReason:e.archivedAt?"\\u8BE5\\u5BA2\\u6237\\u5DF2\\u5F52\\u6863\\uFF0C\\u4E0D\\u80FD\\u5F55\\u5165\\u9700\\u6C42":void 0,onClick:()=>Tt({id:e.id,name:e.name,archivedAt:e.archivedAt}),children:"\\u9700\\u6C42\\u5F55\\u5165"})}),t(x,{className:"customer-list-actions-column text-right","data-testid":"actions-cell",children:n("div",{className:"flex items-center justify-end gap-2 whitespace-nowrap",children:[t(B,{disabledReason:e.archivedAt?"\\u8BE5\\u5BA2\\u6237\\u5DF2\\u5F52\\u6863\\uFF0C\\u4E0D\\u80FD\\u65B0\\u589E\\u8DDF\\u8FDB":void 0,onClick:()=>m(me(e.id,"followups","follow=1")),children:"\\u8DDF\\u8FDB"}),__rowCanTr?t(B,{onClick:()=>__setTrModal([{id:e.id,name:e.name,grade:e.grade,version:e.version,assignedUserId:e.assignedUserId,assignedName:e.assignedName}]),children:"\\u8F6C\\u79FB"}):null]})})]},e.id)})})]})})]}),C?`,
  },
  {
    name: "vt-render-transfer-modal",
    old: `Ut&&t(gt,{customer:Ut,onClose:()=>Tt(null)})]})})}`,
    replacement: `Ut&&t(gt,{customer:Ut,onClose:()=>Tt(null)}),__trModal&&__trModal.length>0?t(__D51CustomerTransferModal20261207,{open:!0,onOpenChange:ev=>{if(!ev)__setTrModal(null)},customers:__trModal,targets:s.data?.transferTargets??s.data?.members??[],trpcClient:Y,toastApi:Ee,onSuccess:async()=>{__setTrSel({});await y.customer.list.invalidate();void __niRows?.query?.refetch?.();void __niRows?.retrySummary?.();if(__apUnreadOnly)void __apUnreadCustomers?.retry?.()}}):null]})})}`,
  },
];

const asset0Result = applyExactHunks(asset0Before, VT_HUNKS, EXPECTED_BASELINE.asset0.file);
const asset0Sha = H(asset0Result.after);
const asset0OutRel = `assets/BusinessWorkbenchPage-customer-transfer-${asset0Sha.slice(0, 24)}.js`;
put("package/" + asset0OutRel, asset0Result.after);
execFileSync(process.execPath, ["--check", path.join(OUT, "package", asset0OutRel)]);
json("evidence/" + EXPECTED_BASELINE.asset0.file + ".json", {
  input: "/assets/" + EXPECTED_BASELINE.asset0.file,
  output: asset0OutRel,
  beforeSha256: H(asset0Bytes),
  afterSha256: asset0Sha,
  patches: asset0Result.records,
  inverseVerified: true,
  nodeCheckPassed: true,
});

// ============================================================================
// 3b. Patch asset1: BusinessWorkbenchPage-inventory-upload-e5d9240a...js (Jw + Pw)
// ============================================================================
const asset1Bytes = fs.readFileSync(path.join(BASE, "assets", EXPECTED_BASELINE.asset1.file));
assert.equal(H(asset1Bytes), EXPECTED_BASELINE.asset1.sha256, "asset1 baseline SHA-256 mismatch");
const asset1Before = asset1Bytes.toString("utf8");

const JW_HUNKS = [
  {
    name: "asset1-inject-modal-helper",
    old: `function __DRCustomerExactEntry(props){`,
    replacement: MODAL_HELPER_CODE + "\nfunction __DRCustomerExactEntry(props){",
  },
  ...PW_HUNKS,
  ...IM_HUNKS,
  {
    name: "jw-normalize-archived-and-transfer-state",
    old: `const[T,S]=ps("draftFilters",td),[U,me]=ps("appliedFilters",td),[z,de]=ps("moreFiltersOpen",!1),[X,_]=ps("page",1)`,
    replacement: `const[T,S]=ps("draftFilters",td),[U,me]=ps("appliedFilters",td),[z,de]=ps("moreFiltersOpen",!1),[X,_]=ps("page",1),[__trSel,__setTrSel]=c.useState({}),[__trModal,__setTrModal]=c.useState(null);c.useEffect(()=>{if(T.archived)S(D=>({...D,archived:!1}));if(U.archived)me(D=>({...D,archived:!1}))},[T.archived,U.archived]);const __jwUnused=0`,
  },
  {
    name: "jw-force-active-list-query",
    old: `archived:U.archived,due:U.due,starredOnly:U.starredOnly===!0,page:X,pageSize:Fp`,
    replacement: `archived:!1,due:U.due,starredOnly:U.starredOnly===!0,page:X,pageSize:Fp`,
  },
  {
    name: "jw-hasFilters-ignore-archived",
    old: `T.due!=="all"||T.archived||T.starredOnly===!0||U.keyword||U.grade||U.stage||U.assignedUserId||U.due!=="all"||U.archived||U.starredOnly===!0`,
    replacement: `T.due!=="all"||T.starredOnly===!0||U.keyword||U.grade||U.stage||U.assignedUserId||U.due!=="all"||U.starredOnly===!0`,
  },
  {
    name: "jw-move-scope-from-top-row-to-collapsed-chip",
    old: `$?e.jsxs(Vs,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:385",value:U.scope,onValueChange:D=>ae(D),children:[e.jsx(Xs,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:389","aria-label":"客户范围",className:"customer-list-control w-[126px] bg-white",children:e.jsx(Gs,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:393"})}),e.jsxs(Js,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:395",children:[e.jsx(as,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:396",value:"mine",children:"我的客户"}),e.jsx(as,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:397",value:"all",children:Y?"全企业":"授权组员客户"})]})]}):null,`,
    replacement: `!z&&$?e.jsx("button",{type:"button",className:"customer-list-scope-chip",title:"点击展开更多筛选切换客户范围",onClick:()=>de(!0),children:"范围："+(U.scope==="all"?(Y?"全企业":"授权组员客户"):"我的客户")}):null,`,
  },
  {
    name: "jw-toolbar-actions-extra-remove-archive-append-scope",
    old: `actions:e.jsxs(te,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:401",ref:C,type:"button",className:"customer-list-control bg-[#185FA5] hover:bg-[#0C447C]","aria-expanded":N,"aria-controls":"customer-entry-panel",disabled:!s||h.busy||r.isPending||r.isError,onClick:()=>N?Re():I(!0),children:[N?e.jsx(Kx,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:410",className:"mr-1 h-3.5 w-3.5"}):e.jsx(dn,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:410",className:"mr-1 h-3.5 w-3.5"}),N?"收起录入":"录入客户"]}),extra:z?e.jsxs("div",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:523",id:"customer-list-more-filters",className:"customer-list-filter-row customer-list-more-filters",role:"group","aria-label":"更多筛选条件",children:[e.jsxs(Vs,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:524",value:T.stage||"all",onValueChange:D=>ie("stage",D==="all"?"":D),children:[e.jsx(Xs,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:533","aria-label":"按客户阶段筛选",className:"customer-list-control w-[140px] bg-white",children:e.jsx(Gs,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:537"})}),e.jsxs(Js,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:539",children:[e.jsx(as,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:540",value:"all",children:"全部阶段"}),nc.map(D=>e.jsx(as,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:542",value:D,children:Rc[D]},D))]})]}),$&&T.scope==="all"?e.jsxs(Vs,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:549",value:T.assignedUserId||"all",onValueChange:D=>ie("assignedUserId",D==="all"?"":D),children:[e.jsx(Xs,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:555","aria-label":"按负责人筛选",className:"customer-list-control w-[156px] bg-white",children:e.jsx(Gs,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:559"})}),e.jsxs(Js,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:561",children:[e.jsx(as,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:562",value:"all",children:"全部负责人"}),(Y?r.data?.members??[]:G.targets).map(D=>e.jsx(as,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:564",value:String(D.userId),children:D.name},D.userId))]})]}):null,e.jsxs(Vs,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:574",value:T.archived?"archived":"active",onValueChange:D=>ie("archived",D==="archived"),children:[e.jsx(Xs,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:580","aria-label":"按归档状态筛选",className:"customer-list-control w-[140px] bg-white",children:e.jsx(Gs,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:584"})}),e.jsxs(Js,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:586",children:[e.jsx(as,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:587",value:"active",children:"在档客户"}),e.jsx(as,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:588",value:"archived",children:"已归档客户"})]})]}),e.jsx(te,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:591",type:"button",size:"sm",variant:"outline",className:nd,onClick:fe,children:"确定"})]}):null`,
    replacement: `actions:e.jsxs("div",{className:"customer-list-toolbar-actions",children:[e.jsx(te,{type:"button",variant:"outline",className:"customer-list-control customer-list-transfer-btn"+(Object.keys(__trSel).length>0?" customer-list-transfer-btn--active":""),disabled:!s||r.isPending||r.isError,onClick:()=>{const __list=Object.values(__trSel);if(__list.length===0){M.info("请先在列表左侧勾选要转移的客户，或直接点击客户行右侧的「转移」按钮");return}__setTrModal(__list)},children:Object.keys(__trSel).length>0?"转移负责人 ("+Object.keys(__trSel).length+")":"转移负责人"}),e.jsxs(te,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:401",ref:C,type:"button",className:"customer-list-control bg-[#185FA5] hover:bg-[#0C447C]","aria-expanded":N,"aria-controls":"customer-entry-panel",disabled:!s||h.busy||r.isPending||r.isError,onClick:()=>N?Re():I(!0),children:[N?e.jsx(Kx,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:410",className:"mr-1 h-3.5 w-3.5"}):e.jsx(dn,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:410",className:"mr-1 h-3.5 w-3.5"}),N?"收起录入":"录入客户"]})]}),extra:z?e.jsxs("div",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:523",id:"customer-list-more-filters",className:"customer-list-filter-row customer-list-more-filters",role:"group","aria-label":"更多筛选条件",children:[e.jsxs(Vs,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:524",value:T.stage||"all",onValueChange:D=>ie("stage",D==="all"?"":D),children:[e.jsx(Xs,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:533","aria-label":"按客户阶段筛选",className:"customer-list-control w-[140px] bg-white",children:e.jsx(Gs,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:537"})}),e.jsxs(Js,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:539",children:[e.jsx(as,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:540",value:"all",children:"全部阶段"}),nc.map(D=>e.jsx(as,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:542",value:D,children:Rc[D]},D))]})]}),$&&T.scope==="all"?e.jsxs(Vs,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:549",value:T.assignedUserId||"all",onValueChange:D=>ie("assignedUserId",D==="all"?"":D),children:[e.jsx(Xs,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:555","aria-label":"按负责人筛选",className:"customer-list-control w-[156px] bg-white",children:e.jsx(Gs,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:559"})}),e.jsxs(Js,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:561",children:[e.jsx(as,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:562",value:"all",children:"全部负责人"}),(Y?r.data?.members??[]:G.targets).map(D=>e.jsx(as,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:564",value:String(D.userId),children:D.name},D.userId))]})]}):null,e.jsx(te,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:591",type:"button",size:"sm",variant:"outline",className:nd,onClick:fe,children:"确定"}),$?e.jsxs("div",{className:"customer-list-scope-group",children:[e.jsx("span",{className:"customer-list-scope-divider","aria-hidden":"true"}),e.jsxs(Vs,{value:U.scope,onValueChange:D=>{__setTrSel({});ae(D)},children:[e.jsx(Xs,{"aria-label":"客户范围",className:"customer-list-control w-[126px] bg-white",children:e.jsx(Gs,{})}),e.jsxs(Js,{children:[e.jsx(as,{value:"mine",children:"我的客户"}),e.jsx(as,{value:"all",children:Y?"全企业":"授权组员客户"})]})]})]}):null]}):null`,
  },
  {
    name: "jw-selection-bar-and-9col-table-and-row-transfer",
    old: `e.jsx("div",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:664",ref:V,className:"customer-list-table-scroll","data-page-memory-scroll":"customer-list-table",role:"region",tabIndex:0,"aria-label":"客户列表，可横向滚动查看全部列",children:e.jsxs(la,{style: { minWidth: "var(--customer-list-table-min-width, 1312px)" },"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:665",className:"admin-table-readable customer-list-table",containerClassName:"customer-list-table-inner","aria-label":"客户列表",children:[e.jsxs("colgroup",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:666",children:[e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:667",className:"customer-list-col-name"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:668",className:"customer-list-col-industry"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:669",className:"customer-list-col-contacts"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:670",className:"customer-list-col-stage"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:671",className:"customer-list-col-owner"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:672",className:"customer-list-col-supply"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:673",className:"customer-list-col-demand"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:674",className:"customer-list-col-actions"})]}),e.jsx(oa,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:676",children:e.jsxs(_s,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:677",className:"bg-slate-50 hover:bg-slate-50",children:[e.jsx(es,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:678",children:"客户名称"}),e.jsx(es,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:681",children:"所属行业"}),e.jsx(es,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:684",children:"联系人 / 电话"}),e.jsx(es,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:687",children:"等级 / 阶段"}),e.jsx(es,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:690",children:"负责人"}),e.jsx(es,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:693",className:"text-center","data-testid":"supply-header",children:"供应库存"}),e.jsx(es,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:694",className:"customer-list-demand-column text-center","data-testid":"demand-header",children:"需求录入"}),e.jsx(es,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:697",className:"customer-list-actions-column text-right","data-testid":"actions-header",children:"跟进"})]})}),e.jsx(ia,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:702",children:__niDisplayed.map(D=>{const ce=__cc20261118.needs(D,je.get(D.id))===true,ve=D.starUserId===D.assignedUserId&&D.isStarred===!0;return e.jsxs(_s,{"data-customer-unread":__niRows.getRow("customer:"+D.id).isNew?"true":void 0,ref:__niRows.getRow("customer:"+D.id).ref,"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:707","data-page-memory-row":String(D.id),children:[e.jsxs(Je,{`,
    replacement: `e.jsxs("div",{children:[Object.keys(__trSel).length>0?e.jsxs("div",{className:"customer-list-selection-bar",role:"region","aria-label":"批量选择操作栏",children:[e.jsxs("div",{className:"customer-list-selection-bar__info",children:[e.jsx("span",{className:"customer-list-selection-bar__count",children:"已选择 "+Object.keys(__trSel).length+" 个客户"}),e.jsx("button",{type:"button",className:"customer-list-selection-bar__clear",onClick:()=>__setTrSel({}),children:"清空选择"})]}),e.jsx("button",{type:"button",className:"customer-list-selection-bar__action",onClick:()=>__setTrModal(Object.values(__trSel)),children:"转移负责人 ("+Object.keys(__trSel).length+")"})]}):null,e.jsx("div",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:664",ref:V,className:"customer-list-table-scroll","data-page-memory-scroll":"customer-list-table",role:"region",tabIndex:0,"aria-label":"客户列表，可横向滚动查看全部列",children:e.jsxs(la,{style: { minWidth: "var(--customer-list-table-min-width, 1370px)" },"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:665",className:"admin-table-readable customer-list-table",containerClassName:"customer-list-table-inner","aria-label":"客户列表",children:[e.jsxs("colgroup",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:666",children:[e.jsx("col",{className:"customer-list-col-select"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:667",className:"customer-list-col-name"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:668",className:"customer-list-col-industry"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:669",className:"customer-list-col-contacts"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:670",className:"customer-list-col-stage"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:671",className:"customer-list-col-owner"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:672",className:"customer-list-col-supply"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:673",className:"customer-list-col-demand"}),e.jsx("col",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:674",className:"customer-list-col-actions"})]}),e.jsx(oa,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:676",children:e.jsxs(_s,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:677",className:"bg-slate-50 hover:bg-slate-50",children:[e.jsx(es,{className:"customer-list-select-column",children:(()=>{const __elig=__niDisplayed.filter(row=>!row.archivedAt&&Boolean(row.canTransfer??(r.data?.canManageAll||row.assignedUserId===l.scope?.actorUserId)));const __all=__elig.length>0&&__elig.every(row=>Boolean(__trSel[row.id]));return e.jsx("input",{type:"checkbox",className:"customer-list-checkbox","aria-label":"全选当前页可转移客户",disabled:__elig.length===0,checked:__all,onChange:ev=>{if(ev.target.checked){const __next={...__trSel};for(const row of __elig)__next[row.id]={id:row.id,name:row.name,grade:row.grade,version:row.version,assignedUserId:row.assignedUserId,assignedName:row.assignedName};__setTrSel(__next)}else{const __next={...__trSel};for(const row of __elig)delete __next[row.id];__setTrSel(__next)}}})})()}),e.jsx(es,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:678",children:"客户名称"}),e.jsx(es,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:681",children:"所属行业"}),e.jsx(es,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:684",children:"联系人 / 电话"}),e.jsx(es,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:687",children:"等级 / 阶段"}),e.jsx(es,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:690",children:"负责人"}),e.jsx(es,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:693",className:"customer-list-supply-column text-center","data-testid":"supply-header",children:"供应库存"}),e.jsx(es,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:694",className:"customer-list-demand-column text-center","data-testid":"demand-header",children:"需求录入"}),e.jsx(es,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:697",className:"customer-list-actions-column text-right","data-testid":"actions-header",children:"操作"})]})}),e.jsx(ia,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:702",children:__niDisplayed.map(D=>{const ce=__cc20261118.needs(D,je.get(D.id))===true,ve=D.starUserId===D.assignedUserId&&D.isStarred===!0,__rowCanTr=!D.archivedAt&&Boolean(D.canTransfer??(r.data?.canManageAll||D.assignedUserId===l.scope?.actorUserId)),__rowChecked=Boolean(__trSel[D.id]);return e.jsxs(_s,{"data-customer-unread":__niRows.getRow("customer:"+D.id).isNew?"true":void 0,"data-customer-selected":__rowChecked?"true":void 0,ref:__niRows.getRow("customer:"+D.id).ref,"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:707","data-page-memory-row":String(D.id),children:[e.jsx(Je,{className:"customer-list-select-column",children:e.jsx("input",{type:"checkbox",className:"customer-list-checkbox","aria-label":"选择客户："+(D.name||"未命名客户"),disabled:!__rowCanTr,title:__rowCanTr?"勾选用于批量转移负责人":"仅原负责人、本组组长或超级管理员可转移该客户",checked:__rowChecked,onChange:ev=>{__setTrSel(prev=>{const next={...prev};if(ev.target.checked)next[D.id]={id:D.id,name:D.name,grade:D.grade,version:D.version,assignedUserId:D.assignedUserId,assignedName:D.assignedName};else delete next[D.id];return next})}})}),e.jsxs(Je,{`,
  },
  {
    name: "jw-supply-cell-and-row-transfer-action-and-close-wrapper",
    old: `e.jsx(Je,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:777",className:"text-center","data-testid":"supply-cell",children:e.jsx(Xw,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:778",summary:o.canRead?W.get(D.id):(()=>{const ee=W.get(D.id);return ee?{...ee,canViewStock:!1,channelId:null,materialCount:null}:void 0})(),canWrite:o.canWrite&&L.canWrite,archived:!!D.archivedAt,loading:L.loading,failed:L.failed,onRetry:()=>u(ee=>ee+1),needsIndustry:!ir.safeParse(D.industryCode).success,onCompleteProfile:()=>t(\`/customers/\${D.id}\`),onUpload:()=>{o.identity&&d({id:D.id,version:D.version,authorityKey:o.identity.key})},onViewStock:ee=>t(gm(ee,"materials"))})}),e.jsx(Je,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:788",className:"customer-list-demand-column text-center","data-testid":"demand-cell",children:e.jsx(Ba,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:789",disabledReason:D.archivedAt?"该客户已归档，不能录入需求":void 0,onClick:()=>k({id:D.id,name:D.name,archivedAt:D.archivedAt}),children:"需求录入"})}),e.jsx(Je,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:796",className:"customer-list-actions-column text-right","data-testid":"actions-cell",children:e.jsx("div",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:797",className:"flex items-center justify-end gap-1 whitespace-nowrap",children:e.jsx(Ba,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:798",disabledReason:D.archivedAt?"该客户已归档，不能新增跟进":void 0,onClick:()=>t(\`/customers/\${D.id}?follow=1\`),children:"跟进"})})})]},D.id)})})]})}),e.jsxs("div",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:816",`,
    replacement: `e.jsx(Je,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:777",className:"customer-list-supply-column text-center","data-testid":"supply-cell",children:e.jsx(Xw,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:778",summary:o.canRead?W.get(D.id):(()=>{const ee=W.get(D.id);return ee?{...ee,canViewStock:!1,channelId:null,materialCount:null}:void 0})(),canWrite:o.canWrite&&L.canWrite,archived:!!D.archivedAt,loading:L.loading,failed:L.failed,onRetry:()=>u(ee=>ee+1),needsIndustry:!ir.safeParse(D.industryCode).success,onCompleteProfile:()=>t(\`/customers/\${D.id}\`),onUpload:()=>{o.identity&&d({id:D.id,version:D.version,authorityKey:o.identity.key})},onViewStock:ee=>t(gm(ee,"materials"))})}),e.jsx(Je,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:788",className:"customer-list-demand-column text-center","data-testid":"demand-cell",children:e.jsx(Ba,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:789",disabledReason:D.archivedAt?"该客户已归档，不能录入需求":void 0,onClick:()=>k({id:D.id,name:D.name,archivedAt:D.archivedAt}),children:"需求录入"})}),e.jsx(Je,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:796",className:"customer-list-actions-column text-right","data-testid":"actions-cell",children:e.jsxs("div",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:797",className:"flex items-center justify-end gap-2 whitespace-nowrap",children:[e.jsx(Ba,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:798",disabledReason:D.archivedAt?"该客户已归档，不能新增跟进":void 0,onClick:()=>t(\`/customers/\${D.id}?follow=1\`),children:"跟进"}),__rowCanTr?e.jsx(Ba,{onClick:()=>__setTrModal([{id:D.id,name:D.name,grade:D.grade,version:D.version,assignedUserId:D.assignedUserId,assignedName:D.assignedName}]),children:"转移"}):null]})})]},D.id)})})]})})]}),e.jsxs("div",{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:816",`,
  },
  {
    name: "jw-render-transfer-modal",
    old: `w&&e.jsx(Xo,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:851",customer:w,onClose:()=>k(null)})]})})}`,
    replacement: `w&&e.jsx(Xo,{"data-loc":"client/src/business/platform/client/src/pages/CustomerList.tsx:851",customer:w,onClose:()=>k(null)}),__trModal&&__trModal.length>0?e.jsx(__D51CustomerTransferModal20261207,{open:!0,onOpenChange:ev=>{if(!ev)__setTrModal(null)},customers:__trModal,targets:r.data?.transferTargets??r.data?.members??[],trpcClient:H,toastApi:M,onSuccess:async()=>{__setTrSel({});await a.customer.list.invalidate();void __niRows?.query?.refetch?.();void __niRows?.retrySummary?.();if(__apUnreadOnly)void __apUnreadCustomers?.retry?.()}}):null]})})}`,
  },
];

const asset1Result = applyExactHunks(asset1Before, JW_HUNKS, EXPECTED_BASELINE.asset1.file);
const asset1Sha = H(asset1Result.after);
const asset1OutRel = `assets/BusinessWorkbenchPage-customer-transfer-${asset1Sha.slice(0, 24)}.js`;
put("package/" + asset1OutRel, asset1Result.after);
execFileSync(process.execPath, ["--check", path.join(OUT, "package", asset1OutRel)]);
json("evidence/" + EXPECTED_BASELINE.asset1.file + ".json", {
  input: "/assets/" + EXPECTED_BASELINE.asset1.file,
  output: asset1OutRel,
  beforeSha256: H(asset1Bytes),
  afterSha256: asset1Sha,
  patches: asset1Result.records,
  inverseVerified: true,
  nodeCheckPassed: true,
});

// ============================================================================
// 4. Generate additive CSS (modal + 9-column table override + Scheme A + toolbar)
// ============================================================================
const modalCssSrc = fs.readFileSync(
  path.join(ROOT, "client/src/business/platform/client/src/components/customers/CustomerTransferModal.css"),
  "utf8",
);

const additiveCss = `/* customer-transfer-20261207 additive styles */
${modalCssSrc}
/* Override legacy 8-column nth-child rules for 9-column CustomerList (checkbox column added at index 1) */
.customer-list-page {
  --customer-list-demand-width: 128px;
  --customer-list-actions-width: 108px;
  --customer-list-table-min-width: 1370px;
  --customer-list-table-max-width: 1450px;
}
.customer-list-page .customer-list-col-select { width: 38px; }
.customer-list-page .customer-list-table :is(th, td).customer-list-select-column {
  width: 38px;
  min-width: 38px;
  max-width: 38px;
  padding-left: 10px;
  padding-right: 4px;
  text-align: center;
  vertical-align: middle;
}
/* Reset legacy :nth-child(6/7/8) from 8-column bundle so shifted columns align cleanly */
.customer-list-page .customer-list-table :is(th, td):nth-child(6) {
  width: 96px;
  min-width: 96px;
  position: static;
  right: auto;
  background: transparent;
  box-shadow: none;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.customer-list-page .customer-list-table :is(th, td):nth-child(7),
.customer-list-page .customer-list-table :is(th, td).customer-list-supply-column {
  width: 232px;
  min-width: 232px;
  position: static;
  right: auto;
  background: transparent;
  box-shadow: none;
  white-space: normal;
  overflow: visible;
  text-overflow: clip;
}
.customer-list-page .customer-list-table :is(th, td):nth-child(8),
.customer-list-page .customer-list-table :is(th, td).customer-list-demand-column {
  box-sizing: border-box;
  width: var(--customer-list-demand-width);
  min-width: var(--customer-list-demand-width);
  white-space: nowrap;
  overflow: visible;
  text-overflow: clip;
  position: sticky;
  right: var(--customer-list-actions-width);
  z-index: 2;
  background: #ffffff;
  box-shadow: -1px 0 0 #e2e8f0;
}
.customer-list-page .customer-list-table thead :is(th, td):nth-child(8),
.customer-list-page .customer-list-table thead :is(th, td).customer-list-demand-column {
  background: #f8fafc;
  z-index: 3;
}
.customer-list-page .customer-list-table :is(th, td):nth-child(9),
.customer-list-page .customer-list-table :is(th, td).customer-list-actions-column {
  box-sizing: border-box;
  width: var(--customer-list-actions-width);
  min-width: var(--customer-list-actions-width);
  white-space: nowrap;
  overflow: visible;
  text-overflow: clip;
  position: sticky;
  right: 0;
  z-index: 2;
  background: #ffffff;
}
.customer-list-page .customer-list-table thead :is(th, td):nth-child(9),
.customer-list-page .customer-list-table thead :is(th, td).customer-list-actions-column {
  background: #f8fafc;
  z-index: 3;
}
@container customer-list-scroll (width < 1370px) {
  .customer-list-page .customer-list-table :is(th, td):is(.customer-list-demand-column, .customer-list-actions-column, :nth-child(8), :nth-child(9)) {
    position: static;
    right: auto;
    box-shadow: none;
  }
}
.customer-list-page .customer-list-checkbox {
  width: 15px;
  height: 15px;
  margin: 0;
  vertical-align: middle;
  accent-color: #185fa5;
  cursor: pointer;
}
.customer-list-page .customer-list-checkbox:disabled {
  cursor: not-allowed;
  opacity: 0.35;
}
.customer-list-page .customer-list-table tbody tr[data-customer-selected="true"] > td {
  background: #eff6ff;
}
.customer-list-page .customer-list-toolbar-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-wrap: nowrap;
}
.customer-list-page .customer-list-transfer-btn {
  border-color: #cbd5e1;
  background: #ffffff;
  color: #334155;
  box-shadow: none;
}
.customer-list-page .customer-list-transfer-btn:hover:not(:disabled) {
  background: #f8fafc;
  color: #0f172a;
}
.customer-list-page .customer-list-transfer-btn--active {
  border-color: #185fa5;
  background: #eff6ff;
  color: #185fa5;
}
.customer-list-page .customer-list-scope-chip {
  display: inline-flex;
  align-items: center;
  height: 36px;
  padding: 0 10px;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  background: #f8fafc;
  color: #334155;
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
}
.customer-list-page .customer-list-scope-chip:hover {
  background: #f1f5f9;
  color: #0f172a;
}
.customer-list-page .customer-list-scope-group {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  margin-left: auto;
}
.customer-list-page .customer-list-scope-divider {
  display: inline-block;
  width: 1px;
  height: 20px;
  background: #e2e8f0;
  flex-shrink: 0;
}
.customer-list-page .customer-list-selection-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 8px 14px;
  border-bottom: 1px solid #bfdbfe;
  background: #eff6ff;
}
.customer-list-page .customer-list-selection-bar__info {
  display: inline-flex;
  align-items: center;
  gap: 12px;
}
.customer-list-page .customer-list-selection-bar__count {
  font-size: 13px;
  font-weight: 600;
  color: #1e3a8a;
}
.customer-list-page .customer-list-selection-bar__clear {
  border: 0;
  background: transparent;
  padding: 0;
  font-size: 12px;
  color: #475569;
  cursor: pointer;
}
.customer-list-page .customer-list-selection-bar__clear:hover {
  color: #0f172a;
  text-decoration: underline;
}
.customer-list-page .customer-list-selection-bar__action {
  display: inline-flex;
  align-items: center;
  height: 30px;
  padding: 0 12px;
  border: 1px solid #185fa5;
  border-radius: 6px;
  background: #185fa5;
  color: #ffffff;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}
.customer-list-page .customer-list-selection-bar__action:hover {
  background: #0c447c;
  border-color: #0c447c;
}
`;

const cssSha = H(additiveCss);
const cssOutRel = `assets/customer-transfer-20261207-${cssSha.slice(0, 24)}.css`;
put("package/" + cssOutRel, additiveCss);

// ============================================================================
// 5. Patch admin-index.html (importmap references + additive stylesheet link)
// ============================================================================
const htmlBytes = fs.readFileSync(path.join(BASE, "admin-index.html"));
assert.equal(H(htmlBytes), EXPECTED_BASELINE.html, "admin-index.html baseline SHA-256 mismatch");
const htmlBefore = htmlBytes.toString("utf8");

let htmlAfter = htmlBefore;
const count0 = htmlAfter.split(EXPECTED_BASELINE.asset0.file).length - 1;
const count1 = htmlAfter.split(EXPECTED_BASELINE.asset1.file).length - 1;
assert(count0 > 0 && count1 > 0, `Expected both asset refs in html (got ${count0}, ${count1})`);
htmlAfter = htmlAfter.replaceAll(EXPECTED_BASELINE.asset0.file, path.basename(asset0OutRel));
htmlAfter = htmlAfter.replaceAll(EXPECTED_BASELINE.asset1.file, path.basename(asset1OutRel));

const cssLinkNeedle = "</head>";
assert(htmlAfter.includes(cssLinkNeedle), "admin-index.html missing </head>");
const cssLinkTag = `  <link rel="stylesheet" href="/${cssOutRel}">\n`;
assert(!htmlAfter.includes(cssOutRel), "css link already present");
htmlAfter = htmlAfter.replace(cssLinkNeedle, cssLinkTag + cssLinkNeedle);

// Inverse verify HTML
let htmlRecon = htmlAfter
  .replace(cssLinkTag, "")
  .replaceAll(path.basename(asset0OutRel), EXPECTED_BASELINE.asset0.file)
  .replaceAll(path.basename(asset1OutRel), EXPECTED_BASELINE.asset1.file);
assert.equal(htmlRecon, htmlBefore, "admin-index.html inverse verification failed");

put("package/after-admin.html", htmlAfter);
json("evidence/html.json", {
  beforeSha256: H(htmlBytes),
  afterSha256: H(htmlAfter),
  replacedCounts: { asset0: count0, asset1: count1 },
  addedStylesheet: "/" + cssOutRel,
  inverseVerified: true,
});

// ============================================================================
// 6. Emit manifest.json
// ============================================================================
const assets = [
  { relative: asset0OutRel, sha256: asset0Sha, bytes: Buffer.byteLength(asset0Result.after) },
  { relative: asset1OutRel, sha256: asset1Sha, bytes: Buffer.byteLength(asset1Result.after) },
  { relative: cssOutRel, sha256: cssSha, bytes: Buffer.byteLength(additiveCss) },
];

const manifest = {
  status: "BUILT_NOT_DEPLOYED",
  scope: "customer-transfer-20261207",
  frontTarget: "/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front/dist/index.js",
  adminTarget: "/opt/releases/20261110-customer-workbench-b7f3a2a7e317/admin/dist/index.js",
  htmlTarget: "/opt/releases/20261031-wechat-chat-entry-v33/admin/dist/public/index.html",
  frontBefore: H(frontBytes),
  frontAfter: H(frontResult.after),
  adminBefore: H(adminBytes),
  adminAfter: H(adminResult.after),
  htmlBefore: H(htmlBytes),
  htmlAfter: H(htmlAfter),
  assets,
  builderSha256: H(fs.readFileSync(fileURLToPath(import.meta.url))),
};
json("manifest.json", manifest);
console.log(JSON.stringify(manifest, null, 2));
