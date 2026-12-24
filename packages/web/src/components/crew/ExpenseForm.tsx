import React, { useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { CreateCrewExpenseRequest, CrewExpense } from '@festie/shared/types';
import { EXPENSE_CATEGORIES } from '@festie/shared/constants';
import {
  evenShares,
  splitDraft,
  storedPayer,
  formerPayerLabel,
  formerSplitMembers,
  toggleSplitMember,
  startUneven,
  splitEvenly,
  splitByDays,
  canSplitByDays,
  checkSplit,
  canAddExpense,
  formatCents,
  toCents,
  expenseAmountError,
  MAX_EXPENSE_AMOUNT,
  memberSummary,
} from '@festie/shared/utils';
import { crewFormCopy } from '@festie/shared/utils/crewFormCopy';
import { useCrewDaysIndex } from '@festie/shared/hooks';
import { useFestivalStore } from '@festie/shared/stores';
import { ExpenseIcon } from '../../lib/expenseIcon';
import { cn } from '@/lib/utils';
import Button from '../ui/Button';
import Input from '../ui/Input';
import Checkbox from '../ui/Checkbox';
import IconButton from '../ui/IconButton';
import Select from '../ui/Select';
import { inlineFormCard } from '../../lib/styles';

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
  busy: boolean;
  onSubmit: (request: CreateCrewExpenseRequest) => Promise<unknown> | void;
  onCancel: () => void;
}

