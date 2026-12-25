import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { View, Text, type TextInputInstance, Linking, AccessibilityInfo } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { duration as motionDuration } from '@festie/shared/tokens';
import { useCrewStore, useFestivalStore, useUIStore } from '@festie/shared/stores';
import { useCrewDaysIndex, useFestivalReadOnly } from '@festie/shared/hooks';
import type { CrewExpense, CrewMember, CrewSettlement, CreateCrewExpenseRequest } from '@festie/shared/types';
import { mapErrorToUserMessage } from '@festie/shared/services';
import {
  activityTimeLabel,
  formatAmount,
  formatCents,
  toCents,
  evenShares,
  splitDraft,
  storedPayer,
  formerPayerLabel,
  formerSplitMembers,
  isDefaultSplit,
  isSoloExpense,
  isSplitOpen,
  toggleSplitMember,
  startUneven,
  splitEvenly,
  splitByDays,
  canSplitByDays,
  checkSplit,
  memberSummary,
  expenseShareLine,
  mergeExpenseEdit,
  settlementSentence,
  balanceSentence,
  paymentsToConfirm,
  paymentStatusLine,
  expenseTrailLine,
  isPending,
  payOptionsFor,
  createSettleUpFlow,
  confirmPaidMessage,
  paymentReceiptMessage,
  removeExpenseConfirmMessage,
  undoPaymentConfirmMessage,
  settlementPayments,
  isPaymentWaiting,
  paymentWaitingNote,
  describePayment,
  QUEUED_WRITE_MESSAGE,
  writeOutcomeMessage,
  sanitizeAmountInput,
  canAddExpense,
  expenseAmountError,
  actualExpenses as selectActualExpenses,
  plannedExpenses as selectPlannedExpenses,
  sumExpenseAmounts,
  visibleExpenses as selectVisibleExpenses,
  EXPENSE_VIEW_LABELS,
  payerSummary,
  splitSummary,
  nonZeroBalances as selectNonZeroBalances,
  myPayments as selectMyPayments,
  myReceipts as selectMyReceipts,
} from '@festie/shared/utils';
import { CREW_LEAD_COPY } from '@festie/shared/constants/crewLeadCopy';
import { moneyLead } from '@festie/shared/utils/crewLead';
import { remindedUserIdsToday } from '@festie/shared/utils/crewManage';
import { crewFormCopy } from '@festie/shared/utils/crewFormCopy';
import { createFormTurn } from '@festie/shared/utils/formTurn';
import { useKeptState } from '@festie/shared/hooks/useKeptState';
import { EXPENSE_CATEGORIES, expenseCategoryFor } from '@festie/shared/constants';
import { makeStyles, typeScaleCap, typeStyle, useLargeText, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { ask } from '../lib/ask';
import { EXPENSE_SIGN } from '../lib/expenseIcon';
import AppPressable from './AppPressable';
import Button from './Button';
import CrewSectionPlaceholder from './CrewSectionPlaceholder';
import CrewSyncMarker from './CrewSyncMarker';
import { isInFlight, rowKey } from '@festie/shared/utils/inFlightRows';
import SectionLabel from './SectionLabel';
import Sign from './Sign';
import TextField from './TextField';
import CrewColumns from './crew/CrewColumns';
import CrewFormSheet from './crew/CrewFormSheet';
import CurrencyRow from './crew/CurrencyRow';
import ExpenseRow from './crew/ExpenseRow';
import MoneyLead, { type PayLink } from './crew/MoneyLead';
import MoneyRow from './crew/MoneyRow';
import { useStyles as useCrewStyles } from './crew/styles';
import { crewFormStyles } from './crew/formStyles';

interface CrewExpensesProps {
  crewId: string;
  members: CrewMember[];
  currentUserId: string;
  /** The label over the expenses. It stands here so the add button can share its row. */
  heading?: ReactNode;
}

/** Why there is no pay button for this person. */
const noPayLinkLine = (s: CrewSettlement, currency: string) =>
  Object.values(s.payeeHandles).some(Boolean)
    ? `${s.toName}'s payment apps don't support ${currency}. Pay them directly, then confirm here.`
    : CREW_LEAD_COPY.money.noPayName;

/**
 * The Money tab: what you owe or are owed and the next step, who owes whom, then the shared costs.
 * Mirrors the web ExpensesTab against the same endpoints, via the shared
 * crewStore actions (addExpense / removeExpense / settleExpense). The screen
 * owns the initial load.
 */
export default function CrewExpenses({ crewId, members, currentUserId, heading }: CrewExpensesProps) {
  const t = useTokens();
  const styles = useStyles();
  const crewStyles = useCrewStyles();
  const haptics = useHaptics();
  const reduceMotion = useReduceMotion();

  const loadedExpenses = useCrewStore((s) => s.expenses);
  const unsentPayments = useCrewStore((s) => s.unsentPayments);
  const expenses = useMemo(
    () => [...unsentPayments.filter((p) => p.crew_id === crewId), ...loadedExpenses],
    [unsentPayments, loadedExpenses, crewId],
  );
  const status = useCrewStore((s) => s.sectionStatus.expenses);
  const loadExpenses = useCrewStore((s) => s.loadExpenses);
  const balances = useCrewStore((s) => s.expenseBalances);
  const settlements = useCrewStore((s) => s.settlements);
  const addExpense = useCrewStore((s) => s.addExpense);
  const removeExpense = useCrewStore((s) => s.removeExpense);
  const settleExpense = useCrewStore((s) => s.settleExpense);
  const updateExpense = useCrewStore((s) => s.updateExpense);
  const confirmPayment = useCrewStore((s) => s.confirmPayment);
  const remindPayment = useCrewStore((s) => s.remindPayment);
  const remindedOn = useCrewStore((s) => s.remindedOn);
  const setExpenseCurrency = useCrewStore((s) => s.setExpenseCurrency);
  const currency = useCrewStore((s) => s.expenseCurrency);
  const isOwner = useCrewStore((s) => s.activeCrew?.owner === currentUserId);
  const crewName = useCrewStore((s) => s.activeCrew?.name) || 'Your crew';

  const readOnly = useFestivalReadOnly();
  const memberIds = members.map((m) => m.userId);
  const meFirst = [
    ...members.filter((m) => m.userId === currentUserId),
    ...members.filter((m) => m.userId !== currentUserId),
  ];
  // The Money tab unmounts on a tab change. The form is kept, so a failed add or a save that ends later finds it.
  const form = `expense-form:${currentUserId}:${crewId}`;
  const [showForm, setShowForm] = useKeptState(`${form}:open`, () => false);
  const [formTurn] = useKeptState(`${form}:turn`, createFormTurn);
  useEffect(() => formTurn.setOpen(showForm), [formTurn, showForm]);
  const [description, setDescription] = useKeptState(`${form}:description`, () => '');
  const [amount, setAmount] = useKeptState(`${form}:amount`, () => '');
  const [category, setCategory] = useKeptState<string>(`${form}:category`, () => 'other');
  const [planned, setPlanned] = useKeptState(`${form}:planned`, () => false);
  const [split, setSplit] = useKeptState(`${form}:split`, () => splitDraft(memberIds));
  const { splitWith, uneven, shareText } = split;
  const [editing, setEditing] = useKeptState<CrewExpense | null>(`${form}:editing`, () => null);
  // Null = not chosen: only an edit may leave the payer out, a new expense needs a valid one.
  const [paidBy, setPaidBy] = useKeptState<string | null>(`${form}:paidBy`, () => currentUserId);
  const fields = { description, amount, category, planned, split, paidBy };
  // New expenses closed without saving, newest last. A list, because a failed add can come back while one waits.
  const [drafts, setDrafts] = useKeptState<(typeof fields)[]>(`${form}:drafts`, () => []);
  const formerPayer = editing ? formerPayerLabel(memberIds, editing) : null;
  // Editing someone else's row: only the payer, the adder or the owner may move who paid.
  const payerLocked =
    !!editing && editing.paid_by !== currentUserId && editing.created_by !== currentUserId && !isOwner;
  // The rows the user opened. A split that cannot be saved also shows without this (see splitOpen).
  const [payerOpened, setPayerOpened] = useKeptState(`${form}:payerOpened`, () => false);
  const [splitOpened, setSplitOpened] = useKeptState(`${form}:splitOpened`, () => false);
  const daysIndex = useCrewDaysIndex();
  const dayCount = useFestivalStore((s) => s.days.length);
  const [busy, setBusy] = useKeptState(`${form}:busy`, () => false);
  const amountRef = useRef<TextInputInstance>(null);
  // At large text the settle switch takes its own row, so no word of it breaks.
  const largeText = useLargeText();
  const [settling, setSettling] = useState(false);
  const settlingRef = useRef(false);
  const remindingRef = useRef(false);
  const [reminding, setReminding] = useState(false);
  // The store marks a sent reminder, or a 409 saying one already went out today.
  const remindedUserIds = useMemo(() => remindedUserIdsToday(remindedOn, crewId), [remindedOn, crewId]);
  // Planned-vs-actual filter. 'actual' = the real ledger (feeds settle-up);
  // 'planned' = the budget/forecast view; 'all' = both.
  const [view, setView] = useState<'all' | 'actual' | 'planned'>('actual');
  // Settle-up view. 'fewest' = the netted greedy min-cash-flow plan (fewest
  // transfers, never a stranger-to-pay); 'everyone' = every member's net balance. Null until the user picks one.
  const [pickedSettleView, setSettleView] = useState<'fewest' | 'everyone' | null>(null);

  const reset = () => {
    setDescription('');
    setAmount('');
    setCategory('other');
    setPlanned(false);
    setSplit(splitDraft(memberIds));
    setPaidBy(currentUserId);
    setPayerOpened(false);
    setSplitOpened(false);
    setEditing(null);
    setShowForm(false);
  };

  // A form that starts on other values than "I paid, everyone splits" shows them.
  const openChangedRows = (payer: string | null, from: Pick<typeof split, 'splitWith' | 'uneven'>) => {
    setPayerOpened(payer !== currentUserId);
    setSplitOpened(!isDefaultSplit(memberIds, from));
  };

  // Opens the row too: one that shows only because of a problem would close under the finger that fixes it.
  const changeSplit = (next: (s: typeof split) => typeof split) => {
    setSplitOpened(true);
    setSplit(next);
  };

  const openCreate = () => {
    reset();
    const draft = drafts.at(-1);
    if (draft) {
      // Nobody can untick a person who left the crew since, so such a split starts over.
      const kept = draft.split.splitWith.every((id) => memberIds.includes(id)) ? draft.split : splitDraft(memberIds);
      setDrafts((d) => d.slice(0, -1));
      setDescription(draft.description);
      setAmount(draft.amount);
      setCategory(draft.category);
      setPlanned(draft.planned);
      setSplit(kept);
      setPaidBy(draft.paidBy);
      openChangedRows(draft.paidBy, kept);
    }
    setShowForm(true);
  };

  const closeForm = () => {
    // A save that lands later resets the form, which must still be that edit.
    if (busy) return;
    if (!editing && (description.trim() || amount)) setDrafts((d) => [...d, fields]);
    reset();
  };

  const startEdit = (e: CrewExpense) => {
    // A save that lands later resets the form, which must still be that edit.
    if (busy) return;
    setEditing(e);
    setDescription(e.description);
    setAmount(String(e.amount));
    setCategory(e.category);
    setPlanned(e.planned === true);
    setSplit(splitDraft(memberIds, e));
    setPaidBy(storedPayer(memberIds, e));
    // The stored split, so a plan that drops a former member opens as well.
    openChangedRows(e.paid_by, { ...splitDraft(memberIds, e), splitWith: e.split_with });
    setShowForm(true);
  };

  // Actual spend feeds the ledger; planned is the forecast/budget total. Keep
  // them separate so a budget row never inflates "total spent".
  const actualExpenses = selectActualExpenses(expenses);
  const plannedExpenses = selectPlannedExpenses(expenses);
  const totalSpent = sumExpenseAmounts(actualExpenses);
  const totalPlanned = sumExpenseAmounts(plannedExpenses);
  // Without a planned row the three filters list the same rows, so there is nothing to choose.
  const hasPlanned = plannedExpenses.length > 0;
  const shownView = hasPlanned ? view : 'actual';
  const visibleExpenses = selectVisibleExpenses(expenses, shownView);
  const payments = settlementPayments(expenses);
  const memberOf = (userId: string) => members.find((x) => x.userId === userId);
  const nameOf = (userId: string) => {
    const m = memberOf(userId);
    return m ? m.name || m.username || undefined : undefined;
  };
  const formerSplit = editing ? formerSplitMembers(memberIds, editing) : [];
  const splitNameOf = (userId: string) => nameOf(userId) ?? formerSplit.find((m) => m.userId === userId)?.name;
  const unsettled = selectNonZeroBalances(balances).length > 0;
  // My net position from the netted plan, one actionable line per crew member:
  //   myPayments — "You owe {toName} ${amt}" (settle-able by me)
  //   myReceipts — "{fromName} owes you ${amt}" (they settle; I can send a reminder)
  const myPayments = selectMyPayments(settlements, currentUserId);
  const myReceipts = selectMyReceipts(settlements, currentUserId);
  const lead = moneyLead({ plan: { balances, settlements, currency }, payments, selfUserId: currentUserId, readOnly });
  // When the lead is your one payment, the list opens on the balances, so nothing stands twice.
  const settleView = pickedSettleView ?? (lead.kind === 'owe' && lead.person ? 'everyone' : 'fewest');
  // The person whose pay buttons stand in the lead, so their row has none.
  const leadPayeeId = lead.main && lead.kind === 'owe' ? lead.person?.userId : undefined;

  const amt = Number(amount);
  const totalCents = toCents(amount);
  const { shares, assigned, error: shareProblem } = checkSplit(split, totalCents, currency);
  const removedNames = split.removed.map((id) => splitNameOf(id) ?? 'Crewmate');
  const payerOpen = payerOpened && !payerLocked;
  const splitOpen = isSplitOpen(splitOpened, splitWith, shareProblem);
  // Hidden rows must hold "I paid, for me", or a form that cannot be saved would not show why.
  const solo =
    isSoloExpense(memberIds, currentUserId, editing) && paidBy === currentUserId && isDefaultSplit(memberIds, split);
  const payerText = payerSummary(paidBy, currentUserId, paidBy ? nameOf(paidBy) : formerPayer);
  const splitText = splitSummary(memberIds, split);
  // Inline-validation message: amount typed but not one the server accepts.
  // (decimal-pad can still surface '-', '..', or trailing dots on some devices.)
  const amountError = expenseAmountError(amount, currency);
  const canAdd = canAddExpense(description, amt, splitWith.length) && !shareProblem && !amountError;
  const toConfirm = paymentsToConfirm(expenses, currentUserId);

  const handleAmountChange = (next: string) => {
    setAmount(sanitizeAmountInput(next));
  };

  // A new expense shows before the POST answers (the store inserts it), so its form closes at once and the
  // answer settles in the background. A failed add (the store surfaces the error) hands the form back,
  // once any other form open by then has closed.
  const addAtOnce = (request: CreateCrewExpenseRequest) => {
    const snapshot = fields;
    reset();
    addExpense(crewId, request)
      .then(
        (outcome) => {
          // Queued offline: the row shows "Not sent yet"; never celebrate it as sent.
          if (outcome === 'queued') AccessibilityInfo.announceForAccessibility(QUEUED_WRITE_MESSAGE);
          else haptics.success();
        },
        async (err) => {
          if (formTurn.isTaken()) {
            useUIStore
              .getState()
              .showToast(`Couldn't add "${request.description}". It comes back in Money when the open expense form closes.`, {
                kind: 'error',
              });
          }
          await formTurn.wait();
          throw err;
        },
      )
      .catch(() => {
        setDescription(snapshot.description);
        setAmount(snapshot.amount);
        setCategory(snapshot.category);
        setPlanned(snapshot.planned);
        setSplit(snapshot.split);
        setPaidBy(snapshot.paidBy);
        openChangedRows(snapshot.paidBy, snapshot.split);
        setShowForm(true);
      });
  };

  const handleAdd = async () => {
    if (!canAdd || busy) return;
    const request: CreateCrewExpenseRequest = {
      description: description.trim(),
      amount: amt,
      splitWith,
      category,
      planned,
      ...(payerLocked || !paidBy ? {} : { paidBy }),
      ...(uneven ? { shares } : {}),
    };
    if (!editing) {
      addAtOnce(request);
      return;
    }
    setBusy(true);
    try {
      const current = expenses.find((e) => e.id === editing.id);
      const outcome = await updateExpense(
        crewId,
        editing.id,
        mergeExpenseEdit(memberIds, editing, current, request),
      );
      // Queued offline: the row shows "Not sent yet"; never celebrate it as sent.
      if (outcome === 'queued') AccessibilityInfo.announceForAccessibility(QUEUED_WRITE_MESSAGE);
      else haptics.success();
      reset();
    } catch {
      // Error surfaced via the crew store.
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = (expense: CrewExpense) => {
    // A create still in flight has no server id yet.
    if (isInFlight(expense)) return;
    // R20 destructive-confirmation haptic: warn before the irreversible prompt.
    haptics.warning();
    ask(
      'Remove expense',
      removeExpenseConfirmMessage(expense.description, formatAmount(expense.amount, currency)),
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            removeExpense(crewId, expense.id).catch(() => {});
          },
        },
      ],
      { cancelable: true },
    );
  };

  const handleUndoPayment = (payment: CrewExpense) => {
    haptics.warning();
    ask(
      'Undo this payment?',
      undoPaymentConfirmMessage(describePayment(payment, currentUserId, nameOf, currency)),
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Undo payment',
          style: 'destructive',
          onPress: () => {
            removeExpense(crewId, payment.id)
              .then((outcome) =>
                useUIStore.getState().showToast(writeOutcomeMessage(outcome, 'Payment undone'), {
                  kind: outcome === 'queued' ? 'info' : 'success',
                }),
              )
              .catch(() => {});
          },
        },
      ],
      { cancelable: true },
    );
  };

  // Settle-up is pay first, record second: the payee's links show before this
  // button, and the settlement (the exact netted plan amount) is recorded only
  // after the user confirms they paid.
  const handleConfirmPaid = (s: CrewSettlement) => {
    // The ref (not state) blocks a second question: state is stale inside its callback.
    if (s.amount <= 0 || settlingRef.current) return;
    settlingRef.current = true;
    const unlock = () => { settlingRef.current = false; };
    ask('Record payment', confirmPaidMessage(s, formatAmount(s.amount, currency)), [
      { text: 'Cancel', style: 'cancel', onPress: unlock },
      {
        text: 'Yes, I paid',
        onPress: () => {
          // A repeat settle is a real second payment (random idempotency key), so block taps while in flight.
          setSettling(true);
          createSettleUpFlow(s, (req) => settleExpense(crewId, req), currency)
            .confirmPaid()
            .then((outcome) => {
              if (outcome !== 'queued') haptics.success();
              useUIStore.getState().showToast(writeOutcomeMessage(outcome, 'Payment recorded'), {
                kind: outcome === 'queued' ? 'info' : 'success',
              });
            })
            .catch(() => {})
            .finally(() => {
              settlingRef.current = false;
              setSettling(false);
            });
        },
      },
    ], { cancelable: true, onDismiss: unlock });
  };

  const handleConfirmReceived = (p: CrewExpense, received: boolean) => {
    const payer = nameOf(p.paid_by) || p.paid_by_name || 'Your crewmate';
    confirmPayment(crewId, p.id, received)
      .then((outcome) => {
        useUIStore.getState().showToast(writeOutcomeMessage(outcome, paymentReceiptMessage(payer, received)), {
          kind: outcome === 'queued' ? 'info' : 'success',
        });
      })
      .catch(() => {});
  };

  const handleRemind = (s: CrewSettlement) => {
    if (remindingRef.current || remindedUserIds.has(s.fromUserId)) return;
    remindingRef.current = true;
    setReminding(true);
    remindPayment(crewId, s.fromUserId)
      .then((outcome) => {
        const queued = outcome === 'queued';
        useUIStore.getState().showToast(queued ? QUEUED_WRITE_MESSAGE : `Reminder sent to ${s.fromName}.`, {
          kind: queued ? 'info' : 'success',
        });
        if (!queued) haptics.success();
      })
      .catch((err) => ask('Reminder not sent', mapErrorToUserMessage(err, 'Try again.')))
      .finally(() => {
        remindingRef.current = false;
        setReminding(false);
      });
  };

  // Open a payment app deep link (falls back to the https URL if the app isn't
  // installed / the scheme can't be opened).
  const openPayLink = async (links: PayLink) => {
    try {
      const supported = await Linking.canOpenURL(links.app);
      await Linking.openURL(supported ? links.app : links.web);
    } catch {
      Linking.openURL(links.web).catch(() => {});
    }
  };

  // Before the first load nobody knows what is owed, so nothing says "All settled up".
  const known = status === 'loaded' || expenses.length > 0;
  const leadAdds = known && lead.main === 'add-expense';

  // The button to add stands here unless it leads the page.
  const head = leadAdds ? (
    heading
  ) : (
    <View style={crewStyles.sectionHead}>
      {heading}
      {readOnly || showForm ? null : (
        <Button icon="add" label="Add expense" variant="quiet" size="sm" onPress={openCreate} accessibilityLabel="Add expense" />
      )}
    </View>
  );

  if (readOnly && status === 'loaded' && expenses.length === 0) {
    return (
      <View style={styles.container}>
        {head}
        <Text style={styles.empty}>No expenses were added.</Text>
      </View>
    );
  }

  const filterRow = hasPlanned ? (
    <View style={styles.filterRow}>
      {(['actual', 'planned', 'all'] as const).map((v) => {
        const active = shownView === v;
        return (
          <AppPressable
            key={v}
            style={[styles.filterTab, active && styles.switchOn]}
            onPress={() => {
              if (!active) haptics.select();
              setView(v);
            }}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`${EXPENSE_VIEW_LABELS[v]}, show ${EXPENSE_VIEW_LABELS[v].toLowerCase()} expenses`}
          >
            <Text
              style={[styles.switchText, active && styles.switchTextOn]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
            >
              {EXPENSE_VIEW_LABELS[v]}
            </Text>
          </AppPressable>
        );
      })}
    </View>
  ) : null;

  const settleSwitch = (
    <View style={styles.ledgerHeader}>
      <SectionLabel style={styles.labelFlush}>Settle up</SectionLabel>
      <View style={[styles.settleToggle, largeText && styles.settleToggleLarge]}>
        {(['fewest', 'everyone'] as const).map((v) => {
          const active = settleView === v;
          return (
            <AppPressable
              key={v}
              style={[styles.settleToggleTab, active && styles.switchOn]}
              onPress={() => {
                if (!active) haptics.select();
                setSettleView(v);
              }}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={v === 'fewest' ? 'Fewest payments, show fewest payments' : "Everyone's balance, show everyone's balance"}
            >
              <Text style={[styles.switchText, active && styles.switchTextOn]}>{v === 'fewest' ? 'Fewest payments' : 'Everyone'}</Text>
            </AppPressable>
          );
        })}
      </View>
    </View>
  );

  const fewestPayments =
    myPayments.length === 0 && myReceipts.length === 0 ? (
      <Text style={styles.quiet}>You're all settled up.</Text>
    ) : (
      <>
        {/* You owe {name}. Step 1: the payee's pay links. Step 2, "I've paid", records the settlement after a confirm. */}
        {myPayments.map((s, i) => {
          const options = payOptionsFor(s, currency);
          const waiting = isPaymentWaiting(expenses, currentUserId, s.toUserId);
          const buttons = !readOnly && s.toUserId !== leadPayeeId;
          return (
            <MoneyRow
              key={`pay-${s.toUserId}`}
              sentence={settlementSentence(s, currentUserId, currency)}
              amount={formatCents(s.amountCents, currency)}
              member={memberOf(s.toUserId)}
              name={s.toName}
              divider={i > 0}
              second={
                <>
                  {buttons && !waiting && options.length === 0 ? <Text style={styles.quiet}>{noPayLinkLine(s, currency)}</Text> : null}
                  {waiting && !readOnly ? <Text style={styles.splitHint}>{paymentWaitingNote(s.toName)}</Text> : null}
                </>
              }
            >
              {buttons ? (
                <>
                  {/* No link while a payment waits: the money already went. */}
                  {waiting
                    ? null
                    : options.map((o, at) => (
                        <Button
                          key={o.label}
                          variant={at === 0 ? 'secondary' : 'quiet'}
                          label={`Pay with ${o.label}`}
                          accessibilityLabel={`Pay with ${o.label}: ${s.toName}`}
                          onPress={() => void openPayLink(o.link)}
                        />
                      ))}
                  <Button
                    variant={options.length > 0 ? 'quiet' : 'secondary'}
                    label="I've paid"
                    onPress={() => handleConfirmPaid(s)}
                    disabled={settling || waiting}
                    accessibilityState={{ disabled: settling || waiting, busy: settling }}
                    accessibilityLabel={`I've paid ${s.toName}. Record the payment`}
                  />
                </>
              ) : null}
            </MoneyRow>
          );
        })}
        {/* {name} owes you: the other person settles, and you can remind them. */}
        {myReceipts.map((s, i) => (
          <MoneyRow
            key={`get-${s.fromUserId}`}
            sentence={settlementSentence(s, currentUserId, currency)}
            amount={formatCents(s.amountCents, currency)}
            member={memberOf(s.fromUserId)}
            name={s.fromName}
            divider={myPayments.length + i > 0}
          >
            {readOnly ? null : (
              <Button
                variant="quiet"
                icon={(size, color) => <Sign name="bell" size={size} color={color} />}
                label={remindedUserIds.has(s.fromUserId) ? 'Reminded today' : 'Remind'}
                onPress={() => handleRemind(s)}
                disabled={reminding || remindedUserIds.has(s.fromUserId)}
                accessibilityState={{ disabled: reminding || remindedUserIds.has(s.fromUserId), busy: reminding }}
                accessibilityLabel={
                  remindedUserIds.has(s.fromUserId)
                    ? `Reminded today: ${s.fromName}`
                    : `Remind ${s.fromName} to pay you`
                }
              />
            )}
          </MoneyRow>
        ))}
      </>
    );

  // The settled ones stand in the list too, so nobody has to ask who is missing.
  const everyonesBalance = unsettled ? (
    balances.map((b, i) => (
      <MoneyRow
        key={b.userId}
        sentence={balanceSentence(b, currentUserId, currency)}
        amount={formatAmount(Math.abs(b.balance), currency)}
        member={memberOf(b.userId)}
        name={b.username}
        divider={i > 0}
      />
    ))
  ) : (
    <Text style={styles.quiet}>Everyone's balance is zero.</Text>
  );

  const summary = known ? (
    <>
      <MoneyLead
        lead={lead}
        members={members}
        currentUserId={currentUserId}
        currency={currency}
        settling={settling}
        noLink={lead.settlements[0] && noPayLinkLine(lead.settlements[0], currency)}
        lockedNote={readOnly ? crewFormCopy.readOnly : undefined}
        onPay={handleConfirmPaid}
        onOpenLink={(link) => void openPayLink(link)}
        add={
          <Button
            icon="add"
            label="Add expense"
            size="lg"
            fullWidth
            onPress={openCreate}
            // While the form is open, its own button has this name.
            accessibilityLabel={showForm ? undefined : 'Add expense'}
          />
        }
      />

      {/* Payments that somebody says they sent you: you answer whether the money came. */}
      {!readOnly && toConfirm.length > 0 ? (
        <View>
          <SectionLabel>To confirm</SectionLabel>
          {toConfirm.map((p, i) => {
            const payer = nameOf(p.paid_by) || p.paid_by_name || 'A crewmate';
            const sum = formatAmount(p.amount, currency);
            return (
              <MoneyRow
                key={p.id}
                sentence={`${payer} says they paid you ${sum}`}
                amount={sum}
                member={memberOf(p.paid_by)}
                name={payer}
                divider={i > 0}
              >
                <Button
                  variant="secondary"
                  label="I got paid"
                  accessibilityLabel={`I got paid: ${payer} paid you`}
                  onPress={() => handleConfirmReceived(p, true)}
                />
                <Button
                  variant="quiet"
                  label="Not received"
                  accessibilityLabel={`Not received from ${payer}`}
                  onPress={() => handleConfirmReceived(p, false)}
                />
              </MoneyRow>
            );
          })}
        </View>
      ) : null}

      {settlements.length > 0 || unsettled ? (
        <View>
          {settleSwitch}
          {settleView === 'fewest' ? fewestPayments : everyonesBalance}
        </View>
      ) : null}
    </>
  ) : null;

  const list = (
    <>
      {head}
      {filterRow}
      {expenses.length === 0 && status !== 'loaded' ? (
        <CrewSectionPlaceholder
          status={status}
          noun="expenses"
          onRetry={() => void loadExpenses(crewId).catch(() => {})}
        />
      ) : expenses.length === 0 ? (
        <>
          <Text style={styles.fieldLabel}>No expenses yet.</Text>
          <Text style={styles.fieldLabel}>{crewFormCopy.expense.emptyHint}</Text>
        </>
      ) : visibleExpenses.length === 0 ? (
        <Text style={styles.empty}>Nothing spent yet.</Text>
      ) : (
        <View>
          {visibleExpenses.map((e, i) => {
            // A queued create has no server id yet, so it cannot be changed.
            const mayChange = !readOnly && !isPending(e);
            const payer = e.paid_by === currentUserId ? 'You' : nameOf(e.paid_by) || e.paid_by_name || 'Someone';
            return (
              <Animated.View key={rowKey(e)} entering={reduceMotion ? undefined : FadeIn.duration(motionDuration.med)}>
                <ExpenseRow
                  item={e}
                  name={e.description}
                  icon={expenseCategoryFor(e.category).icon}
                  amount={formatAmount(e.amount, currency)}
                  kind={e.planned ? 'Planned' : `${payer} paid`}
                  splitCount={e.split_with.length}
                  shareLine={expenseShareLine(e, currentUserId, memberIds, currency)}
                  trailLine={expenseTrailLine(e, members)}
                  addedLine={activityTimeLabel(Date.parse(e.created_at))}
                  canEdit={mayChange}
                  canRemove={mayChange && (e.paid_by === currentUserId || e.created_by === currentUserId || isOwner)}
                  saving={isInFlight(e)}
                  divider={i > 0}
                  onSelect={(act) => (act === 'edit' ? startEdit(e) : handleRemove(e))}
                />
              </Animated.View>
            );
          })}
        </View>
      )}

      {totalSpent > 0 ? (
        <Text style={[styles.quiet, styles.tabularNums]}>
          {CREW_LEAD_COPY.money.spent(crewName, formatAmount(totalSpent, currency))}
        </Text>
      ) : null}
      {hasPlanned && shownView !== 'actual' ? (
        <Text style={[styles.quiet, styles.tabularNums]}>{formatAmount(totalPlanned, currency)} planned.</Text>
      ) : null}
      {isOwner && !readOnly && currency !== 'USD' ? (
        <CurrencyRow currency={currency} onChange={(code) => void setExpenseCurrency(crewId, code).catch(() => {})} />
      ) : expenses.length > 0 ? (
        <Text style={styles.splitHint}>Amounts in {currency}</Text>
      ) : null}

      {shownView !== 'planned' && payments.length > 0 ? (
        <View>
          <SectionLabel>Paid already</SectionLabel>
          {payments.map((p) => (
            <MoneyRow
              key={p.id}
              sentence={describePayment(p, currentUserId, nameOf, currency)}
              amount={formatAmount(p.amount, currency)}
              member={memberOf(p.paid_by)}
              name={nameOf(p.paid_by) || p.paid_by_name || 'A crewmate'}
              payment={p}
              second={paymentStatusLine(p, members, currentUserId)}
              refused={<CrewSyncMarker item={p} />}
              divider={p !== payments[0]}
            >
              {!readOnly && p.paid_by === currentUserId && !isPending(p) ? (
                <Button
                  variant="quiet"
                  label="Undo payment"
                  style={styles.undoButton}
                  onPress={() => handleUndoPayment(p)}
                  accessibilityLabel={`Undo payment: ${describePayment(p, currentUserId, nameOf, currency)}`}
                />
              ) : null}
            </MoneyRow>
          ))}
        </View>
      ) : null}
    </>
  );

  return (
    <View style={styles.container}>
      {readOnly ? null : (
        <CrewFormSheet
          visible={showForm}
          title={editing ? 'Edit expense' : 'New expense'}
          onClose={closeForm}
          footer={
            <>
              <Button
                label={editing ? 'Save changes' : 'Add'}
                size="lg"
                loading={busy}
                loadingLabel={editing ? 'Saving…' : 'Adding…'}
                disabled={!canAdd}
                onPress={handleAdd}
                accessibilityLabel={editing ? 'Save changes to expense' : 'Add expense'}
                accessibilityHint={canAdd || splitWith.length === 0 ? undefined : crewFormCopy.expense.needsFields}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              />
              {!canAdd && splitWith.length > 0 && !shareProblem ? (
                <Text style={styles.splitHint} maxFontSizeMultiplier={MAX_FONT_SCALE}>{crewFormCopy.expense.needsFields}</Text>
              ) : null}
            </>
          }
        >
          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Amount ({currency})</Text>
            <TextField
              inputRef={amountRef}
              style={[styles.fieldFlush, styles.amountInput]}
              placeholder="0.00"
              value={amount}
              onChangeText={handleAmountChange}
              keyboardType="decimal-pad"
              returnKeyType="done"
              maxFontSizeMultiplier={typeScaleCap('display-lg')}
              accessibilityLabel="Expense amount"
            />
            {amountError ? (
              <Text style={styles.errorText} accessibilityRole="alert" accessibilityLiveRegion="polite">
                {amountError}
              </Text>
            ) : null}
          </View>
          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Description</Text>
            <TextField
              style={styles.fieldFlush}
              placeholder="Dinner at the food truck"
              value={description}
              onChangeText={setDescription}
              maxLength={200}
              // The amount stands first. Next goes back to it while it is still empty.
              returnKeyType={amount ? 'done' : 'next'}
              blurOnSubmit={!!amount}
              onSubmitEditing={amount ? undefined : () => amountRef.current?.focus()}
              accessibilityLabel="Expense description"
            />
          </View>
          <View style={styles.field}>
            <Text style={styles.fieldLabel} accessibilityRole="header">Kind</Text>
            <View style={styles.chipGrid}>
              {EXPENSE_CATEGORIES.map((c) => {
                const active = category === c.id;
                return (
                  <AppPressable
                    key={c.id}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => setCategory(c.id)}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`Category ${c.label}`}
                  >
                    <Sign
                      name={active ? 'check' : EXPENSE_SIGN[c.icon]}
                      size={t.iconSize.sm}
                      color={active ? t.colors.text.chosen : t.colors.text.primary}
                    />
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{c.label} </Text>
                  </AppPressable>
                );
              })}
            </View>
          </View>
          {solo ? null : (
            <>
              <AppPressable
                style={styles.formRow}
                onPress={() => setPayerOpened(!payerOpen)}
                disabled={payerLocked}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={payerLocked ? { disabled: true } : { expanded: payerOpen }}
                accessibilityLabel={payerText}
              >
                <Text style={styles.formRowText}>{payerText}</Text>
                {payerLocked ? null : (
                  <Sign name={payerOpen ? 'chevron-up' : 'chevron-down'} size={t.iconSize.md} color={t.colors.text.secondary} />
                )}
              </AppPressable>
              {payerOpen ? (
                <View style={styles.chipGrid}>
                  {formerPayer ? (
                    <AppPressable
                      style={[styles.chip, !paidBy && styles.chipActive]}
                      onPress={() => setPaidBy(null)}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityState={{ selected: !paidBy }}
                      accessibilityLabel={`Paid by ${formerPayer}`}
                    >
                      <Text style={[styles.chipText, !paidBy && styles.chipTextActive]}>{formerPayer}</Text>
                    </AppPressable>
                  ) : null}
                  {meFirst.map((m) => {
                    const active = paidBy === m.userId;
                    return (
                      <AppPressable
                        key={m.userId}
                        style={[styles.chip, active && styles.chipActive]}
                        onPress={() => setPaidBy(m.userId)}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={`Paid by ${m.userId === currentUserId ? 'you' : (nameOf(m.userId) ?? 'crewmate')}`}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {m.userId === currentUserId ? 'You' : (nameOf(m.userId) ?? 'Crewmate')}
                        </Text>
                      </AppPressable>
                    );
                  })}
                </View>
              ) : null}
              {payerLocked ? (
                <Text style={styles.splitHint}>
                  Only the payer, the person who added this, or the crew owner can change who paid.
                </Text>
              ) : null}
              <AppPressable
                style={styles.formRow}
                onPress={() => setSplitOpened(!splitOpen)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ expanded: splitOpen }}
                accessibilityLabel={splitText}
              >
                <Text style={styles.formRowText}>{splitText}</Text>
                <Sign name={splitOpen ? 'chevron-up' : 'chevron-down'} size={t.iconSize.md} color={t.colors.text.secondary} />
              </AppPressable>
              {splitOpen ? (
                <>
                  <View style={styles.chipGrid}>
                    {[...meFirst, ...formerSplit].map((m) => {
                      const active = splitWith.includes(m.userId);
                      return (
                        <AppPressable
                          key={m.userId}
                          style={[styles.chip, active && styles.chipActive]}
                          onPress={() => changeSplit((s) => toggleSplitMember(s, m.userId))}
                          activeOpacity={0.8}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: active }}
                          accessibilityLabel={`Split with ${m.userId === currentUserId ? 'you' : (splitNameOf(m.userId) ?? 'crewmate')}`}
                        >
                          {active ? <Sign name="check" size={t.iconSize.sm} color={t.colors.text.chosen} /> : null}
                          <Text style={[styles.chipText, active && styles.chipTextActive]}>
                            {m.userId === currentUserId ? 'You' : (splitNameOf(m.userId) ?? 'Crewmate')}
                          </Text>
                        </AppPressable>
                      );
                    })}
                  </View>
                  {splitWith.length === 0 ? (
                    <Text style={styles.errorText} accessibilityRole="alert" accessibilityLiveRegion="polite">
                      {crewFormCopy.expense.splitEmpty}
                    </Text>
                  ) : null}
                  {uneven ? (
                    <>
                      {splitWith.map((uid) => (
                        <View key={uid} style={styles.shareRow}>
                          <Text style={styles.shareName} numberOfLines={2}>
                            {uid === currentUserId ? 'You' : (splitNameOf(uid) ?? 'Crewmate')}
                          </Text>
                          <TextField
                            style={[styles.fieldFlush, styles.shareInput]}
                            placeholder="0.00"
                            value={shareText[uid] ?? ''}
                            onChangeText={(next) =>
                              changeSplit((s) => ({
                                ...s,
                                shareText: { ...s.shareText, [uid]: sanitizeAmountInput(next) },
                              }))
                            }
                            keyboardType="decimal-pad"
                            accessibilityLabel={`Amount for ${uid === currentUserId ? 'you' : (splitNameOf(uid) ?? 'crewmate')}`}
                          />
                        </View>
                      ))}
                      {amt > 0 ? (
                        <Text
                          style={[styles.splitHint, styles.tabularNums]}
                          accessibilityRole={assigned === totalCents ? undefined : 'alert'}
                          accessibilityLiveRegion="polite"
                        >
                          {assigned === totalCents
                            ? `Adds up to ${formatCents(assigned, currency)}`
                            : `Left to assign: ${formatCents(totalCents - assigned, currency)}`}
                        </Text>
                      ) : null}
                      {shareProblem ? (
                        <Text style={styles.errorText} accessibilityRole="alert" accessibilityLiveRegion="polite">
                          {shareProblem}
                        </Text>
                      ) : null}
                      {removedNames.length > 0 ? (
                        <Text style={styles.splitHint} accessibilityLiveRegion="polite">
                          {memberSummary(removedNames)} not there any day, so not in this split.
                        </Text>
                      ) : null}
                    </>
                  ) : null}
                  <View style={styles.chipGrid}>
                    {uneven && canSplitByDays(split, totalCents, daysIndex, dayCount) ? (
                      <Button
                        variant="quiet"
                        label="By days attending"
                        onPress={() => changeSplit((s) => splitByDays(s, totalCents, daysIndex, dayCount))}
                      />
                    ) : null}
                    <Button
                      variant="quiet"
                      label={uneven ? 'Split evenly' : 'Split unevenly'}
                      onPress={() => changeSplit((s) => (s.uneven ? splitEvenly(s) : startUneven(s, totalCents)))}
                    />
                  </View>
                </>
              ) : null}
              {!uneven && splitWith.length > 0 && amt > 0 ? (
                <Text style={[styles.splitHint, styles.tabularNums]}>
                  {formatCents(evenShares(totalCents, splitWith)[0]?.cents ?? 0, currency)} each × {splitWith.length}
                </Text>
              ) : null}
            </>
          )}
          {/* Planned = budget/forecast row. Excluded from balances + settle-up. */}
          <AppPressable
            style={styles.plannedToggle}
            onPress={() => setPlanned((p) => !p)}
            activeOpacity={0.8}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: planned }}
            // Without a label the box would be part of the spoken name.
            accessibilityLabel={`Planned expense. ${crewFormCopy.expense.plannedHint}`}
          >
            <View style={[styles.box, planned && styles.boxOn]}>
              {planned ? <Sign name="check" size={t.iconSize.sm} color={t.colors.text.onLightAccent} /> : null}
            </View>
            <View style={styles.plannedToggleBody}>
              <Text style={styles.plannedToggleText}>Planned expense</Text>
              <Text style={styles.splitHint}>{crewFormCopy.expense.plannedHint}</Text>
            </View>
          </AppPressable>
        </CrewFormSheet>
      )}
      <CrewColumns left={summary} right={list} />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  ...crewFormStyles(t),
  quiet: {
    ...typeStyle('label', 400, { brandFace: true }),
    color: t.colors.text.secondary,
  },
  labelFlush: {
    marginTop: 0,
    marginBottom: 0,
  },
  // The two switches of the page: a pill, and a tint on the chosen one.
  filterRow: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    maxWidth: '100%',
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.default,
  },
  filterTab: {
    flexShrink: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: t.minTarget,
    minWidth: t.minTarget,
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[1],
    borderRadius: t.radii.pill,
  },
  switchOn: {
    backgroundColor: t.colors.bg.chosen,
  },
  switchText: {
    ...typeStyle('label', 600, { brandFace: true }),
    textAlign: 'center',
    color: t.colors.text.secondary,
  },
  switchTextOn: {
    color: t.colors.text.chosen,
  },
  // Wraps so the toggle drops under the label when large text makes the two
  // options too wide for one line; the toggle then fills the row.
  ledgerHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing[2],
    marginTop: t.spacing[3],
    marginBottom: t.spacing[1],
  },
  settleToggle: {
    flexGrow: 1,
    flexShrink: 1,
    flexDirection: 'row',
    maxWidth: 320,
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.default,
  },
  // A row of its own, and options that stack where they do not fit side by side: a shrunk option breaks inside a word.
  settleToggleLarge: {
    flexBasis: '100%',
    flexWrap: 'wrap',
    maxWidth: '100%',
    borderRadius: t.radii.default,
  },
  // flexShrink lets a long option wrap onto two lines instead of running off the page.
  settleToggleTab: {
    flexGrow: 1,
    flexShrink: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: t.minTarget,
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[1],
    borderRadius: t.radii.pill,
  },
  tabularNums: {
    fontVariant: ['tabular-nums'],
  },
  undoButton: {
    minHeight: t.minTarget,
  },
  empty: {
    ...typeStyle('label', 400, { brandFace: true }),
    color: t.colors.text.secondary,
  },
  // One field of the form: the label stands 8 above its control.
  field: {
    gap: t.spacing[2],
  },
  fieldLabel: {
    ...typeStyle('label', 600, { brandFace: true }),
    color: t.colors.text.primary,
  },
  amountInput: {
    ...typeStyle('display-lg', 700, { tabular: true }),
    minHeight: 64,
  },
  formRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    minHeight: 48,
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[2],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.input,
  },
  formRowText: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
    flex: 1,
  },
  chipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    maxWidth: '100%',
    minHeight: t.minTarget,
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[2],
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.overlay[5],
  },
  chipActive: {
    backgroundColor: t.colors.bg.chosen,
  },
  chipText: {
    ...typeStyle('label', 600, { brandFace: true }),
    color: t.colors.text.primary,
    flexShrink: 1,
  },
  chipTextActive: {
    color: t.colors.text.chosen,
  },
  shareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
  },
  shareName: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
    flex: 1,
  },
  shareInput: {
    width: 120,
    textAlign: 'right',
  },
  plannedToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    minHeight: t.minTarget,
    paddingVertical: t.spacing[1],
  },
  box: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: t.radii.sm,
    borderColor: t.colors.border.input,
  },
  boxOn: {
    borderColor: 'transparent',
    backgroundColor: t.colors.accent.aqua,
  },
  plannedToggleBody: {
    flex: 1,
  },
  plannedToggleText: {
    ...typeStyle('body', 600),
    color: t.colors.text.primary,
  },
  splitHint: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  errorText: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
  },
}));
