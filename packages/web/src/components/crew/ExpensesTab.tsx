import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  fetchCrewExpenses,
  fetchCrewSettlementPlan,
  createCrewExpense,
  deleteCrewExpense,
  expenseFromCreate,
} from '@festie/shared/services';
import { useCrewStore } from '@festie/shared/stores';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { remindedUserIdsToday } from '@festie/shared/utils/crewManage';
import type {
  SettleCrewExpenseRequest,
  CreateCrewExpenseRequest,
  CrewExpense,
  CrewSettlementPlan,
  CrewSettlement,
} from '@festie/shared/types';
import {
  formatBalance,
  formatAmount,
  writeOutcomeOf,
  writeOutcomeMessage,
  createSettleUpFlow,
  confirmPaidMessage,
  paymentReceiptMessage,
  removeExpenseConfirmMessage,
  undoPaymentConfirmMessage,
  settlementPayments,
  describePayment,
  paymentsToConfirm,
  expenseTrailLine,
  expenseShareLine,
  leftBalanceNote,
  mergeExpenseEdit,
  actualExpenses as selectActualExpenses,
  plannedExpenses as selectPlannedExpenses,
  sumExpenseAmounts,
  visibleExpenses as selectVisibleExpenses,
  nonZeroBalances as selectNonZeroBalances,
  myBalance as selectMyBalance,
  myPayments as selectMyPayments,
  myReceipts as selectMyReceipts,
} from '@festie/shared/utils';
import { CREW_CURRENCIES, expenseCategoryFor } from '@festie/shared/constants';
import { useToast } from '../../lib/toastContext';
import { cn } from '@/lib/utils';
import { GlideOnChange } from '../../lib/flip';
import { inlineFormCard } from '../../lib/styles';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';
import StaleNote from './StaleNote';
import Skeleton, { SkeletonGroup } from '../ui/Skeleton';
import { loadErrorMessage } from './loadErrorMessage';
import ExpenseItem from './ExpenseItem';
import ExpenseForm from './ExpenseForm';
import SettleUpCard, { type Balance } from './SettleUpCard';
import PaymentsList from './PaymentsList';
import ConfirmDialog from '../ui/ConfirmDialog';
import { DollarSign, Plus } from 'lucide-react';
import SegmentedTablist from '@/components/ui/SegmentedTablist';
import { crewFormCopy } from '@festie/shared/utils/crewFormCopy';
import {
  dropInFlightRow,
  insertInFlightRow,
  invalidateCrewBalances,
  invalidateCrewMoney,
  settleInFlightRow,
} from '../../lib/queryPersist';
import { isInFlight, rowKey } from '@festie/shared/utils/inFlightRows';
import { useRevealForm } from '../../hooks/useRevealForm';
import Select from '../ui/Select';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

type RawExpense = CrewExpense;

interface CrewMemberLite {
  userId: string;
  username?: string;
  name?: string;
}

interface Props {
  crewId: string;
  members: CrewMemberLite[];
  currentUserId: string;
  /** Archived festival: no add, edit, remove or settle controls. */
  readOnly?: boolean;
}

const EXPENSE_VIEWS = (['actual', 'planned', 'all'] as const).map((v) => ({ value: v, label: v }));
function balanceGloss(value: number): string {
  if (value > 0.01) return "you're owed";
  if (value < -0.01) return 'you owe';
  return 'settled up';
}
function balanceColor(value: number): string {
  if (value > 0.01) return 'text-accent-aqua';
  if (value < -0.01) return 'text-[var(--color-text-danger)]';
  return 'text-text-primary';
}

