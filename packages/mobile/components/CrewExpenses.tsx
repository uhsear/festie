import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { View, Text, type TextInputInstance, Pressable, Alert, Linking, AccessibilityInfo } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { duration as motionDuration, staggerDelay } from '@festie/shared/tokens';
import { Ionicons } from '@expo/vector-icons';
import { useCrewStore, useFestivalStore, useUIStore } from '@festie/shared/stores';
import { useCrewDaysIndex, useFestivalReadOnly } from '@festie/shared/hooks';
import type { CrewExpense, CrewMember, CrewSettlement, CreateCrewExpenseRequest } from '@festie/shared/types';
import { mapErrorToUserMessage } from '@festie/shared/services';
import {
  formatBalance,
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
  settlementSentence,
  balanceSentence,
  paymentsToConfirm,
  paymentStatusLine,
  expenseTrailLine,
  isSettlement,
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
  myBalance as selectMyBalance,
  myPayments as selectMyPayments,
  myReceipts as selectMyReceipts,
} from '@festie/shared/utils';
import { remindedUserIdsToday } from '@festie/shared/utils/crewManage';
import { crewFormCopy } from '@festie/shared/utils/crewFormCopy';
import { createFormTurn } from '@festie/shared/utils/formTurn';
import { useKeptState } from '@festie/shared/hooks/useKeptState';
import { EXPENSE_CATEGORIES, CREW_CURRENCIES, expenseCategoryFor } from '@festie/shared/constants';
import { makeStyles, typeStyle, useLargeText, useTokens } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { usePaneWidth } from '../lib/columns';
import { EXPENSE_IONICON } from '../lib/expenseIcon';
import AppPressable from './AppPressable';
import Button from './Button';
import EmptyState from './EmptyState';
import CrewSectionPlaceholder from './CrewSectionPlaceholder';
import CrewSyncMarker from './CrewSyncMarker';
import RowActions from './RowActions';
import { isInFlight, rowKey } from '@festie/shared/utils/inFlightRows';
import TextField from './TextField';
import CrewColumns from './crew/CrewColumns';
import { useStyles as useCrewStyles } from './crew/styles';

interface CrewExpensesProps {
  crewId: string;
  members: CrewMember[];
  currentUserId: string;
  /** The section title. It stands here so the add button can share its row. */
  heading?: ReactNode;
  /** Called with the form's y in the summary column, which it leads, so the parent can scroll it into view. */
  onFormShown?: (y: number) => void;
}

/**
 * Crew expenses — track shared costs, view per-person balances, settle debts.
 * Mirrors the web ExpensesTab against the same endpoints, via the shared
 * crewStore actions (addExpense / removeExpense / settleExpense). The screen
 * owns the initial load.
 */
