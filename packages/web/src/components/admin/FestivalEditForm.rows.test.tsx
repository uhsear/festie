import { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import FestivalEditForm, { type Festival } from './FestivalEditForm';

// Every SetEditor render calls useCanMatchArtists once, so its call count is the row render count.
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

let latestForm: Partial<Festival>;

function Harness({ count, issues = [] }: { count: number; issues?: React.ComponentProps<typeof FestivalEditForm>['issues'] }) {
  const [formData, setFormData] = useState(() => makeFestival(count));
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
