import React, { useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { CreateCrewExpenseRequest, CrewExpense } from '@festie/shared/types';
import { EXPENSE_CATEGORIES } from '@festie/shared/constants';
import {
  evenShares,
  sharesByDays,
  sharesError,
  formatCents,
  toCents,
  expenseAmountError,
  MAX_EXPENSE_AMOUNT,
  centsToInputText,
  attendingDayCount,
  hasDayAnswers,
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
  const seed = initial ?? draft;
  const [description, setDescription] = useState(seed?.description ?? '');
  const [amount, setAmount] = useState(seed ? String(seed.amount) : '');
  // The amount error waits for blur (clicking the disabled Add button blurs it) so a half-typed "0.0" does not flash it.
  const [amountTouched, setAmountTouched] = useState(false);
  const [category, setCategory] = useState<string>(seed?.category ?? 'other');
  const [planned, setPlanned] = useState(seed?.planned === true);
  // Former members cannot be picked or removed in the form and the server rejects them, so drop them on prefill.
  const isMember = (id: string) => members.some((m) => m.userId === id);
  const [paidBy, setPaidBy] = useState(seed?.paid_by && isMember(seed.paid_by) ? seed.paid_by : currentUserId);
  const [splitWith, setSplitWith] = useState<string[]>(
    seed ? seed.split_with.filter(isMember) : members.map((m) => m.userId),
  );
  const initialShares = seed?.split_amounts;
  const [uneven, setUneven] = useState(!!initialShares && Object.keys(initialShares).length > 0);
  const [shareText, setShareText] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(initialShares ?? {}).map(([id, cents]) => [id, centsToInputText(cents)])),
  );

  const daysIndex = useCrewDaysIndex();
  const dayCount = useFestivalStore((s) => s.days.length);
  const [removedNames, setRemovedNames] = useState<string[]>([]);

  const editing = !!initial;
  const payerLocked = editing && !canChangePayer;
  const nameOf = (m: FormMember) => m.name || m.username || 'Crewmate';
  const totalCents = toCents(amount);
  const shares = splitWith.map((userId) => ({ userId, cents: toCents(shareText[userId] ?? '') }));
  const error = uneven && totalCents > 0 ? sharesError(totalCents, shares, currency) : null;
  const assigned = shares.reduce((sum, s) => sum + s.cents, 0);

  function toggleMember(uid: string) {
    setSplitWith((prev) => (prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]));
  }

  function startUneven() {
    setShareText(Object.fromEntries(evenShares(totalCents, splitWith).map((s) => [s.userId, centsToInputText(s.cents)])));
    setUneven(true);
  }

  function splitByDays() {
    const { shares: byDays, removed } = sharesByDays(totalCents, splitWith, (id) =>
      attendingDayCount(daysIndex, id, dayCount),
    );
    if (byDays.length === 0) return;
    setSplitWith((prev) => prev.filter((id) => !removed.includes(id)));
    setShareText(Object.fromEntries(byDays.map((s) => [s.userId, centsToInputText(s.cents)])));
    setRemovedNames(
      removed.map((id) => {
        const m = members.find((x) => x.userId === id);
        return m ? nameOf(m) : 'Crewmate';
      }),
    );
  }

  const canSplitByDays = uneven && totalCents > 0 && dayCount > 0 && hasDayAnswers(daysIndex, splitWith);

  const amountError = expenseAmountError(amount, currency);

  const canSubmit = !!description.trim() && totalCents > 0 && splitWith.length > 0 && !error && !amountError;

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
        ...(payerLocked ? {} : { paidBy }),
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
    <form onSubmit={submit} className="p-3 rounded-xl bg-bg-card border border-border space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-text-primary">{editing ? 'Edit expense' : 'New expense'}</h3>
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
        <label htmlFor="expense-paid-by" className="block text-sm font-medium text-text-primary mb-2">
          Paid by
        </label>
        <Select
          id="expense-paid-by"
          value={paidBy}
          onChange={(e) => setPaidBy(e.target.value)}
          disabled={payerLocked}
          aria-describedby={payerLocked ? 'expense-paid-by-hint' : undefined}
          className="min-h-11"
        >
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
          <p id="expense-paid-by-hint" className="mt-1 text-xs text-text-muted">
            Only the payer, the person who added this, or the crew owner can change who paid.
          </p>
        )}
      </div>
      <div>
        <span id="expense-category-label" className="block text-sm font-medium text-text-primary mb-2">
          Category
        </span>
        <div
          className="crew-category-grid grid grid-cols-3 gap-2"
          role="group"
          aria-labelledby="expense-category-label"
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
        <span id="expense-split-label" className="block text-sm font-medium text-text-primary mb-2">
          Split between
        </span>
        <div
          className="flex flex-wrap gap-2 max-h-32 overflow-y-auto"
          role="group"
          aria-labelledby="expense-split-label"
        >
          {members.map((m) => {
            const active = splitWith.includes(m.userId);
            return (
              <button
                key={m.userId}
                type="button"
                onClick={() => toggleMember(m.userId)}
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
          <div id="expense-split-empty" role="alert" className="text-xs text-[var(--color-text-danger)] mt-1">
            {crewFormCopy.expense.splitEmpty}
          </div>
        )}
        {!uneven && evenHint && <div className="text-xs text-text-muted mt-1 tabular-nums">{evenHint}</div>}
        {uneven ? (
          <div role="group" aria-label="Uneven split" className="mt-2 space-y-2">
            {members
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
                  onChange={(e) => setShareText((prev) => ({ ...prev, [m.userId]: e.target.value }))}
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
            {canSplitByDays && (
              <button
                type="button"
                onClick={splitByDays}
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
              onClick={() => {
                setUneven(false);
                setRemovedNames([]);
              }}
              className="min-h-11 text-sm text-accent-aqua underline underline-offset-2"
            >
              Split evenly
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={startUneven}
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
          splitWith.length === 0 ? 'expense-split-empty' : !canSubmit ? 'expense-submit-hint' : undefined
        }
      >
        {editing ? 'Save changes' : 'Add expense'}
      </Button>
      {!canSubmit && splitWith.length > 0 && (
        <p id="expense-submit-hint" className="text-xs text-text-muted">
          {crewFormCopy.expense.needsFields}
        </p>
      )}
    </form>
  );
}
