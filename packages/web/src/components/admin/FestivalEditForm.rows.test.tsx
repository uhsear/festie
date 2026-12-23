import { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { LineupDraft } from '@festie/shared/utils';
import FestivalEditForm, { type Festival } from './FestivalEditForm';

// Every SetEditor render calls useCanMatchArtists once, so its call count is the row render count.
// A form with a lineup adds one call per AnnouncedNames render.
const rowRenders = vi.hoisted(() => vi.fn(() => true));
vi.mock('./festivalModeContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./festivalModeContext')>()),
  useCanMatchArtists: rowRenders,
}));
vi.mock('@festie/shared/services/timeReleases', () => ({ timeReleaseApi: { panel: vi.fn().mockResolvedValue(null), send: vi.fn() } }));
vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast: vi.fn(), toastError: vi.fn() }) }));

const noChanges = { total: 0, changedSetIds: new Set<string>(), newSetIds: new Set<string>() };
const stages = [{ id: 'main', name: 'Main stage', color: '#fff' }];

const makeFestival = (count: number): Partial<Festival> => ({
  name: 'Fest',
  stages,
  days: [
    {
      id: 'd1',
      label: 'Friday',
      date: '2026-08-21',
      sets: Array.from({ length: count }, (_, i) => ({ id: `s${i}`, artist: `Act ${i}`, stageId: 'main', startTime: '20:00', endTime: '21:00' })),
    },
  ],
});

const announced = (id: string, name: string): LineupDraft => ({
  id,
  artists: [{ name }],
  displayName: null,
  tier: null,
  dayDate: null,
  status: 'announced',
  linkedSetIds: [],
});

let latestForm: Partial<Festival>;

function Harness({ count, issues = [], lineup }: { count: number; issues?: React.ComponentProps<typeof FestivalEditForm>['issues']; lineup?: LineupDraft[] }) {
  const [formData, setFormData] = useState<Partial<Festival>>(() => ({ ...makeFestival(count), lineup }));
  latestForm = formData;
  return (
    <FestivalEditForm
      formData={formData}
      setFormData={setFormData}
      editingId="f1"
      notifyPickers
      onNotifyPickersChange={vi.fn()}
      initialExpandedDays={new Set(['d1'])}
      changes={noChanges}
      issues={issues}
      saving={false}
      onSave={vi.fn()}
      onDiscard={vi.fn()}
      onCancel={vi.fn()}
    />
  );
}

beforeEach(() => rowRenders.mockClear());

describe('FestivalEditForm rows', () => {
  it('re-renders only the edited row on a keystroke', () => {
    render(<Harness count={20} />);
    expect(screen.getAllByLabelText('Artist', { exact: true })).toHaveLength(20);
    rowRenders.mockClear();
    fireEvent.change(screen.getByDisplayValue('Act 3'), { target: { value: 'Act 3x' } });
    expect(latestForm.days?.[0]?.sets[3]?.artist).toBe('Act 3x');
    expect(rowRenders).toHaveBeenCalledTimes(1);
  });

  it('leaves the announced names alone on a name edit and still updates them on a set edit', () => {
    render(<Harness count={3} lineup={[announced('a', 'Act 0'), announced('b', 'Nobody')]} />);
    expect(screen.getByText('Scheduled (1 set)')).toBeTruthy();
    rowRenders.mockClear();
    fireEvent.change(screen.getByLabelText('Festival name'), { target: { value: 'Fest 2' } });
    expect(latestForm.name).toBe('Fest 2');
    expect(rowRenders).not.toHaveBeenCalled();

    // The edited row and the announced names each render once.
    fireEvent.change(screen.getAllByLabelText('Artist', { exact: true })[0]!, { target: { value: 'Other' } });
    expect(rowRenders).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('Scheduled (1 set)')).toBeNull();

    // The stable handler writes into the newest form, so both earlier edits survive.
    fireEvent.click(screen.getByRole('button', { name: 'Remove Nobody' }));
    expect(latestForm.lineup?.map((e) => e.id)).toEqual(['a']);
    expect(latestForm.name).toBe('Fest 2');
    expect(latestForm.days?.[0]?.sets[0]?.artist).toBe('Other');
  });

  it('keeps every edit when two rows change in a row', () => {
    render(<Harness count={3} />);
    fireEvent.change(screen.getByDisplayValue('Act 0'), { target: { value: 'First' } });
    fireEvent.change(screen.getByDisplayValue('Act 2'), { target: { value: 'Last' } });
    expect(latestForm.days?.[0]?.sets.map((s) => s.artist)).toEqual(['First', 'Act 1', 'Last']);
  });

  it('mounts every row of a long day, and an issue row is there at once', () => {
    const issue = { code: 'set-stage', message: 'Set needs a stage', target: { kind: 'set' as const, setId: 's18', field: 'stageId' as const } };
    render(<Harness count={20} issues={[issue]} />);
    expect(screen.getByDisplayValue('Act 18')).toBeTruthy();
    expect(screen.getAllByLabelText('Artist', { exact: true })).toHaveLength(20);
  });
});
