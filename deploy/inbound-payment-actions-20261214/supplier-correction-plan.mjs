import assert from 'node:assert/strict';

/** One explicitly user-authorized metadata repair, not a global supplier mapping. */
export function supplierCorrectionPlan(document) {
  assert.equal(document.id, 90088, 'Only approved primary inbound order');
  assert.equal(document.slipNo, 'RK202612140010', 'Only approved purchase document');
  assert.equal(document.documentKey, 'pool:2', 'Only approved package');
  assert.equal(document.documentPayableAmount, '2700.00', 'Approved payable must be unchanged');
  assert.equal(document.documentPaidAmount, '0.00', 'Abort if payment changed');
  assert.equal(document.documentOutstandingAmount, '2700.00', 'Approved outstanding must be unchanged');
  assert.match(document.documentRevision, /^[a-f0-9]{64}$/);
  const ids = [90079,90080,90081,90082,90083,90084,90085,90086,90087,90088,90089,90090,90091,90092];
  assert.deepEqual(document.items.map(row=>row.id).sort((a,b)=>a-b), ids, 'Exact approved 14 members only');
  const categories = new Set(['芯片','线材','天线','模组']);
  return {
    id: document.id,
    expectedRevision: document.documentRevision,
    requestId: 'supplier-category-correction-20261214-90088-v1',
    reason: '按用户确认修正：本单供应商为智博汽车，原供应商字段为物料类别，保留至各行备注',
    rows: document.items.map(row => {
      assert.equal(row.status, 'received');
      assert.equal(Number(row.packagePoolId), 2);
      assert.equal(String(row.paidAmount), '0.00');
      assert(categories.has(row.supplierName), 'Abort unexpected counterparty; never merge real suppliers automatically');
      const marker = `物料类别：${row.supplierName}`;
      const existing = String(row.note ?? '');
      const note = existing.split('\n').includes(marker) ? existing : [existing,marker].filter(Boolean).join('\n');
      assert(note.length <= 500, 'Never truncate an existing note');
      return { id: row.id, revision: Number(row.revision ?? 0), supplierName: '智博汽车', note };
    }),
  };
}
