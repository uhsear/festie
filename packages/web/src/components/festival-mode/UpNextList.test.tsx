import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import UpNextList from './UpNextList';

const NOW = Date.parse('2026-06-12T17:30:00Z');
const items = [
  { set: { id: 's2', artist: 'Fred', stageId: 'main', startTime: '19:00', endTime: '20:00' }, start: NOW + 90 * 60_000, end: NOW + 150 * 60_000 },
  { set: { id: 's3', artist: 'Gina', stageId: 'main', startTime: '20:00', endTime: '21:00' }, start: NOW + 150 * 60_000, end: NOW + 210 * 60_000 },
] as never;

const renderList = (getCrewLine?: (id: string) => string | null) =>
  render(<UpNextList items={items} nowMs={NOW} timeZone="UTC" getStageName={() => 'Main'} onOpenSet={vi.fn()} getCrewLine={getCrewLine} />);

describe('UpNextList crew line', () => {
  it('shows the line only on rows that have one and adds it to the accessible name', () => {
    renderList((id) => (id === 's2' ? 'Amy and Bo picked this' : null));
    expect(screen.getAllByTestId('fm-crew-line')).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Fred at Main, .*\. Amy and Bo picked this\. Open details$/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Gina at Main, .*\. Open details$/ })).toBeInTheDocument();
  });

  it('shows nothing without getCrewLine', () => {
    renderList();
    expect(screen.queryByTestId('fm-crew-line')).not.toBeInTheDocument();
  });
});

describe('UpNextList far-off rows', () => {
  it('shows the weekday under the time instead of repeating the clock on the right', () => {
    const far = [
      { set: { id: 's9', artist: 'Hank', stageId: 'main', startTime: '20:00', endTime: '21:00' }, start: NOW + 30 * 3_600_000, end: NOW + 31 * 3_600_000 },
    ] as never;
    render(<UpNextList items={far} nowMs={NOW} timeZone="UTC" getStageName={() => 'Main'} onOpenSet={vi.fn()} />);
    const row = screen.getByTestId('fm-next-card');
    expect(row.textContent?.match(/\d:\d\d/g)).toHaveLength(1);
    expect(row).toHaveTextContent(/Sat/);
  });
});
