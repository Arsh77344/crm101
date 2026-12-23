import test from 'node:test';
import assert from 'node:assert/strict';
import { taskSummary, recentExpenses } from '../lib/dateWindows.mjs';
const now = new Date(2026, 11, 29, 0, 15);

test('tasks respect local midnight, year rollover and the seven calendar day window', () => {
  const rows = ['2026-12-28','2026-12-29','2027-01-04','2027-01-05',null].map(due_on => ({due_on}));
  rows.push({due_on:'2026-12-20',status:'Done',priority:'Urgent'});
  rows[1].priority='Urgent';
  assert.deepEqual(taskSummary(rows,now), {open:5,overdue:1,upcoming:2,urgent:1});
  assert.deepEqual(taskSummary(rows,new Date(2026,11,29,23,59)),taskSummary(rows,now));
});

test('expenses include today and the previous 29 calendar dates only', () => {
  const rows = ['2026-11-29','2026-11-30','2026-12-29','2026-12-30',null].map(spent_on=>({spent_on}));
  assert.deepEqual(recentExpenses(rows,now),rows.slice(1,3));
});