export default function ExpensesTab({ crewId, members, currentUserId, readOnly = false }: Props) {
  const { toast, toastError } = useToast();
  const qc = useQueryClient();
  const settleExpense = useCrewStore((s) => s.settleExpense);
  const updateExpense = useCrewStore((s) => s.updateExpense);
  const confirmPayment = useCrewStore((s) => s.confirmPayment);
  const remindPayment = useCrewStore((s) => s.remindPayment);
  const setExpenseCurrency = useCrewStore((s) => s.setExpenseCurrency);
  const isOwner = useCrewStore((s) => s.activeCrew?.owner === currentUserId);
  const [showForm, setShowForm] = useState(false);
  // The expense a failed create hands back, so the form reopens as the user typed it.
  const [draft, setDraft] = useState<RawExpense | null>(null);
  const [editTarget, setEditTarget] = useState<RawExpense | null>(null);
  // Settle-up records a payment only after the user confirms they paid; the
  // payee's links show first. Records the exact netted plan amount.
  const [paidTarget, setPaidTarget] = useState<CrewSettlement | null>(null);
  const [removeTarget, setRemoveTarget] = useState<RawExpense | null>(null);
  const [undoTarget, setUndoTarget] = useState<RawExpense | null>(null);
  const editFormRef = useRevealForm<HTMLDivElement>(editTarget?.id ?? null, 'edit-expense-');
  // Reveals the add form on open and returns focus to the Add expense button (id add-expense-new) on close.
  const addFormRef = useRevealForm<HTMLDivElement>(showForm ? 'new' : null, 'add-expense-');

  // Planned-vs-actual filter for the list. 'actual' = the real ledger (what
  // feeds settle-up); 'planned' = the budget/forecast view; 'all' = both.
  const [view, setView] = useState<'all' | 'actual' | 'planned'>('actual');
  // Settle-up view. 'fewest' = the netted greedy min-cash-flow plan (fewest
  // transfers, never a stranger-to-pay); 'everyone' = every member's gross net balance.
  const [settleView, setSettleView] = useState<'fewest' | 'everyone'>('fewest');

  const {
    data: expenses = [],
    isLoading,
    isPending,
    fetchStatus,
    isError,
    error,
    dataUpdatedAt,
    refetch,
  } = useQuery<RawExpense[]>({
    queryKey: ['expenses', crewId],
    queryFn: () => fetchCrewExpenses(crewId),
    enabled: !!crewId,
  });

  // Settlement plan = netted who-pays-whom (greedy min-cash-flow over the
  // integer-cent ledger) + raw balances + payee payment handles. Replaces the
  // old raw-balance + Math.min() settle heuristic.
  const {
    data: plan,
    isLoading: planLoading,
    isPending: planPending,
    fetchStatus: planFetchStatus,
    isError: planError,
    dataUpdatedAt: planUpdatedAt,
    refetch: refetchPlan,
  } = useQuery<CrewSettlementPlan>({
    queryKey: ['settlement-plan', crewId],
    queryFn: () => fetchCrewSettlementPlan(crewId),
    enabled: !!crewId,
  });
  const balances: Balance[] = plan?.balances ?? [];
  const settlements: CrewSettlement[] = plan?.settlements ?? [];
  // Falls back to USD only before the plan loads; the render gates below never show amounts in that state.
  const currency = plan?.currency ?? 'USD';

  // A queued row has no server-resolved payer name, so read it from the crew members.
  const memberName = (userId: string) => {
    const m = members.find((x) => x.userId === userId);
    return (m && (m.name || m.username)) || 'Someone';
  };

  const expenseRow = (id: string, payload: CreateCrewExpenseRequest): RawExpense => ({
    id,
    crew_id: crewId,
    paid_by: payload.paidBy ?? currentUserId,
    created_by: currentUserId,
    split_amounts: payload.shares ? Object.fromEntries(payload.shares.map((sh) => [sh.userId, sh.cents])) : null,
    paid_by_name: memberName(payload.paidBy ?? currentUserId),
    description: payload.description,
    amount: payload.amount,
    split_with: payload.splitWith,
    category: payload.category,
    planned: payload.planned === true,
    created_at: new Date().toISOString(),
  });

  const addExpense = useMutation({
    mutationFn: (payload: CreateCrewExpenseRequest) => createCrewExpense(crewId, payload),
    // Show the expense and close the form at once; the POST answer swaps in the real row under the same key.
    onMutate: (payload) => {
      const placeholder = insertInFlightRow<RawExpense>(qc, 'expenses', crewId, (id) => expenseRow(id, payload));
      setShowForm(false);
      return { placeholder };
    },
    onSuccess: (result, payload, ctx) => {
      const outcome = writeOutcomeOf(result);
      if (outcome === 'queued') {
        // Saved to the offline queue, not the server: show the row now with a
        // "Not sent yet" marker. Balances are left alone until the server
        // computes them; the next online refetch replaces the placeholder.
        const queued = { ...expenseRow((result as { id: string }).id, payload), _optimistic: true };
        settleInFlightRow(qc, 'expenses', crewId, ctx.placeholder.id, queued);
      } else {
        settleInFlightRow(qc, 'expenses', crewId, ctx.placeholder.id, expenseFromCreate(result as RawExpense, ctx.placeholder));
        // The list now holds the new row; only the plan and balances need the server's math.
        invalidateCrewBalances(qc, crewId);
      }
      toast(writeOutcomeMessage(outcome, 'Expense added'), outcome === 'queued' ? 'info' : 'success');
    },
    onError: (e, payload, ctx) => {
      if (ctx) {
        dropInFlightRow(qc, 'expenses', crewId, ctx.placeholder.id);
        setDraft(expenseRow('', payload));
        setShowForm(true);
      }
      toastError(e, "Couldn't add expense. Try again.");
    },
  });

  const invalidateMoney = () => {
    invalidateCrewMoney(qc, crewId);
  };

  const editExpense = useMutation({
    mutationFn: ({ id, request }: { id: string; request: CreateCrewExpenseRequest }) =>
      updateExpense(crewId, id, request),
    onSuccess: (outcome, { id, request }) => {
      if (outcome === 'queued') {
        qc.setQueryData<RawExpense[]>(['expenses', crewId], (old = []) =>
          old.map((e) =>
            e.id === id
              ? {
                  ...e,
                  description: request.description,
                  amount: request.amount,
                  split_with: request.splitWith,
                  category: request.category,
                  planned: request.planned === true,
                  ...(request.paidBy !== undefined
                    ? { paid_by: request.paidBy, paid_by_name: memberName(request.paidBy) }
                    : {}),
                  split_amounts: request.shares
                    ? Object.fromEntries(request.shares.map((sh) => [sh.userId, sh.cents]))
                    : null,
                  _optimistic: true,
                }
              : e,
          ),
        );
      } else {
        invalidateMoney();
      }
      setEditTarget(null);
      toast(writeOutcomeMessage(outcome, 'Expense updated'), outcome === 'queued' ? 'info' : 'success');
    },
    onError: (e) => toastError(e, "Couldn't save changes. Try again."),
  });

  const confirm = useMutation({
    mutationFn: ({ id, received }: { id: string; received: boolean; payer: string }) =>
      confirmPayment(crewId, id, received),
    onSuccess: (outcome, { received, payer }) => {
      if (outcome === 'sent') invalidateMoney();
      toast(
        writeOutcomeMessage(outcome, paymentReceiptMessage(payer, received)),
        outcome === 'queued' ? 'info' : 'success',
      );
    },
    onError: (e) => toastError(e, "Couldn't update the payment. Try again."),
  });

  // The server allows one reminder per person per day. The crew store marks a sent one, or a 409 saying so,
  // so the button stays ended across tab switches.
  const remindedOn = useCrewStore((s) => s.remindedOn);
  const remindedUserIds = useMemo(() => remindedUserIdsToday(remindedOn, crewId), [remindedOn, crewId]);
  const remind = useMutation({
    mutationFn: ({ userId }: { userId: string; name: string }) => remindPayment(crewId, userId),
    onSuccess: (outcome, { name }) => {
      toast(writeOutcomeMessage(outcome, `Reminder sent to ${name}.`), outcome === 'queued' ? 'info' : 'success');
    },
    onError: (e) => toastError(e, "Couldn't send the reminder. Try again."),
  });

  const changeCurrency = useMutation({
    mutationFn: (code: string) => setExpenseCurrency(crewId, code),
    onSuccess: (outcome, code) => {
      if (outcome === 'queued') {
        qc.setQueryData<CrewSettlementPlan>(['settlement-plan', crewId], (old) =>
          old ? { ...old, currency: code } : old,
        );
      } else {
        invalidateMoney();
      }
      toast(writeOutcomeMessage(outcome, `Amounts now in ${code}`), outcome === 'queued' ? 'info' : 'success');
    },
    onError: (e) => toastError(e, "Couldn't change the currency. Try again."),
  });

  const removeExpense = useMutation({
    mutationFn: (id: string) => deleteCrewExpense(crewId, id),
    // Read before the delete, while the row still has neighbours. Only rows the user may remove render a button.
    onMutate: (id) => {
      const prefix = undoTarget ? 'undo-payment-' : 'remove-expense-';
      const buttons = [...document.querySelectorAll<HTMLElement>(`[id^="${prefix}"]`)];
      const at = buttons.findIndex((b) => b.id === prefix + id);
      return { id, next: buttons[at + 1] ?? buttons[at - 1] };
    },
    onSuccess: (result, id, removal) => {
      focusPlan.current = removal;
      const outcome = writeOutcomeOf(result);
      if (outcome === 'queued') {
        qc.setQueryData<RawExpense[]>(['expenses', crewId], (old = []) => old.filter((e) => e.id !== id));
      } else {
        invalidateCrewMoney(qc, crewId);
      }
      const wasPayment = expenses.some((e) => e.id === id && e.category === 'settlement');
      setRemoveTarget(null);
      setUndoTarget(null);
      toast(
        writeOutcomeMessage(outcome, wasPayment ? 'Payment undone' : 'Expense removed'),
        outcome === 'queued' ? 'info' : 'success',
      );
    },
    onError: (e) => toastError(e, "Couldn't remove expense. Try again."),
  });

  // The removed row's button unmounts and takes focus with it. An online row leaves only after the refetch, so
  // wait for the dialog to close and the row to go. Focus the user moved elsewhere in the meantime stays there.
  const focusPlan = useRef<{ id: string; next: HTMLElement | undefined } | null>(null);
  useEffect(() => {
    const removal = focusPlan.current;
    if (!removal || removeTarget || undoTarget || removeExpense.isPending) return;
    if (expenses.some((e) => e.id === removal.id)) return;
    focusPlan.current = null;
    const active = document.activeElement;
    const focusLost = !active || active === document.body || active.closest('[role="dialog"][data-state="closed"]');
    if (!focusLost) return;
    (removal.next?.isConnected ? removal.next : document.getElementById('add-expense-new'))?.focus();
  });

  const settle = useMutation({
    mutationFn: (payload: SettleCrewExpenseRequest) => settleExpense(crewId, payload),
    onSuccess: (outcome) => {
      if (outcome === 'sent') {
        invalidateCrewMoney(qc, crewId);
      }
      setPaidTarget(null);
      toast(writeOutcomeMessage(outcome, 'Payment recorded'), outcome === 'queued' ? 'info' : 'success');
    },
    onError: (e) => toastError(e, "Couldn't settle up. Try again."),
  });

  // Payments saved on this device. The web drain never touches the store rows, so a row waits until the list holds the
  // sent payment, or list and plan were read after the queue emptied: before that, the plan still asks for the old amount.
  const unsentPayments = useCrewStore((s) => s.unsentPayments);
  const pendingSync = useUIStore((s) => s.pendingSync);
  const failedSync = useUIStore((s) => s.failedSync);
  const reading = fetchStatus === 'fetching' || planFetchStatus === 'fetching' || isError || planError;
  const moneyReadAt = reading ? 0 : Math.min(dataUpdatedAt, planUpdatedAt);
  // The newest read when the queue last changed: it can predate the payment it sent.
  const [queue, setQueue] = useState({ count: pendingSync, readAt: 0 });
  if (queue.count !== pendingSync) setQueue({ count: pendingSync, readAt: moneyReadAt });
  const isListed = (p: RawExpense) => expenses.some((e) => rowKey(e) === p.id);
  const savedPayments = unsentPayments.filter((p) => p.crew_id === crewId);
  const waitingPayments = savedPayments.filter(
    (p) =>
      failedSync.some((f) => f.clientId === p.id) ||
      moneyReadAt < Date.parse(p.created_at) ||
      (!isListed(p) && (pendingSync > 0 || moneyReadAt <= queue.readAt)),
  );
  useEffect(() => {
    const sent = savedPayments.filter((p) => !waitingPayments.includes(p));
    if (sent.length === 0) return;
    useCrewStore.setState((s) => ({ unsentPayments: s.unsentPayments.filter((p) => !sent.includes(p)) }));
  });

  // My net position from the netted plan, one actionable line per crew member:
  //   myPayments — "You owe {toName} {amt}" (settle-able by me)
  //   myReceipts — "{fromName} owes you {amt}" (they settle; I can send a reminder)
  const myPayments = selectMyPayments(settlements, currentUserId);
  const myReceipts = selectMyReceipts(settlements, currentUserId);

  const myBalance = selectMyBalance(balances, currentUserId);
  // Actual spend feeds the ledger; planned is the forecast/budget total. Keep
  // them separate so a budget row never inflates "total spent".
  const actualExpenses = selectActualExpenses(expenses);
  const plannedExpenses = selectPlannedExpenses(expenses);
  const payments = [...waitingPayments.filter((p) => !isListed(p)), ...settlementPayments(expenses)];
  const nameOf = (userId: string) => {
    const m = members.find((x) => x.userId === userId);
    return m ? m.name || m.username : undefined;
  };
  const totalSpent = sumExpenseAmounts(actualExpenses);
  const totalPlanned = sumExpenseAmounts(plannedExpenses);
  const visibleExpenses = selectVisibleExpenses(expenses, view);
  const nonZeroBalances = selectNonZeroBalances(balances);
  const toConfirm = paymentsToConfirm(expenses, currentUserId);
  const memberIds = members.map((m) => m.userId);
  const ownerPicksCurrency = isOwner && currency !== 'USD';

  // Hold the load gate until the plan knows the crew currency, so no amount renders in a guessed dollar sign.
  // A cold open offline leaves the queries pending and paused (isLoading false): say so instead of showing a guessed-USD empty list.
  if ((isPending && fetchStatus === 'paused') || (planPending && planFetchStatus === 'paused'))
    return (
      <div>
        <EmptyState
          illustration="offline"
          compact
          title="You're offline"
          description="Expenses load once you're back online."
          cta={{ label: RETRY_LABEL, onClick: () => refetch() }}
        />
      </div>
    );
  if (isLoading || planLoading)
    return (
      <SkeletonGroup className="space-y-2">
        <Skeleton variant="card" />
        <Skeleton variant="card" />
      </SkeletonGroup>
    );
  if (isError && expenses.length === 0)
    return (
      <div>
        <EmptyState
          illustration="loadError"
          compact
          title="Couldn't load expenses"
          description={loadErrorMessage(error, 'Something went wrong loading expenses.')}
          cta={{ label: RETRY_LABEL, onClick: () => refetch() }}
        />
      </div>
    );

  // Without a plan the crew currency is unknown. Showing a guessed "$" for a euro crew is wrong.
  if (planError && !plan)
    return (
      <EmptyState
        illustration="loadError"
        compact
        title="Couldn't load the crew currency"
        description="Amounts stay hidden until we know which currency this crew uses."
        cta={{ label: RETRY_LABEL, onClick: () => refetchPlan() }}
      />
    );

  return (
    <div className="page-panes space-y-3 lg:space-y-0">
      <div className="space-y-3">
      <StaleNote
        show={isError || planError}
        onRetry={() => {
          if (isError) void refetch();
          if (planError) void refetchPlan();
        }}
      />
      {/* The primary action leads the tab. The currency is a caption beside it, never a field-looking box. */}
      {readOnly ? (
        <p className="text-sm text-text-secondary">{crewFormCopy.readOnly}</p>
      ) : editTarget && !showForm ? null : !showForm ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            id="add-expense-new"
            variant="primary"
            onClick={() => {
              setDraft(null);
              setShowForm(true);
            }}
            className="flex-1 min-h-11"
          >
            <Plus className="w-4 h-4" aria-hidden="true" /> Add expense
          </Button>
          {!ownerPicksCurrency && <p className="shrink-0 text-xs text-text-muted">Amounts in {currency}</p>}
        </div>
      ) : (
        <div ref={addFormRef} hidden={editTarget !== null}>
          <ExpenseForm
            key={crewId}
            members={members}
            currentUserId={currentUserId}
            currency={currency}
            draft={draft ?? undefined}
            busy={addExpense.isPending}
            onSubmit={(request) => addExpense.mutateAsync(request)}
            onCancel={() => setShowForm(false)}
          />
        </div>
      )}

      {/* Currency label. A label only: changing it never converts amounts. */}
      {ownerPicksCurrency && !readOnly && (
        <div className="p-3 rounded-xl bg-bg-card border border-border space-y-1">
          <label htmlFor="expense-currency" className="block text-xs text-text-muted uppercase tracking-wide">
            Currency
          </label>
          <Select
            id="expense-currency"
            value={currency}
            disabled={changeCurrency.isPending}
            onChange={(e) => changeCurrency.mutate(e.target.value)}
            className="min-h-11"
          >
            {[currency, ...CREW_CURRENCIES.filter((c) => c !== currency)].map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </Select>
          <p className="text-xs text-text-secondary">Changing the currency does not convert amounts.</p>
        </div>
      )}

      {/* Summary */}
      {expenses.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <div className="flex-1 min-w-[7rem] p-3 rounded-xl bg-bg-card border border-border">
            <h3 className="text-xs text-text-muted uppercase tracking-wide">Total spent</h3>
            {/* A live total snaps to its value; re-keying replays the 200 ms flash on every change. */}
            <div key={totalSpent} className="value-flash rounded text-lg font-bold text-text-primary tabular-nums">
              {formatAmount(totalSpent, currency)}
            </div>
          </div>
          <div className="flex-1 min-w-[7rem] p-3 rounded-xl bg-bg-card border border-border">
            <h3 className="text-xs text-text-muted uppercase tracking-wide">Your balance</h3>
            <div className={cn('text-lg font-bold tabular-nums', balanceColor(myBalance))}>
              {formatBalance(myBalance, currency)}
            </div>
            {/* Colour is not the only cue: say what the sign means. */}
            <p className="text-xs text-text-secondary">{balanceGloss(myBalance)}</p>
          </div>
          {totalPlanned > 0 && (
            <div className="basis-full p-3 rounded-xl bg-bg-card border border-border">
              <h3 className="text-xs text-text-muted uppercase tracking-wide">Planned (budget)</h3>
              <div className="text-lg font-bold text-accent-aqua tabular-nums">{formatAmount(totalPlanned, currency)}</div>
            </div>
          )}
        </div>
      )}

      {/* Payments the current user was paid, waiting on "Got it" / "Not received". */}
      {!readOnly && toConfirm.length > 0 && (
        <div className={inlineFormCard}>
          <h3 className="text-xs text-text-muted uppercase tracking-wide">Payments to confirm</h3>
          {toConfirm.map((p) => {
            const payer = nameOf(p.paid_by) ?? p.paid_by_name ?? 'A crewmate';
            return (
              <div key={p.id} className="space-y-2">
                <div className="text-sm text-text-primary">
                  {payer} marked {formatAmount(p.amount, currency)} paid to you.
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="primary"
                    aria-label={`Got it: ${payer} paid you`}
                    onClick={() => confirm.mutate({ id: p.id, received: true, payer })}
                    disabled={confirm.isPending}
                    className="!py-1 !px-3 text-xs min-h-11"
                  >
                    Got it
                  </Button>
                  <Button
                    variant="secondary"
                    aria-label={`Not received from ${payer}`}
                    onClick={() => confirm.mutate({ id: p.id, received: false, payer })}
                    disabled={confirm.isPending}
                    className="!py-1 !px-3 text-xs min-h-11"
                  >
                    Not received
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Settle up — one card, toggle between the netted "Fewest payments" plan
          (fewest transfers, never a stranger-to-pay) and "Everyone's balance"
          (per-member balances). Fewest payments surfaces one actionable net line
          per crew member: "You owe {name}" (settle-able) / "{name} owes you"
          (with a reminder button). */}
      {(settlements.length > 0 || nonZeroBalances.length > 0) && (
        <SettleUpCard
          myPayments={myPayments}
          myReceipts={myReceipts}
          nonZeroBalances={nonZeroBalances}
          settleView={settleView}
          onSettleViewChange={setSettleView}
          currentUserId={currentUserId}
          currency={currency}
          settlePending={settle.isPending}
          waitingPayments={waitingPayments}
          remindPending={remind.isPending}
          remindedUserIds={remindedUserIds}
          onPay={setPaidTarget}
          readOnly={readOnly}
          onRemind={(userId, name) => remind.mutate({ userId, name })}
        />
      )}
      {plan?.left?.map((b) => (
        <p key={b.userId} className="text-xs text-text-secondary [overflow-wrap:anywhere]">
          {leftBalanceNote(b, currency)}
        </p>
      ))}
      </div>

      <div className="space-y-3">
      {/* Planned-vs-actual filter. 'Actual' is the real ledger (settle-up); */}
      {/* 'Planned' is the budget/forecast view. */}
      {expenses.length > 0 && (
        <SegmentedTablist
          label="Filter expenses"
          panelId="expenses-list-panel"
          options={EXPENSE_VIEWS}
          value={view}
          onChange={setView}
          className="grid grid-cols-3 gap-1 bg-bg-card"
          tabClassName="capitalize text-sm"
        />
      )}

      {/* Edit form. The add form stays mounted but hidden, so its typed text survives the edit. */}
      {editTarget && !readOnly && (
        <div ref={editFormRef}>
        <ExpenseForm
          key={editTarget.id}
          members={members}
          currentUserId={currentUserId}
          currency={currency}
          initial={editTarget}
          canChangePayer={
            editTarget.paid_by === currentUserId || editTarget.created_by === currentUserId || isOwner
          }
          busy={editExpense.isPending}
          onSubmit={(request) => {
            const current = expenses.find((e) => e.id === editTarget.id);
            return editExpense.mutateAsync({
              id: editTarget.id,
              request: mergeExpenseEdit(memberIds, editTarget, current, request),
            });
          }}
          onCancel={() => setEditTarget(null)}
        />
        </div>
      )}

      {/* Expense list (filtered by the planned-vs-actual view) */}
      <div id="expenses-list-panel">
      {/* Keyed by the filter: a new view is another list, not rows that came and went. */}
      <GlideOnChange key={view} ids={visibleExpenses.map(rowKey)} />
      {expenses.length === 0 && readOnly ? (
        <p className="text-sm text-text-secondary">No expenses were added.</p>
      ) : expenses.length === 0 ? (
        <EmptyState
          compact
          title="No expenses yet"
          description={crewFormCopy.expense.emptyHint}
        />
      ) : visibleExpenses.length === 0 ? (
        <EmptyState
          icon={<DollarSign className="w-12 h-12" aria-hidden="true" />}
          title={view === 'planned' ? 'No planned expenses' : 'No actual expenses'}
          description={
            view === 'planned'
              ? 'Add a planned expense to start a budget for this trip.'
              : 'Nothing has been spent yet.'
          }
        />
      ) : (
        <ul className="space-y-2">
          {visibleExpenses.map((e) => {
            const cat = expenseCategoryFor(e.category);
            const mayRemove = e.paid_by === currentUserId || e.created_by === currentUserId || isOwner;
            return (
              <ExpenseItem
                key={rowKey(e)}
                id={e.id}
                description={e.description}
                amount={e.amount}
                paidByName={e.paid_by_name}
                paidByMe={e.paid_by === currentUserId}
                splitCount={e.split_with.length}
                category={cat}
                planned={e.planned}
                optimistic={e._optimistic}
                currency={currency}
                shareLine={
                  expenseShareLine(e, currentUserId, memberIds, currency)
                }
                trailLine={expenseTrailLine(e, members)}
                canEdit={!readOnly && !e._optimistic && !isInFlight(e)}
                onEdit={() => setEditTarget(e)}
                canRemove={!readOnly && !e._optimistic && !isInFlight(e) && mayRemove}
                onRemove={() => setRemoveTarget(e)}
                isRemoving={removeExpense.isPending}
              />
            );
          })}
        </ul>
      )}
      </div>

      {view !== 'planned' && payments.length > 0 && (
        <div data-flip>
        <PaymentsList
          payments={payments}
          members={members}
          currentUserId={currentUserId}
          currency={currency}
          nameOf={nameOf}
          undoPending={removeExpense.isPending}
          onUndo={setUndoTarget}
          readOnly={readOnly}
        />
        </div>
      )}
      </div>

      <ConfirmDialog
        open={undoTarget !== null}
        onOpenChange={(open) => {
          if (!open) setUndoTarget(null);
        }}
        title="Undo this payment?"
        description={
          undoTarget
            ? undoPaymentConfirmMessage(describePayment(undoTarget, currentUserId, nameOf, currency))
            : undefined
        }
        confirmLabel="Undo payment"
        destructive
        busy={removeExpense.isPending}
        onConfirm={() => {
          if (undoTarget) removeExpense.mutate(undoTarget.id);
        }}
      />
      <ConfirmDialog
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null);
        }}
        title="Remove expense"
        description={
          removeTarget
            ? removeExpenseConfirmMessage(removeTarget.description, formatAmount(removeTarget.amount, currency))
            : undefined
        }
        confirmLabel="Remove"
        destructive
        busy={removeExpense.isPending}
        onConfirm={() => {
          if (removeTarget) removeExpense.mutate(removeTarget.id);
        }}
      />
      <ConfirmDialog
        open={paidTarget !== null}
        onOpenChange={(open) => {
          if (!open) setPaidTarget(null);
        }}
        title="Record payment"
        description={paidTarget ? confirmPaidMessage(paidTarget, formatAmount(paidTarget.amount, currency)) : undefined}
        confirmLabel="Yes, I paid"
        busy={settle.isPending}
        onConfirm={() => {
          if (paidTarget) createSettleUpFlow(paidTarget, (req) => settle.mutateAsync(req), currency).confirmPaid().catch(() => {});
        }}
      />
    </div>
  );
}
