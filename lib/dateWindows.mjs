import { localDate } from './reliability.mjs';

export function taskSummary(rows, now = new Date()) {
  const today = localDate(0, now);
  const end = localDate(6, now);
  const open = rows.filter(row => row.status !== 'Done');
  return {
    open: open.length,
    overdue: open.filter(row => row.due_on && row.due_on < today).length,
    upcoming: open.filter(row => row.due_on >= today && row.due_on <= end).length,
    urgent: open.filter(row => row.priority === 'Urgent').length,
  };
}

export function recentExpenses(rows, now = new Date()) {
  const first = localDate(-29, now);
  const today = localDate(0, now);
  return rows.filter(row => row.spent_on >= first && row.spent_on <= today);
}
