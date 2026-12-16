const test = require('node:test');
const assert = require('node:assert');

test('Cột Final Test hiện đúng tên, đứng sau các HW; Mini Project thường giữ nhãn MP', async () => {
  const { assignmentLabel, sortAssignments } = await import('../public/js/class-filter.mjs');
  const cls = { short_code: 'PBM022' };
  const final = { kind: 'mini', seq: 9, title: 'Final Test' };
  assert.equal(assignmentLabel(final, cls), 'Final Test');
  assert.equal(assignmentLabel(final, cls, { short: true }), 'FT');
  assert.equal(assignmentLabel({ kind: 'mini', seq: 1, title: 'Mini Project 1' }, cls), 'MP1');
  const sorted = sortAssignments([final, { kind: 'hw', seq: 4, title: 'HW 4' }, { kind: 'hw', seq: 1, title: 'HW 1' }], cls);
  assert.deepEqual(sorted.map((a) => assignmentLabel(a, cls)), ['HW1', 'HW4', 'Final Test']);
});