export default function CrewExpenses({ crewId, members, currentUserId, heading, onFormShown }: CrewExpensesProps) {
  const t = useTokens();
  const styles = useStyles();
  const crewStyles = useCrewStyles();
  const paneWidth = usePaneWidth();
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
  const formerPayer = editing ? formerPayerLabel(memberIds, editing) : null;
  // Editing someone else's row: only the payer, the adder or the owner may move who paid.
  const payerLocked =
    !!editing && editing.paid_by !== currentUserId && editing.created_by !== currentUserId && !isOwner;
  // The rows the user opened. A split that cannot be saved also shows without this (see splitOpen).
  const [payerOpened, setPayerOpened] = useKeptState(`${form}:payerOpened`, () => false);
  const [splitOpened, setSplitOpened] = useKeptState(`${form}:splitOpened`, () => false);
  const daysIndex = useCrewDaysIndex();
  const dayCount = useFestivalStore((s) => s.days.length);
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const [busy, setBusy] = useKeptState(`${form}:busy`, () => false);
  const amountRef = useRef<TextInputInstance>(null);
  // At large text the amount and buttons drop to their own line so the description keeps its width.
  const largeText = useLargeText();
  const [settling, setSettling] = useState(false);
  const settlingRef = useRef(false);
  const remindingRef = useRef(false);
  const [reminding, setReminding] = useState(false);
  // The store marks a sent reminder, or a 409 saying one already went out today.
  const remindedUserIds = useMemo(() => remindedUserIdsToday(remindedOn, crewId), [remindedOn, crewId]);
  const scrollOnLayout = useRef(false);
  const formY = useRef(0);
  // Planned-vs-actual filter. 'actual' = the real ledger (feeds settle-up);
  // 'planned' = the budget/forecast view; 'all' = both.
  const [view, setView] = useState<'all' | 'actual' | 'planned'>('actual');
  // Settle-up view. 'fewest' = the netted greedy min-cash-flow plan (fewest
  // transfers, never a stranger-to-pay); 'everyone' = every member's net balance.
  const [settleView, setSettleView] = useState<'fewest' | 'everyone'>('fewest');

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

  const startEdit = (e: CrewExpense) => {
    // A save that lands later resets the form, which must still be that edit.
    if (busy) return;
    // An open form does not re-layout, so scroll now instead of arming the flag.
    if (showForm) onFormShown?.(formY.current);
    else scrollOnLayout.current = true;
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

  const myBalance = selectMyBalance(balances, currentUserId);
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
  const nameOf = (userId: string) => {
    const m = members.find((x) => x.userId === userId);
    return m ? m.name || m.username || undefined : undefined;
  };
  const formerSplit = editing ? formerSplitMembers(memberIds, editing) : [];
  const splitNameOf = (userId: string) => nameOf(userId) ?? formerSplit.find((m) => m.userId === userId)?.name;
  const nonZeroBalances = selectNonZeroBalances(balances);
  // My net position from the netted plan, one actionable line per crew member:
  //   myPayments — "You owe {toName} ${amt}" (settle-able by me)
  //   myReceipts — "{fromName} owes you ${amt}" (they settle; read-only here)
  const myPayments = selectMyPayments(settlements, currentUserId);
  const myReceipts = selectMyReceipts(settlements, currentUserId);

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
    const snapshot = { description, amount, category, planned, split, paidBy };
    reset();
    addExpense(crewId, request)
      .then(
        (outcome) => {
          // Queued offline: the row shows "Not sent yet"; never celebrate it as sent.
          if (outcome === 'queued') AccessibilityInfo.announceForAccessibility(QUEUED_WRITE_MESSAGE);
          else haptics.success();
        },
        async (err) => {
          const held = formTurn.isTaken();
          if (held) {
            useUIStore
              .getState()
              .showToast(`Couldn't add "${request.description}". It comes back in Money when the open expense form closes.`, {
                kind: 'error',
              });
          }
          await formTurn.wait();
          // The form closed far down the list may reopen off screen.
          if (held) scrollOnLayout.current = true;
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
      const outcome = await updateExpense(crewId, editing.id, request);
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
    Alert.alert(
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
    Alert.alert(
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

  // Settle-up is pay first, record second: the payee's links show above this
  // button, and the settlement (the exact netted plan amount) is recorded only
  // after the user confirms they paid.
  const handleConfirmPaid = (s: CrewSettlement) => {
    // The ref (not state) blocks a second Alert: state is stale inside the Alert callback.
    if (s.amount <= 0 || settlingRef.current) return;
    settlingRef.current = true;
    const unlock = () => { settlingRef.current = false; };
    Alert.alert('Record payment', confirmPaidMessage(s, formatAmount(s.amount, currency)), [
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
      .catch((err) => Alert.alert('Reminder not sent', mapErrorToUserMessage(err, 'Try again.')))
      .finally(() => {
        remindingRef.current = false;
        setReminding(false);
      });
  };

  // Open a payment app deep link (falls back to the https URL if the app isn't
  // installed / the scheme can't be opened).
  const openPayLink = async (links: { app: string; web: string } | null) => {
    if (!links) return;
    try {
      const supported = await Linking.canOpenURL(links.app);
      await Linking.openURL(supported ? links.app : links.web);
    } catch {
      Linking.openURL(links.web).catch(() => {});
    }
  };

  // The primary action leads the tab, as on web.
  const head = (
    <View style={crewStyles.sectionHead}>
      {heading}
      {readOnly || showForm ? null : (
        <Button
          icon="add"
          label="Add expense"
          size="sm"
          onPress={() => {
            reset();
            scrollOnLayout.current = true;
            setShowForm(true);
          }}
          accessibilityLabel="Add expense"
        />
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
            style={[styles.filterTab, active && styles.filterTabActive]}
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
              style={[styles.filterTabText, active && styles.filterTabTextActive]}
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

  const hasSummary =
    readOnly ||
    showForm ||
    expenses.length > 0 ||
    settlements.length > 0 ||
    nonZeroBalances.length > 0 ||
    (isOwner && currency !== 'USD');
  const summary = hasSummary ? (
    <>
      {readOnly ? (
        <Text style={styles.splitHint}>{crewFormCopy.readOnly}</Text>
      ) : showForm ? (
        <View
          style={styles.formBox}
          onLayout={(e) => {
            formY.current = e.nativeEvent.layout.y;
            if (!scrollOnLayout.current) return;
            scrollOnLayout.current = false;
            onFormShown?.(e.nativeEvent.layout.y);
          }}
        >
          <View style={styles.formHeader}>
            <Text style={styles.formTitle}>{editing ? 'Edit expense' : 'New expense'}</Text>
            {/* A save that lands later resets the form, which must still be that edit. */}
            <AppPressable
              onPress={reset}
              disabled={busy}
              accessibilityState={{ disabled: busy }}
              style={styles.iconButton}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={editing ? 'Cancel editing expense' : 'Cancel new expense'}
            >
              <Ionicons name="close" size={t.iconSize.action} color={t.colors.text.secondary} />
            </AppPressable>
          </View>
          <Text style={styles.splitLabel}>Description</Text>
          <TextField
            style={styles.fieldFlush}
            placeholder="e.g. Dinner at the food truck"
            value={description}
            onChangeText={setDescription}
            maxLength={200}
            returnKeyType="next"
            blurOnSubmit={false}
            onSubmitEditing={() => amountRef.current?.focus()}
            accessibilityLabel="Expense description"
          />
          <Text style={styles.splitLabel}>Amount ({currency})</Text>
          <TextField
            inputRef={amountRef}
            style={styles.fieldFlush}
            placeholder="e.g. 0.00"
            value={amount}
            onChangeText={handleAmountChange}
            keyboardType="decimal-pad"
            returnKeyType="done"
            accessibilityLabel="Expense amount"
          />
          {amountError ? (
            <Text style={styles.errorText} accessibilityRole="alert" accessibilityLiveRegion="polite">
              {amountError}
            </Text>
          ) : null}
          <Text style={styles.splitLabel} accessibilityRole="header">Category</Text>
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
                  <Ionicons
                    name={EXPENSE_IONICON[c.icon]}
                    size={t.iconSize.xs}
                    color={active ? t.colors.accent.aqua : t.colors.text.secondary}
                  />
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{c.label} </Text>
                </AppPressable>
              );
            })}
          </View>
          {solo ? null : (
            <>
              <AppPressable
                style={[styles.currencyRow, styles.formRow]}
                onPress={() => setPayerOpened(!payerOpen)}
                disabled={payerLocked}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={payerLocked ? { disabled: true } : { expanded: payerOpen }}
                accessibilityLabel={payerText}
              >
                <Text style={styles.ledgerName}>{payerText}</Text>
                {payerLocked ? null : (
                  <Ionicons
                    name={payerOpen ? 'chevron-up' : 'chevron-down'}
                    size={t.iconSize.xs}
                    color={t.colors.text.secondary}
                  />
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
                style={[styles.currencyRow, styles.formRow]}
                onPress={() => setSplitOpened(!splitOpen)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ expanded: splitOpen }}
                accessibilityLabel={splitText}
              >
                <Text style={styles.ledgerName}>{splitText}</Text>
                <Ionicons
                  name={splitOpen ? 'chevron-up' : 'chevron-down'}
                  size={t.iconSize.xs}
                  color={t.colors.text.secondary}
                />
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
                      {canSplitByDays(split, totalCents, daysIndex, dayCount) ? (
                        <AppPressable
                          style={styles.textButton}
                          onPress={() => changeSplit((s) => splitByDays(s, totalCents, daysIndex, dayCount))}
                          activeOpacity={0.8}
                          accessibilityRole="button"
                        >
                          <Text style={styles.textButtonText}>By days attending</Text>
                        </AppPressable>
                      ) : null}
                      {removedNames.length > 0 ? (
                        <Text style={styles.splitHint} accessibilityLiveRegion="polite">
                          {memberSummary(removedNames)} not there any day, so not in this split.
                        </Text>
                      ) : null}
                    </>
                  ) : null}
                  <AppPressable
                    style={styles.textButton}
                    onPress={() => changeSplit((s) => (s.uneven ? splitEvenly(s) : startUneven(s, totalCents)))}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                  >
                    <Text style={styles.textButtonText}>{uneven ? 'Split evenly' : 'Split unevenly'}</Text>
                  </AppPressable>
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
            accessibilityLabel="Mark as a planned (budget) expense"
          >
            <Ionicons
              name={planned ? 'checkbox' : 'square-outline'}
              size={t.iconSize.md}
              color={planned ? t.colors.accent.aqua : t.colors.text.secondary}
            />
            <Text style={styles.plannedToggleText}>
              Planned expense <Text style={styles.splitHint}>{crewFormCopy.expense.plannedHint}</Text>
            </Text>
          </AppPressable>
          <Button
            label={editing ? 'Save changes' : 'Add'}
            loading={busy}
            loadingLabel={editing ? 'Saving…' : 'Adding…'}
            disabled={!canAdd}
            onPress={handleAdd}
            accessibilityLabel={editing ? 'Save changes to expense' : 'Add expense'}
            accessibilityHint={canAdd || splitWith.length === 0 ? undefined : crewFormCopy.expense.needsFields}
          />
          {!canAdd && splitWith.length > 0 && !shareProblem ? (
            <Text style={styles.splitHint}>{crewFormCopy.expense.needsFields}</Text>
          ) : null}
        </View>
      ) : null}

      {isOwner && !readOnly && currency !== 'USD' ? (
        <View style={styles.ledger}>
          <AppPressable
            style={styles.currencyRow}
            onPress={() => setCurrencyOpen((o) => !o)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityState={{ expanded: currencyOpen }}
            accessibilityLabel={`Currency, ${currency}`}
          >
            <Text style={styles.ledgerLabel}>Currency</Text>
            <Text style={styles.ledgerName}>{currency}</Text>
            <Ionicons
              name={currencyOpen ? 'chevron-up' : 'chevron-down'}
              size={t.iconSize.xs}
              color={t.colors.text.secondary}
            />
          </AppPressable>
          {currencyOpen ? (
            <>
              <View style={styles.chipGrid}>
                {CREW_CURRENCIES.map((c) => {
                  const active = currency === c;
                  return (
                    <AppPressable
                      key={c}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => {
                        if (!active) setExpenseCurrency(crewId, c).catch(() => {});
                        setCurrencyOpen(false);
                      }}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={`Use ${c}`}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>{c}</Text>
                    </AppPressable>
                  );
                })}
              </View>
              <Text style={styles.splitHint}>Changing the currency does not convert amounts.</Text>
            </>
          ) : null}
        </View>
      ) : expenses.length > 0 ? (
        <Text style={styles.splitHint}>Amounts in {currency}</Text>
      ) : null}

      {expenses.length > 0 ? (
        <View style={styles.statsGrid}>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>Total spent</Text>
            <Text style={[styles.statValue, styles.tabularNums]}>{formatAmount(totalSpent, currency)}</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>Your balance</Text>
            <Text
              style={[
                styles.statValue,
                styles.tabularNums,
                myBalance > 0.01 && styles.balancePositive,
                myBalance < -0.01 && styles.balanceNegative,
              ]}
            >
              {formatBalance(myBalance, currency)}
            </Text>
            {/* Directional plain-language gloss so the signed number is never
                ambiguous: positive = others owe you, negative = you owe. */}
            <Text
              style={[
                styles.statSub,
                myBalance > 0.01 && styles.balancePositive,
                myBalance < -0.01 && styles.balanceNegative,
              ]}
              numberOfLines={1}
            >
              {myBalance > 0.01 ? "you're owed" : myBalance < -0.01 ? 'you owe' : 'settled up'}
            </Text>
          </View>
        </View>
      ) : null}

      {totalPlanned > 0 ? (
        <View style={styles.statBox}>
          <Text style={styles.statLabel}>Planned (budget)</Text>
          <Text style={[styles.statValue, styles.plannedTotal, styles.tabularNums]}>
            {formatAmount(totalPlanned, currency)}
          </Text>
        </View>
      ) : null}

      {paneWidth === null ? filterRow : null}

      {/* Payments to confirm — the payee answers "Got it" / "Not received". */}
      {!readOnly && toConfirm.length > 0 ? (
        <View style={styles.ledger}>
          <Text style={styles.ledgerLabel} accessibilityRole="header">Payments to confirm</Text>
          {toConfirm.map((p) => (
            <View key={p.id} style={styles.settleGroup}>
              <Text style={[styles.ledgerName, styles.tabularNums]}>
                {nameOf(p.paid_by) || p.paid_by_name || 'A crewmate'} marked {formatAmount(p.amount, currency)} paid to you.
              </Text>
              <View style={styles.payLinkRow}>
                <AppPressable
                  style={styles.settleButton}
                  onPress={() => handleConfirmReceived(p, true)}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={`Got it. Confirm ${nameOf(p.paid_by) || p.paid_by_name || 'your crewmate'} paid you`}
                >
                  <Text style={styles.settleButtonText}>Got it </Text>
                </AppPressable>
                <AppPressable
                  style={styles.payLink}
                  onPress={() => handleConfirmReceived(p, false)}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={`Not received from ${nameOf(p.paid_by) || p.paid_by_name || 'your crewmate'}`}
                >
                  <Text style={styles.payLinkText}>Not received</Text>
                </AppPressable>
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {/* Settle up — one card, toggle between the netted Fewest payments plan
          (never a stranger-to-pay) and Everyone's balance. Fewest payments
          surfaces one actionable net line per crew member: "You owe {name}"
          (settle-able) / "{name} owes you" (read-only, with a reminder). */}
      {settlements.length > 0 || nonZeroBalances.length > 0 ? (
        <View style={styles.ledger}>
          <View style={styles.ledgerHeader}>
            <Text style={styles.ledgerLabel} accessibilityRole="header">Settle up</Text>
            <View style={styles.settleToggle}>
              {(['fewest', 'everyone'] as const).map((v) => {
                const active = settleView === v;
                return (
                  <AppPressable
                    key={v}
                    style={[styles.settleToggleTab, active && styles.settleToggleTabActive]}
                    onPress={() => {
                      if (!active) haptics.select();
                      setSettleView(v);
                    }}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={v === 'fewest' ? 'Fewest payments, show fewest payments' : "Everyone's balance, show everyone's balance"}
                  >
                    <Text style={[styles.settleToggleText, active && styles.settleToggleTextActive]}>
                      {v === 'fewest' ? 'Fewest payments' : "Everyone's balance"}
                    </Text>
                  </AppPressable>
                );
              })}
            </View>
          </View>

          {settleView === 'fewest' ? (
            myPayments.length === 0 && myReceipts.length === 0 ? (
              <Text style={styles.ledgerName}>You're all settled up.</Text>
            ) : (
              <>
                {/* You owe {name} — settle-able net transfers. */}
                {myPayments.map((s) => {
                  const options = payOptionsFor(s, currency);
                  const waiting = isPaymentWaiting(expenses, currentUserId, s.toUserId);
                  return (
                    <View key={`pay-${s.toUserId}`} style={styles.settleGroup}>
                      <Text style={[styles.ledgerName, styles.tabularNums]}>
                        {settlementSentence(s, currentUserId, currency)}
                      </Text>
                      {options.length > 0 ? (
                        <View style={styles.payLinkRow}>
                          {options.map((o) => (
                            <AppPressable
                              key={o.label}
                              style={styles.payLink}
                              onPress={() => void openPayLink(o.link)}
                              activeOpacity={0.8}
                              accessibilityRole="button"
                              accessibilityLabel={`Pay ${s.toName} with ${o.label}`}
                            >
                              <Text style={styles.payLinkText}>{o.label}</Text>
                            </AppPressable>
                          ))}
                        </View>
                      ) : (
                        <Text style={styles.ledgerName}>
                          {Object.values(s.payeeHandles).some(Boolean)
                            ? `${s.toName}'s payment apps don't support ${currency}. Pay them directly, then confirm here.`
                            : `${s.toName} hasn't added a payment handle. Pay them directly, then confirm here.`}
                        </Text>
                      )}
                      {readOnly ? null : (
                      <AppPressable
                        style={[styles.settleButton, (settling || waiting) && { opacity: 0.5 }]}
                        onPress={() => handleConfirmPaid(s)}
                        disabled={settling || waiting}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityState={{ disabled: settling || waiting, busy: settling }}
                        accessibilityLabel={`I've paid ${s.toName}. Record the payment`}
                      >
                        <Ionicons name="cash-outline" size={t.iconSize.compact} color={t.colors.accent.aqua} />
                        <Text style={styles.settleButtonText}>I've paid {s.toName} </Text>
                      </AppPressable>
                      )}
                      {waiting && !readOnly ? <Text style={styles.splitHint}>{paymentWaitingNote(s.toName)}</Text> : null}
                    </View>
                  );
                })}
                {/* {name} owes you — read-only; the other person settles. */}
                {myReceipts.map((s) => (
                  <View key={`get-${s.fromUserId}`} style={styles.receiptRow}>
                    <Text style={[styles.ledgerName, styles.receiptText, styles.tabularNums]}>
                      {settlementSentence(s, currentUserId, currency)}
                    </Text>
                    {readOnly ? null : (
                    <AppPressable
                      style={[styles.settleButton, styles.receiptButton, (reminding || remindedUserIds.has(s.fromUserId)) && { opacity: 0.5 }]}
                      onPress={() => handleRemind(s)}
                      disabled={reminding || remindedUserIds.has(s.fromUserId)}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityState={{ disabled: reminding || remindedUserIds.has(s.fromUserId), busy: reminding }}
                      accessibilityLabel={
                        remindedUserIds.has(s.fromUserId)
                          ? `Reminded today: ${s.fromName}`
                          : `Remind ${s.fromName} to pay you`
                      }
                    >
                      <Ionicons name="notifications-outline" size={t.iconSize.compact} color={t.colors.accent.aqua} />
                      <Text style={styles.settleButtonText}>
                        {remindedUserIds.has(s.fromUserId) ? 'Reminded today' : 'Remind'}{' '}
                      </Text>
                    </AppPressable>
                    )}
                  </View>
                ))}
              </>
            )
          ) : nonZeroBalances.length > 0 ? (
            nonZeroBalances.map((b) => (
              <View key={b.userId} style={styles.ledgerRow}>
                <Text
                  style={[
                    styles.ledgerName,
                    b.balance > 0 ? styles.balancePositive : styles.balanceNegative,
                    styles.tabularNums,
                  ]}
                >
                  {balanceSentence(b, currentUserId, currency)}
                </Text>
              </View>
            ))
          ) : (
            <Text style={styles.ledgerName}>Everyone's balance is zero.</Text>
          )}
        </View>
      ) : null}
    </>
  ) : null;

  const list = (
    <>
      {/* Beside the summary, the filter stands over the rows it filters. */}
      {paneWidth === null ? null : filterRow}
      {expenses.length === 0 && status !== 'loaded' ? (
        <CrewSectionPlaceholder
          status={status}
          noun="expenses"
          onRetry={() => void loadExpenses(crewId).catch(() => {})}
        />
      ) : expenses.length === 0 ? (
        <EmptyState
          illustration="emptyList"
          title="No expenses yet"
          message={`Add the first one, for example: Gas, ${formatAmount(60, currency)}, split 4 ways.`}
        />
      ) : visibleExpenses.length === 0 ? (
        <Text style={styles.empty}>Nothing spent yet.</Text>
      ) : (
        visibleExpenses.map((e, idx) => {
          const cat = expenseCategoryFor(e.category);
          // A queued create has no server id yet, so it cannot be removed.
          const queued = isPending(e);
          const canEdit = !readOnly && !isSettlement(e) && !queued;
          const canRemove =
            !readOnly &&
            !queued &&
            (isSettlement(e)
              ? e.paid_by === currentUserId
              : e.paid_by === currentUserId || e.created_by === currentUserId || isOwner);
          const shareLine = expenseShareLine(e, currentUserId, memberIds, currency);
          const trailLine = expenseTrailLine(e, members);
          const statusLine = paymentStatusLine(e, members, currentUserId);
          // R20 swipe-to-delete fallback: react-native-gesture-handler is absent
          // from the mobile deps, so the whole row is long-pressable (= delete
          // affordance) rather than a Gesture.Pan swipe. The "..." menu is the
          // always-visible way to remove a row; rows have no tap action, so
          // onLongPress can't collide with a row tap. Pressed coral dim is the
          // feedback (no transform/spring — reduce-motion-safe by construction).
          const RowContainer = canRemove ? Pressable : View;
          const rowProps = canRemove
            ? {
                onLongPress: () => handleRemove(e),
                delayLongPress: 350,
                accessibilityHint: 'Long press to remove this expense',
                style: ({ pressed }: { pressed: boolean }) => [styles.expenseRow, largeText && styles.expenseRowWrapped, pressed && styles.expenseRowPressed],
              }
            : { style: [styles.expenseRow, largeText && styles.expenseRowWrapped] };
          // R22: staggered entrance — shared stagger step and cap, reduce-motion safe.
          const rowEntering = reduceMotion ? undefined : FadeInDown.delay(staggerDelay(idx)).duration(motionDuration.med);
          return (
            <Animated.View key={rowKey(e)} entering={rowEntering}>
              <RowContainer {...rowProps}>
                <Ionicons name={EXPENSE_IONICON[cat.icon]} size={t.iconSize.md} color={t.colors.text.secondary} />
                <View style={styles.expenseInfo}>
                  <View style={styles.expenseTitleRow}>
                    <Text style={styles.expenseDesc} numberOfLines={2}>
                      {e.description}
                    </Text>
                    {e.planned ? (
                      <View style={styles.plannedBadge}>
                        <Text style={styles.plannedBadgeText}>Planned</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.expenseMeta} numberOfLines={2}>
                    {e.planned ? 'planned' : `${e.paid_by === currentUserId ? 'You' : nameOf(e.paid_by) || e.paid_by_name || 'Someone'} paid`} · split{' '}
                    {e.split_with.length} {e.split_with.length === 1 ? 'way' : 'ways'}
                  </Text>
                  {shareLine ? <Text style={styles.expenseMeta}>{shareLine}</Text> : null}
                  {trailLine ? <Text style={styles.expenseMeta}>{trailLine}</Text> : null}
                  {statusLine ? <Text style={styles.expenseMeta}>{statusLine}</Text> : null}
                  <CrewSyncMarker item={e} />
                </View>
                <View style={[styles.expenseTail, largeText && styles.expenseTailWrapped]}>
                <Text style={[styles.expenseAmount, styles.tabularNums]}>{formatAmount(e.amount, currency)}</Text>
                {canRemove ? (
                  <RowActions
                    name={e.description}
                    actions={[
                      ...(canEdit ? [{ key: 'edit', label: 'Edit' }] : []),
                      { key: 'remove', label: 'Remove', destructive: true },
                    ]}
                    onSelect={(key) => (key === 'edit' ? startEdit(e) : handleRemove(e))}
                    disabled={isInFlight(e)}
                  />
                ) : canEdit ? (
                  <AppPressable
                    onPress={() => startEdit(e)}
                    disabled={isInFlight(e)}
                    style={styles.iconButton}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={`Edit expense ${e.description}`}
                  >
                    <Ionicons name="pencil-outline" size={t.iconSize.action} color={t.colors.text.secondary} />
                  </AppPressable>
                ) : null}
                </View>
              </RowContainer>
            </Animated.View>
          );
        })
      )}

      {shownView !== 'planned' && payments.length > 0 ? (
        <View style={styles.ledger}>
          <Text style={styles.ledgerLabel} accessibilityRole="header">Payments</Text>
          <Text style={styles.splitHint}>Settle-up payments. Not counted in Total spent.</Text>
          {payments.map((p) => (
            <View key={p.id} style={styles.ledgerRow}>
              <View style={styles.paymentInfo}>
                <Text style={[styles.ledgerName, styles.tabularNums]}>
                  {describePayment(p, currentUserId, nameOf, currency)}
                </Text>
                {paymentStatusLine(p, members, currentUserId) ? (
                  <Text style={styles.splitHint}>{paymentStatusLine(p, members, currentUserId)}</Text>
                ) : null}
                <CrewSyncMarker item={p} />
              </View>
              {!readOnly && p.paid_by === currentUserId && !isPending(p) ? (
                <AppPressable
                  onPress={() => handleUndoPayment(p)}
                  style={styles.undoButton}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`Undo payment: ${describePayment(p, currentUserId, nameOf, currency)}`}
                >
                  <Text style={styles.undoText}>Undo payment</Text>
                </AppPressable>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
    </>
  );

  return (
    <View style={styles.container}>
      {head}
      <CrewColumns left={summary} right={list} />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  container: {
    gap: t.spacing[3],
  },
  statsGrid: {
    flexDirection: 'row',
    gap: t.spacing[2],
  },
  statBox: {
    flex: 1,
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
    gap: t.spacing[1],
  },
  statLabel: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
    textTransform: 'uppercase',
  },
  statValue: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
  },
  statSub: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  balancePositive: {
    color: t.colors.accent.aqua,
  },
  balanceNegative: {
    color: t.colors.text.danger,
  },
  plannedTotal: {
    color: t.colors.text.primary,
  },
  filterRow: {
    flexDirection: 'row',
    gap: t.spacing[1],
    padding: t.spacing[1],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  filterTab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: t.minTarget,
    paddingVertical: t.spacing[2],
    borderRadius: t.radii.default,
  },
  filterTabActive: {
    backgroundColor: t.colors.ring.aqua,
  },
  filterTabText: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  filterTabTextActive: {
    color: t.colors.accent.aqua,
  },
  plannedToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    minHeight: t.minTarget,
    paddingVertical: t.spacing[1],
  },
  plannedToggleText: {
    ...typeStyle('caption'),
    color: t.colors.text.primary,
    flexShrink: 1,
  },
  expenseTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  plannedBadge: {
    paddingHorizontal: t.spacing[2],
    paddingVertical: 1,
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.ring.aqua,
    flexShrink: 0,
  },
  plannedBadgeText: {
    ...typeStyle('caption'),
    color: t.colors.accent.aqua,
    textTransform: 'uppercase',
  },
  ledger: {
    gap: t.spacing[2],
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  ledgerLabel: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
    textTransform: 'uppercase',
  },
  // Wraps so the toggle drops under the label when large text makes the two
  // options too wide for one line; the toggle then fills the row.
  ledgerHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing[2],
  },
  settleToggle: {
    flexGrow: 1,
    flexShrink: 1,
    flexDirection: 'row',
    gap: t.spacing[1],
    padding: 2,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.input,
  },
  // flexShrink lets a long option wrap onto two lines instead of running off the card.
  settleToggleTab: {
    flexGrow: 1,
    flexShrink: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: t.minTarget,
    paddingHorizontal: t.spacing[2],
    paddingVertical: t.spacing[1],
    borderRadius: t.radii.default,
  },
  settleToggleTabActive: {
    backgroundColor: t.colors.ring.aqua,
  },
  settleToggleText: {
    ...typeStyle('caption'),
    textAlign: 'center',
    color: t.colors.text.secondary,
  },
  settleToggleTextActive: {
    color: t.colors.accent.aqua,
  },
  tabularNums: {
    fontVariant: ['tabular-nums'],
  },
  currencyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    minHeight: t.minTarget,
  },
  // Adds to the form's gap: two full-width targets in a row need more room than two fields.
  formRow: { marginTop: t.spacing[1] },
  shareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  shareName: {
    ...typeStyle('caption'),
    color: t.colors.text.primary,
    flex: 1,
  },
  shareInput: {
    width: 120,
    textAlign: 'right',
  },
  textButton: {
    alignSelf: 'flex-start',
    minHeight: t.minTarget,
    justifyContent: 'center',
  },
  textButtonText: {
    ...typeStyle('caption'),
    color: t.colors.accent.aqua,
  },
  paymentInfo: {
    flex: 1,
    gap: t.spacing[1],
  },
  ledgerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: t.spacing[2],
  },
  ledgerName: {
    ...typeStyle('caption'),
    color: t.colors.text.primary,
    flexShrink: 1,
  },
  undoButton: {
    minHeight: t.minTarget,
    justifyContent: 'center',
  },
  undoText: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
    paddingVertical: t.spacing[2],
  },
  settleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    minHeight: t.minTarget,
    gap: t.spacing[1],
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[2],
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.accent.aqua,
  },
  settleButtonText: {
    flexShrink: 1,
    ...typeStyle('caption'),
    color: t.colors.accent.aqua,
  },
  settleGroup: {
    gap: t.spacing[2],
  },
  receiptRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing[2],
  },
  // The small basis keeps 'Reminded today' beside the sentence on a 320 dp screen, so the row does not grow after the tap.
  receiptText: {
    flexGrow: 1,
    flexBasis: 100,
  },
  receiptButton: {
    alignSelf: 'center',
  },
  payLinkRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  payLink: {
    minHeight: t.minTarget,
    justifyContent: 'center',
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[2],
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.input,
  },
  payLinkText: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  formBox: {
    gap: t.spacing[2],
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  formHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  formTitle: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
    flex: 1,
  },
  fieldFlush: { marginBottom: 0 },
  chipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
    minHeight: t.minTarget,
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[2],
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.input,
  },
  chipActive: {
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.ring.aqua,
  },
  chipText: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  chipTextActive: {
    color: t.colors.accent.aqua,
  },
  splitLabel: {
    ...typeStyle('caption'),
    color: t.colors.text.primary,
  },
  splitHint: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  errorText: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
  },
  iconButton: {
    padding: t.spacing[1],
    // WCAG 2.5.5 / Apple HIG >=44pt touch target for these small (16-18px)
    // icon-only controls — padding alone can't reach it.
    minWidth: t.minTarget,
    minHeight: t.minTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  empty: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
    paddingHorizontal: t.spacing[2],
  },
  expenseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    // R2 hairline: neutral white 0.08 separator (was border.light 0.1).
    borderColor: t.colors.glass.border,
    backgroundColor: t.colors.bg.secondary,
  },
  // R20 long-press affordance: a coral-tinted dim surfaces the destructive
  // intent while the row is held (no transform/spring — reduce-motion-safe).
  expenseRowPressed: {
    backgroundColor: t.colors.ring.coral,
    borderColor: t.colors.accent.coral,
  },
  expenseRowWrapped: {
    flexWrap: 'wrap',
  },
  expenseTail: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
  },
  expenseTailWrapped: {
    flexBasis: '100%',
    justifyContent: 'flex-end',
  },
  expenseInfo: {
    flex: 1,
    gap: t.spacing[1],
  },
  expenseDesc: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
    flexShrink: 1,
    minWidth: 0,
  },
  expenseMeta: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  expenseAmount: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
  },
}));
