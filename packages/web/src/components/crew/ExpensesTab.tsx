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
  CrewMember,
  CrewSettlementPlan,
  CrewSettlement,
} from '@festie/shared/types';
import {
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
  myPayments as selectMyPayments,
  myReceipts as selectMyReceipts,
  activityTimeLabel,
  EXPENSE_VIEW_LABELS,
} from '@festie/shared/utils';
import { moneyLead } from '@festie/shared/utils/crewLead';
import { CREW_LEAD_COPY } from '@festie/shared/constants/crewLeadCopy';
import { expenseCategoryFor } from '@festie/shared/constants';
import { useToast } from '../../lib/toastContext';
import { GlideOnChange } from '../../lib/flip';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';
import StaleNote from './StaleNote';
import Skeleton, { SkeletonGroup } from '../ui/Skeleton';
import { loadErrorMessage } from './loadErrorMessage';
import CurrencyRow from './CurrencyRow';
import ExpenseItem from './ExpenseItem';
import ExpenseForm from './ExpenseForm';
import MoneyLead from './MoneyLead';
import PaymentsToConfirm from './PaymentsToConfirm';
import SettleUpCard, { type Balance, type SettleView } from './SettleUpCard';
import PaymentsList from './PaymentsList';
import SectionLabel from '../features/SectionLabel';
import ConfirmDialog from '../ui/ConfirmDialog';
import { Plus } from 'lucide-react';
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
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

type RawExpense = CrewExpense;

interface Props {
  crewId: string;
  members: CrewMember[];
  currentUserId: string;
  /** Archived festival: no add, edit, remove or settle controls. */
  readOnly?: boolean;
}

const EXPENSE_VIEWS = (['actual', 'planned', 'all'] as const).map((v) => ({ value: v, label: EXPENSE_VIEW_LABELS[v] }));

/** The button that opens an expense, so the focus can go to its row. */
const expenseRowButton = (id?: string) => document.getElementById(`expense-${id}`)?.querySelector('button') ?? null;
const addExpenseButton = () => document.getElementById('add-expense-new');

/** Each crew has its own money page, so no draft, open question or running save of one crew reaches the next. */
export default function ExpensesTab(props: Props) {
  return <CrewMoney key={props.crewId} {...props} />;
}

