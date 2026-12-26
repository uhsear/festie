import { api } from './api';
import type { CreateCrewExpenseRequest, CrewExpense, CrewSettlementPlan } from '../types';
import { withoutFlag } from '../utils/inFlightRows';

const expensesPath = (crewId: string) => `/crews/${encodeURIComponent(crewId)}/expenses`;

export async function fetchCrewExpenses(crewId: string): Promise<CrewExpense[]> {
  const res = await api.get<CrewExpense[]>(expensesPath(crewId));
  return Array.isArray(res) ? res : [];
}

export async function fetchCrewSettlementPlan(crewId: string): Promise<CrewSettlementPlan> {
  const res = await api.get<CrewSettlementPlan>(`${expensesPath(crewId)}/settlement-plan`);
  return { balances: res?.balances ?? [], settlements: res?.settlements ?? [], currency: res?.currency, left: res?.left };
}

export const createCrewExpense = (crewId: string, payload: CreateCrewExpenseRequest) =>
  api.post(expensesPath(crewId), payload);

export const deleteCrewExpense = (crewId: string, id: string) =>
  api.delete(`${expensesPath(crewId)}/${encodeURIComponent(id)}`);

/**
 * The row for a create's POST answer: the server's fields over the placeholder, which keeps what only the
 * list query adds (the payer's name). A split that arrives as a string (old rows) keeps the placeholder's.
 */
export function expenseFromCreate(created: CrewExpense, placeholder: CrewExpense): CrewExpense {
  const base = withoutFlag(placeholder);
  return { ...base, ...created, split_with: Array.isArray(created.split_with) ? created.split_with : base.split_with };
}
