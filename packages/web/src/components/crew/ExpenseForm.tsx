import React, { useEffect, useId, useRef, useState, type ComponentProps } from 'react';
import { CalendarClock } from 'lucide-react';
import type { CreateCrewExpenseRequest, CrewExpense } from '@festie/shared/types';
import { EXPENSE_CATEGORIES } from '@festie/shared/constants';
import {
  splitDraft,
  storedPayer,
  formerPayerLabel,
  formerSplitMembers,
  checkSplit,
  canAddExpense,
  toCents,
  expenseAmountError,
  MAX_EXPENSE_AMOUNT,
} from '@festie/shared/utils';
import { crewFormCopy } from '@festie/shared/utils/crewFormCopy';
import { ExpenseIcon } from '../../lib/expenseIcon';
import ActionRow from '../ui/ActionRow';
import ChoiceChip from '../ui/ChoiceChip';
import Input from '../ui/Input';
import RovingGroup from '../ui/RovingGroup';
import Row from '../ui/Row';
import Select from '../ui/Select';
import Sheet from '../ui/Sheet';
import Switch from '../ui/Switch';
import ExpenseSplit from './ExpenseSplit';

interface FormMember {
  userId: string;
  username?: string;
  name?: string;
}

interface Props {
  members: FormMember[];
  currentUserId: string;
  currency: string;
  /** Present when editing: every field is prefilled from this row. */
  initial?: CrewExpense;
  /** Prefills a NEW expense (the form stays in add mode), e.g. to hand back one the server rejected. */
  draft?: CrewExpense;
  /** False when editing a row this user may not reassign (not the payer, the adder or the owner). */
  canChangePayer?: boolean;
  /** Closed, the form keeps what was typed for as long as it stays mounted. */
  open?: boolean;
  busy: boolean;
  onSubmit: (request: CreateCrewExpenseRequest) => Promise<unknown> | void;
  /** `typed`: there is something in the form that is worth keeping. */
  onCancel: (typed: boolean) => void;
  /** Where the focus lands when the sheet closes. */
  returnFocusTo?: () => HTMLElement | null;
}

const FIELD_LABEL = 'mb-2 block text-sm font-semibold text-text-primary';
const nameOf = (m: FormMember) => m.name || m.username || 'Crewmate';

export default function ExpenseForm({
  members,
  currentUserId,
  currency,
  initial,
  draft,
  canChangePayer = true,
  open = true,
  busy,
  onSubmit,
  onCancel,
  returnFocusTo,
}: Props) {
  // The add form stays mounted beside an edit form, so ids must be unique per instance.
  const formId = useId();
  const seed = initial ?? draft;
  const [description, setDescription] = useState(seed?.description ?? '');
  const [amount, setAmount] = useState(seed ? String(seed.amount) : '');
  const [category, setCategory] = useState<string>(seed?.category ?? 'other');
  const [planned, setPlanned] = useState(seed?.planned === true);
  const memberIds = members.map((m) => m.userId);
  const [split, setSplit] = useState(() => {
    const stored = splitDraft(memberIds, seed);
    // The server accepts a former member only in an edit of a split that already holds them.
    return initial ? stored : { ...stored, splitWith: stored.splitWith.filter((id) => memberIds.includes(id)) };
  });
  const { splitWith, uneven } = split;
  const splitPeople: FormMember[] = initial ? [...members, ...formerSplitMembers(memberIds, initial)] : members;
  // Null = not chosen: only an edit may leave the payer out, a new expense needs a valid one.
  const [paidBy, setPaidBy] = useState(() => {
    const stored = seed ? storedPayer(memberIds, seed) : null;
    return initial ? stored : (stored ?? currentUserId);
  });

  const editing = !!initial;
  const payerLocked = editing && !canChangePayer;
  const totalCents = toCents(amount);
  const checked = checkSplit(split, totalCents, currency);
  const amountError = expenseAmountError(amount, currency);
  const canSubmit = canAddExpense(description, Number(amount), splitWith.length) && !checked.error && !amountError;

  // Synchronous guard: `busy` flips after a render, so a double click gets past it.
  // It clears when the save settles, so a save that fails before `busy` ever renders can be retried.
  const submitting = useRef(false);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit || busy || submitting.current) return;
    submitting.current = true;
    void Promise.resolve(
      onSubmit({
        description: description.trim(),
        amount: Number(amount),
        splitWith,
        category,
        planned,
        ...(payerLocked || !paidBy ? {} : { paidBy }),
        ...(uneven ? { shares: checked.shares } : {}),
      }),
    )
      .catch(() => undefined)
      .finally(() => {
        submitting.current = false;
      });
  }

  const hintId = canSubmit ? undefined : splitWith.length === 0 ? `${formId}-split-empty` : `${formId}-submit-hint`;
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel(description.trim() !== '' || amount !== '');
      }}
      title={editing ? 'Edit expense' : 'New expense'}
      returnFocusTo={returnFocusTo}
      footer={
        <>
          <ActionRow
            main={{
              label: editing ? 'Save changes' : 'Add expense',
              type: 'submit',
              form: formId,
              isLoading: busy,
              disabled: !canSubmit,
              'aria-describedby': hintId,
            }}
          />
          {!canSubmit && splitWith.length > 0 && (
            <p id={`${formId}-submit-hint`} className="mt-2 text-center text-sm text-text-secondary">
              {crewFormCopy.expense.needsFields}
            </p>
          )}
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-4">
        <AmountField label={`Amount (${currency})`} value={amount} onChange={(e) => setAmount(e.target.value)} mistake={amountError} />
        <Input
          label="Description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Dinner at the food truck"
          required
          maxLength={200}
        />
        <PayerField
          {...{ members, currentUserId, paidBy, setPaidBy }}
          former={initial ? formerPayerLabel(memberIds, initial) : null}
          locked={payerLocked}
        />
        <KindField category={category} onChange={setCategory} />
        <ExpenseSplit
          people={splitPeople.map((m) => ({ userId: m.userId, name: nameOf(m) }))}
          emptyId={`${formId}-split-empty`}
          {...{ split, setSplit, checked, totalCents, currency }}
        />
        {/* Planned = budget/forecast row. Excluded from balances + settle-up. */}
        <Row
          lead={<CalendarClock className="size-5" />}
          name={<span id={`${formId}-planned`}>Planned expense</span>}
          second={<span id={`${formId}-planned-hint`}>{crewFormCopy.expense.plannedHint}</span>}
          action={<Switch checked={planned} onChange={setPlanned} labelledBy={`${formId}-planned`} describedBy={`${formId}-planned-hint`} />}
        />
      </form>
    </Sheet>
  );
}