function CrewMoney({ crewId, members, currentUserId, readOnly = false }: Props) {
  const { toast, toastError } = useToast();
  const qc = useQueryClient();
  const settleExpense = useCrewStore((s) => s.settleExpense);
  const updateExpense = useCrewStore((s) => s.updateExpense);
  const confirmPayment = useCrewStore((s) => s.confirmPayment);
  const remindPayment = useCrewStore((s) => s.remindPayment);
  const setExpenseCurrency = useCrewStore((s) => s.setExpenseCurrency);
  const isOwner = useCrewStore((s) => s.activeCrew?.owner === currentUserId);
  const crewName = useCrewStore((s) => s.activeCrew?.name) || 'Your crew';
  // The add form. Closed, it stays mounted, so its typed text is there again on the next open (`typed`); else the next
  // open is a new form (`id`). `draft` is the expense that a failed create hands back.
  const [adding, setAdding] = useState<{ id: number; open: boolean; typed: boolean; draft?: RawExpense }>({ id: 0, open: false, typed: false });
  const openAddForm = () => setAdding((a) => (a.typed ? { ...a, open: true } : { id: a.id + 1, open: true, typed: false }));
  // The row stays set while its sheet leaves the screen. Each open is a new form (`id`), so an edit starts from the row.
  const [editing, setEditing] = useState<{ id: number; row: RawExpense; open: boolean } | null>(null);
  const openEditForm = (row: RawExpense) => setEditing((e) => ({ id: (e?.id ?? 0) + 1, row, open: true }));
  const closeEditForm = () => setEditing((e) => e && { ...e, open: false });
  // Settle-up records a payment only after the user confirms they paid; the
  // payee's links show first. Records the exact netted plan amount.
  const [paidTarget, setPaidTarget] = useState<CrewSettlement | null>(null);
  const [removeTarget, setRemoveTarget] = useState<RawExpense | null>(null);
  // Outlives the target: the question hands the focus back after it has closed.
  const removeRowId = useRef<string>(undefined);
  const [undoTarget, setUndoTarget] = useState<RawExpense | null>(null);

  // Planned-vs-actual filter for the list. 'actual' = the real ledger (what
  // feeds settle-up); 'planned' = the budget/forecast view; 'all' = both.
  const [view, setView] = useState<'all' | 'actual' | 'planned'>('actual');
  // Settle-up view. 'fewest' = the netted greedy min-cash-flow plan (fewest
  // transfers, never a stranger-to-pay); 'everyone' = every member's gross net balance. Null until the user picks one.
  const [pickedSettleView, setSettleView] = useState<SettleView | null>(null);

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
      setAdding((a) => ({ ...a, open: false, typed: false }));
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
        // A form that is open already holds the next expense, and that one wins.
        setAdding((a) => (a.open ? a : { id: a.id + 1, open: true, typed: true, draft: expenseRow('', payload) }));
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
      closeEditForm();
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
    // Read before the delete, while the row still has neighbours. The next one is a row that the user may remove too.
    onMutate: (id) => {
      const rows = [...document.querySelectorAll<HTMLElement>(undoTarget ? '[id^="undo-payment-"]' : '[data-removable]')];
      const at = rows.findIndex((r) => r.id === (undoTarget ? 'undo-payment-' : 'expense-') + id);
      const next = rows[at + 1] ?? rows[at - 1];
      return { id, next: undoTarget ? next : (next?.querySelector('button') ?? undefined) };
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
    (removal.next?.isConnected ? removal.next : addExpenseButton())?.focus();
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
  const unsettled = selectNonZeroBalances(balances).length > 0;
  const toConfirm = paymentsToConfirm(expenses, currentUserId);
  const memberIds = members.map((m) => m.userId);
  const lead = moneyLead({
    plan: plan ?? { balances, settlements, currency },
    // A payment that waits counts as waiting although the list holds it already: the plan can still ask for the money.
    payments: [...waitingPayments, ...settlementPayments(expenses).filter((p) => !waitingPayments.some((w) => w.id === rowKey(p)))],
    selfUserId: currentUserId,
    readOnly,
  });
  // When the lead is your one payment, the list opens on the balances, so nothing stands twice.
  const settleView = pickedSettleView ?? (lead.kind === 'owe' && lead.person ? 'everyone' : 'fewest');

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
      <SkeletonGroup className="space-y-3 pt-6">
        <Skeleton className="w-28" />
        <Skeleton className="h-9 w-40" />
        <Skeleton className="h-13 rounded-full" />
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-3 pt-2">
            <Skeleton variant="circle" />
            <Skeleton className="flex-1" />
          </div>
        ))}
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
    <div className="page-panes">
      <div>
      <StaleNote
        show={isError || planError}
        onRetry={() => {
          if (isError) void refetch();
          if (planError) void refetchPlan();
        }}
      />
      <MoneyLead
        lead={lead}
        members={members}
        currentUserId={currentUserId}
        currency={currency}
        settlePending={settle.isPending}
        onPay={setPaidTarget}
        onAdd={openAddForm}
      />

      {/* Payments the current user was paid, waiting on "I got paid" / "Not received". */}
      {!readOnly && toConfirm.length > 0 && (
        <PaymentsToConfirm
          payments={toConfirm}
          members={members}
          currency={currency}
          nameOf={nameOf}
          busy={confirm.isPending}
          onAnswer={(answer) => confirm.mutate(answer)}
        />
      )}

      {/* Settle up: toggle between the netted "Fewest payments" plan (fewest transfers,
          never a stranger-to-pay) and "Everyone's balance" (per-member balances). Fewest
          payments surfaces one actionable net line per crew member: "You owe {name}"
          (settle-able) / "{name} owes you" (with a reminder button). */}
      {(settlements.length > 0 || unsettled) && (
        <SettleUpCard
          members={members}
          leadPayeeId={lead.main && lead.kind === 'owe' ? lead.person?.userId : undefined}
          myPayments={myPayments}
          myReceipts={myReceipts}
          // The settled ones stand in the list too, so nobody has to ask who is missing.
          nonZeroBalances={unsettled ? balances : []}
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

      <div>
      <SectionLabel
        action={
          !readOnly &&
          lead.main !== 'add-expense' && (
            <Button id="add-expense-new" variant="quiet" icon={<Plus />} aria-label="Add expense" onClick={openAddForm}>
              Add
            </Button>
          )
        }
      >
        Expenses
      </SectionLabel>
      {/* Planned-vs-actual filter. 'Spent' is the real ledger (settle-up); */}
      {/* 'Planned' is the budget/forecast view. */}
      {expenses.length > 0 && (
        <SegmentedTablist
          label="Filter expenses"
          panelId="expenses-list-panel"
          options={EXPENSE_VIEWS}
          value={view}
          onChange={setView}
          className="mb-2 grid max-w-72 grid-cols-3 gap-1"
          tabClassName="px-2 text-sm"
        />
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
        <p className="py-3 text-sm text-text-secondary">
          {view === 'planned' ? `No planned expenses.${readOnly ? '' : ' Add one to start a budget for this trip.'}` : 'Nothing spent yet.'}
        </p>
      ) : (
        <ul>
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
                addedLine={activityTimeLabel(Date.parse(e.created_at))}
                saving={isInFlight(e)}
                canEdit={!readOnly && !e._optimistic}
                onEdit={() => openEditForm(e)}
                canRemove={!readOnly && !e._optimistic && mayRemove}
                onRemove={() => {
                  removeRowId.current = e.id;
                  setRemoveTarget(e);
                }}
                isRemoving={removeExpense.isPending}
              />
            );
          })}
        </ul>
      )}
      </div>

      <div data-flip>
        {totalSpent > 0 && (
          // A live total snaps to its value; re-keying replays the 200 ms flash on every change.
          <p key={totalSpent} className="value-flash rounded py-2 text-sm text-text-secondary tabular-nums [overflow-wrap:anywhere]">
            {CREW_LEAD_COPY.money.spent(crewName, formatAmount(totalSpent, currency))}
          </p>
        )}
        {totalPlanned > 0 && view !== 'actual' && (
          <p className="pb-2 text-sm text-text-secondary tabular-nums">{formatAmount(totalPlanned, currency)} planned.</p>
        )}
        <CurrencyRow
          currency={currency}
          canChange={isOwner && currency !== 'USD' && !readOnly}
          busy={changeCurrency.isPending}
          onChange={(code) => changeCurrency.mutate(code)}
        />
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

      {!readOnly && adding.id > 0 && (
        <ExpenseForm
          key={adding.id}
          open={adding.open}
          members={members}
          currentUserId={currentUserId}
          currency={currency}
          draft={adding.draft}
          busy={addExpense.isPending}
          onSubmit={(request) => addExpense.mutateAsync(request)}
          onCancel={(typed) => setAdding((a) => ({ ...a, open: false, typed }))}
          returnFocusTo={addExpenseButton}
        />
      )}
      {!readOnly && editing && (
        <ExpenseForm
          key={editing.id}
          open={editing.open}
          members={members}
          currentUserId={currentUserId}
          currency={currency}
          initial={editing.row}
          canChangePayer={editing.row.paid_by === currentUserId || editing.row.created_by === currentUserId || isOwner}
          busy={editExpense.isPending}
          onSubmit={(request) => {
            const current = expenses.find((e) => e.id === editing.row.id);
            return editExpense.mutateAsync({
              id: editing.row.id,
              request: mergeExpenseEdit(memberIds, editing.row, current, request),
            });
          }}
          onCancel={closeEditForm}
          returnFocusTo={() => expenseRowButton(editing.row.id)}
        />
      )}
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
        returnFocusTo={() => expenseRowButton(removeRowId.current)}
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
