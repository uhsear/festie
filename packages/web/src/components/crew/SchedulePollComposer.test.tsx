import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import SchedulePollComposer from './SchedulePollComposer';

const mockSets = vi.hoisted(() => ({ value: [] as Record<string, unknown>[] }));
const onSubmit = vi.fn(async () => ({}));

vi.mock('@festie/shared', async (orig) => {
  const actual = await orig<typeof import('@festie/shared')>();
  const state = () => ({
    sets: mockSets.value,
    days: [{ label: 'Fri', date: '2026-06-12' }],
    currentFestival: { id: 'f1' },
  });
  return {
    ...actual,
    useFestivalStore: (sel: (s: Record<string, unknown>) => unknown) => sel(state()),
    useFestival: () => ({ getStageName: () => undefined }),
  };
});

const set = (id: string) => ({ id, artist: `Act ${id}`, dayIndex: 0, startTime: '21:00', endTime: '22:00', stageId: 's1' });

function renderComposer(festivalIsCurrent = true) {
  return render(
    <SchedulePollComposer
      festivalIsCurrent={festivalIsCurrent}
      onSubmit={onSubmit}
      isSubmitting={false}
      onCreated={vi.fn()}
      onCancel={vi.fn()}
    />,
  );
}

describe('SchedulePollComposer', () => {
  it("offers no lineup when the open festival is not the crew's", () => {
    mockSets.value = [set('a'), set('b')];
    renderComposer(false);
    expect(screen.getByText("Open this crew's festival to pick from its lineup.")).toBeInTheDocument();
    expect(screen.queryByLabelText('Timeslot')).toBeNull();
  });

  it('says the lineup is empty when there are no sets at all', () => {
    mockSets.value = [];
    renderComposer();
    expect(screen.getByText(/no lineup yet/i)).toBeInTheDocument();
  });

  it('marks the reason text as the focus target when there is no timeslot to pick', () => {
    mockSets.value = [];
    renderComposer();
    const reason = screen.getByText(/no lineup yet/i);
    expect(reason).toHaveAttribute('data-reveal-focus');
    expect(reason).toHaveAttribute('tabindex', '-1');
  });

  it('re-prefills the question when the slot changes but keeps an edited one', () => {
    mockSets.value = [set('a'), set('b'), { ...set('c'), startTime: '22:00' }, { ...set('d'), startTime: '22:00' }];
    renderComposer();
    fireEvent.change(screen.getByLabelText('Timeslot'), { target: { value: '0|21:00' } });
    expect(screen.getByLabelText('Question')).toHaveValue('Which set at 9:00 PM?');
    fireEvent.change(screen.getByLabelText('Timeslot'), { target: { value: '0|22:00' } });
    expect(screen.getByLabelText('Question')).toHaveValue('Which set at 10:00 PM?');
    fireEvent.change(screen.getByLabelText('Question'), { target: { value: 'Who is up?' } });
    fireEvent.change(screen.getByLabelText('Timeslot'), { target: { value: '0|21:00' } });
    expect(screen.getByLabelText('Question')).toHaveValue('Who is up?');
  });

  it('offers an allow-more-than-one-answer checkbox', () => {
    mockSets.value = [set('a'), set('b')];
    renderComposer();
    fireEvent.change(screen.getByLabelText('Timeslot'), { target: { value: '0|21:00' } });
    expect(screen.getByLabelText('Allow more than one answer')).not.toBeChecked();
  });

  it('disables the unchecked boxes at the 4-option cap and says why', () => {
    mockSets.value = ['a', 'b', 'c', 'd', 'e'].map(set);
    renderComposer();
    fireEvent.change(screen.getByLabelText('Timeslot'), { target: { value: '0|21:00' } });
    const fifth = screen.getByLabelText('Include Act e');
    expect(fifth).toBeDisabled();
    expect(fifth).toHaveAccessibleDescription(/up to 4 options/i);
    fireEvent.click(screen.getByLabelText('Include Act a'));
    expect(screen.getByLabelText('Include Act e')).not.toBeDisabled();
  });

  it('sends the picked sets, their refs and a set-start close, and names the reminder lead', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-12T12:00:00') });
    try {
      mockSets.value = [...['a', 'b', 'c', 'd'].map(set), { ...set('e'), stageName: 'Main' }];
      renderComposer();
      fireEvent.change(screen.getByLabelText('Timeslot'), { target: { value: '0|21:00' } });
      for (const id of ['a', 'b', 'c', 'e']) fireEvent.click(screen.getByLabelText(`Include Act ${id}`));
      fireEvent.click(screen.getByRole('button', { name: 'At set start' }));
      expect(screen.getByText(/reminder 15 min before/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Create schedule poll' }));
      const meetAt = new Date('2026-06-12T21:00:00').toISOString();
      await waitFor(() =>
        expect(onSubmit).toHaveBeenCalledWith({
          question: 'Which set at 9:00 PM?',
          options: ['Act d', 'Act e'],
          closesAt: meetAt,
          multiAnswer: false,
          setRefs: [
            { setId: 'd', label: 'Act d', stageReference: null, meetAt },
            { setId: 'e', label: 'Act e', stageReference: 'Main', meetAt },
          ],
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