/** The big first field. It takes the focus when the sheet opens. */
function AmountField({ mistake, ...field }: Pick<ComponentProps<typeof Input>, 'label' | 'value' | 'onChange'> & { mistake?: string }) {
  const id = useId();
  // The amount error waits for blur (clicking the disabled Add button blurs it) so a half-typed "0.0" does not flash it.
  // Leaving it empty does not count: the field has the focus from the start, so that is no try yet.
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    document.getElementById(id)?.focus({ preventScroll: true });
  }, [id]);
  return (
    <Input
      {...field}
      id={id}
      type="number"
      inputMode="decimal"
      step="0.01"
      min="0.01"
      max={MAX_EXPENSE_AMOUNT}
      onBlur={() => setTouched(touched || field.value !== '')}
      placeholder="0.00"
      error={touched ? mistake : undefined}
      required
      className="font-display text-[length:var(--font-size-32)] leading-tight font-bold tabular-nums"
    />
  );
}

interface PayerFieldProps {
  members: FormMember[];
  currentUserId: string;
  paidBy: string | null;
  setPaidBy: (userId: string | null) => void;
  /** The payer who left the crew, or an unknown one. */
  former: string | null;
  locked: boolean;
}

function PayerField({ members, currentUserId, paidBy, setPaidBy, former, locked }: PayerFieldProps) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={FIELD_LABEL}>
        Paid by
      </label>
      <Select
        id={id}
        value={paidBy ?? ''}
        onChange={(e) => setPaidBy(e.target.value || null)}
        disabled={locked}
        aria-describedby={locked ? `${id}-hint` : undefined}
      >
        {former && <option value="">{former}</option>}
        <option value={currentUserId}>You</option>
        {members
          .filter((m) => m.userId !== currentUserId)
          .map((m) => (
            <option key={m.userId} value={m.userId}>
              {nameOf(m)}
            </option>
          ))}
      </Select>
      {locked && (
        <p id={`${id}-hint`} className="mt-2 text-sm text-text-secondary">
          Only the payer, the person who added this, or the crew owner can change who paid.
        </p>
      )}
    </div>
  );
}

function KindField({ category, onChange }: { category: string; onChange: (id: string) => void }) {
  const id = useId();
  return (
    <div>
      <span id={id} className={FIELD_LABEL}>
        Kind
      </span>
      <RovingGroup itemRole="radio" role="radiogroup" aria-labelledby={id} className="flex flex-wrap gap-2">
        {EXPENSE_CATEGORIES.map((c) => (
          <ChoiceChip key={c.id} kind="one" label={c.label} sign={<ExpenseIcon icon={c.icon} />} chosen={category === c.id} onChange={() => onChange(c.id)} />
        ))}
      </RovingGroup>
    </div>
  );
}