export default function ExpenseForm({
  members,
  currentUserId,
  currency,
  initial,
  draft,
  canChangePayer = true,
  busy,
  onSubmit,
  onCancel,
}: Props) {
  // The add form stays mounted under an edit form, so ids must be unique per instance.
  const formId = useId();
  const seed = initial ?? draft;
  const [description, setDescription] = useState(seed?.description ?? '');
  const [amount, setAmount] = useState(seed ? String(seed.amount) : '');
  // The amount error waits for blur (clicking the disabled Add button blurs it) so a half-typed "0.0" does not flash it.
  const [amountTouched, setAmountTouched] = useState(false);
  const [category, setCategory] = useState<string>(seed?.category ?? 'other');
  const [planned, setPlanned] = useState(seed?.planned === true);
  const memberIds = members.map((m) => m.userId);
  const [split, setSplit] = useState(() => {
    const stored = splitDraft(memberIds, seed);
    // The server accepts a former member only in an edit of a split that already holds them.
    return initial ? stored : { ...stored, splitWith: stored.splitWith.filter((id) => memberIds.includes(id)) };
  });
  const { splitWith, uneven, shareText } = split;
  const splitPeople: FormMember[] = initial ? [...members, ...formerSplitMembers(memberIds, initial)] : members;
  // Null = not chosen: only an edit may leave the payer out, a new expense needs a valid one.
  const [paidBy, setPaidBy] = useState(() => {
    const stored = seed ? storedPayer(memberIds, seed) : null;
    return initial ? stored : (stored ?? currentUserId);
  });
  const formerPayer = initial ? formerPayerLabel(memberIds, initial) : null;

  const daysIndex = useCrewDaysIndex();
  const dayCount = useFestivalStore((s) => s.days.length);

  const editing = !!initial;
  const payerLocked = editing && !canChangePayer;
  const nameOf = (m?: FormMember) => m?.name || m?.username || 'Crewmate';
  const totalCents = toCents(amount);
  const { shares, assigned, error } = checkSplit(split, totalCents, currency);
  const removedNames = split.removed.map((id) => nameOf(splitPeople.find((m) => m.userId === id)));

  const amountError = expenseAmountError(amount, currency);

  const canSubmit = canAddExpense(description, Number(amount), splitWith.length) && !error && !amountError;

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
        ...(uneven ? { shares } : {}),
      }),
    )
      .catch(() => undefined)
      .finally(() => {
        submitting.current = false;
      });
  }

  const evenHint =
    splitWith.length > 0 && totalCents > 0
      ? `${formatCents(evenShares(totalCents, splitWith)[0]?.cents ?? 0, currency)} each × ${splitWith.length}`
      : null;

  return (
    <form onSubmit={submit} className={inlineFormCard}>
      <div className="flex items-center justify-between">
        <h3 className="text-base font-semibold text-text-primary">{editing ? 'Edit expense' : 'New expense'}</h3>
        <IconButton label="Cancel" icon={<X className="w-5 h-5" />} onClick={onCancel} />
      </div>
      <Input
        label="Description"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="Dinner at the food truck"
        required
        maxLength={200}
      />
      <Input
        label={`Amount (${currency})`}
        type="number"
        inputMode="decimal"
        step="0.01"
        min="0.01"
        max={MAX_EXPENSE_AMOUNT}
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        onBlur={() => setAmountTouched(true)}
        placeholder="0.00"
        error={amountTouched ? amountError : undefined}
        required
      />
      <div>
        <label htmlFor={`${formId}-paid-by`} className="block text-sm font-medium text-text-primary mb-2">
          Paid by
        </label>
        <Select
          id={`${formId}-paid-by`}
          value={paidBy ?? ''}
          onChange={(e) => setPaidBy(e.target.value || null)}
          disabled={payerLocked}
          aria-describedby={payerLocked ? `${formId}-paid-by-hint` : undefined}
          className="min-h-11"
        >
          {formerPayer && <option value="">{formerPayer}</option>}
          <option value={currentUserId}>You</option>
          {members
            .filter((m) => m.userId !== currentUserId)
            .map((m) => (
              <option key={m.userId} value={m.userId}>
                {nameOf(m)}
              </option>
            ))}
        </Select>
        {payerLocked && (
          <p id={`${formId}-paid-by-hint`} className="mt-1 text-xs text-text-muted">
            Only the payer, the person who added this, or the crew owner can change who paid.
          </p>
        )}
      </div>
      <div>
        <span id={`${formId}-category-label`} className="block text-sm font-medium text-text-primary mb-2">
          Category
        </span>
        <div
          className="crew-category-grid grid grid-cols-3 gap-2"
          role="group"
          aria-labelledby={`${formId}-category-label`}
        >
          {EXPENSE_CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.id)}
              aria-pressed={category === c.id}
              className={cn(
                'min-h-11 px-2 py-2 rounded-xl border text-xs flex flex-col items-center gap-1',
                category === c.id
                  ? 'bg-accent-aqua/15 border-accent-aqua text-accent-aqua'
                  : 'bg-bg-card border-border text-text-secondary hover:border-border-light',
              )}
            >
              <ExpenseIcon icon={c.icon} className="w-5 h-5" />
              {c.label}
            </button>
          ))}
        </div>
      </div>
      <div>
        <span id={`${formId}-split-label`} className="block text-sm font-medium text-text-primary mb-2">
          Split between
        </span>
        <div
          className="flex flex-wrap gap-2 max-h-32 overflow-y-auto"
          role="group"
          aria-labelledby={`${formId}-split-label`}
        >
          {splitPeople.map((m) => {
            const active = splitWith.includes(m.userId);
            return (
              <button
                key={m.userId}
                type="button"
                onClick={() => setSplit((s) => toggleSplitMember(s, m.userId))}
                aria-pressed={active}
                className={cn(
                  'min-h-11 px-3 rounded-full border text-sm',
                  active
                    ? 'bg-accent-aqua/15 border-accent-aqua text-accent-aqua'
                    : 'bg-bg-card border-border text-text-secondary',
                )}
              >
                {nameOf(m)}
              </button>
            );
          })}
        </div>
        {splitWith.length === 0 && (
          <div id={`${formId}-split-empty`} role="alert" className="text-xs text-[var(--color-text-danger)] mt-1">
            {crewFormCopy.expense.splitEmpty}
          </div>
        )}
        {!uneven && evenHint && <div className="text-xs text-text-muted mt-1 tabular-nums">{evenHint}</div>}
        {uneven ? (
          <div role="group" aria-label="Uneven split" className="mt-2 space-y-2">
            {splitPeople
              .filter((m) => splitWith.includes(m.userId))
              .map((m) => (
                <Input
                  key={m.userId}
                  label={`Amount for ${nameOf(m)}`}
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0.01"
                  value={shareText[m.userId] ?? ''}
                  onChange={(e) => {
                    const text = e.target.value;
                    setSplit((s) => ({ ...s, shareText: { ...s.shareText, [m.userId]: text } }));
                  }}
                  placeholder="0.00"
                />
              ))}
            <div className="text-xs text-text-muted tabular-nums">
              {assigned === totalCents
                ? `Adds up to ${formatCents(totalCents, currency)}`
                : `Left to assign: ${formatCents(totalCents - assigned, currency)}`}
            </div>
            {error && (
              <div role="alert" className="text-xs text-[var(--color-text-danger)]">
                {error}
              </div>
            )}
            {canSplitByDays(split, totalCents, daysIndex, dayCount) && (
              <button
                type="button"
                onClick={() => setSplit((s) => splitByDays(s, totalCents, daysIndex, dayCount))}
                className="min-h-11 block text-sm text-accent-aqua underline underline-offset-2"
              >
                By days attending
              </button>
            )}
            {removedNames.length > 0 && (
              <div className="text-xs text-text-muted">
                {memberSummary(removedNames)} not there any day, so not in this split.
              </div>
            )}
            <button
              type="button"
              onClick={() => setSplit(splitEvenly)}
              className="min-h-11 text-sm text-accent-aqua underline underline-offset-2"
            >
              Split evenly
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setSplit((s) => startUneven(s, totalCents))}
            className="min-h-11 text-sm text-accent-aqua underline underline-offset-2"
          >
            Split unevenly
          </button>
        )}
      </div>
      {/* Planned = budget/forecast row. Excluded from balances + settle-up. */}
      <Checkbox
        label={
          <>
            Planned expense <span className="text-text-muted">{crewFormCopy.expense.plannedHint}</span>
          </>
        }
        checked={planned}
        onChange={(e) => setPlanned(e.target.checked)}
        className="select-none"
      />
      <Button
        type="submit"
        variant="primary"
        isLoading={busy}
        className="w-full min-h-11"
        disabled={!canSubmit}
        aria-describedby={
          splitWith.length === 0 ? `${formId}-split-empty` : !canSubmit ? `${formId}-submit-hint` : undefined
        }
      >
        {editing ? 'Save changes' : 'Add expense'}
      </Button>
      {!canSubmit && splitWith.length > 0 && (
        <p id={`${formId}-submit-hint`} className="text-xs text-text-muted">
          {crewFormCopy.expense.needsFields}
        </p>
      )}
    </form>
  );
}
