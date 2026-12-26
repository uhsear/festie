import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { Priority } from '@festie/shared/types';
import { makeFestivalSet } from '@festie/shared/test-fixtures/festivalSet';
import { setRowWords, timeRowWords, type RowPick } from '@festie/shared/utils/dayRows';
import Button from '../ui/Button';
import FaceStack from '../ui/FaceStack';
import FestieIcon from '../ui/FestieIcon';
import NextLead from './NextLead';
import ProgressLine from './ProgressLine';
import SetRow, { type SetRowProps } from './SetRow';
import TimeRow from './TimeRow';

const meta = {
  title: 'Day/Rows',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const DAYS = [{ date: '2026-09-04' }];
const MAIN = '#ff3366';
const FOREST = '#00e8d0';
const LONG = 'The Extraordinary Midnight Orchestra of Lower Saxony and Friends, a Very Long Night Together';
const set = (artist: string, startTime = '18:00', endTime = '18:45') =>
  makeFestivalSet({ artist, artists: [{ name: artist }], startTime, endTime, dayIndex: 0 });
const row = (artist: string, stageName: string, start?: string, end?: string) =>
  setRowWords(set(artist, start, end), { stageName, days: DAYS, locale: 'en-US' });
const time = (artist: string, stageName: string, start: string, end: string, locale = 'en-US') =>
  timeRowWords(set(artist, start, end), { stageName, days: DAYS, locale });
const open = () => {};

function Pickable({ start = null, sync, ...rest }: Omit<SetRowProps, 'pick'> & { start?: Priority | null; sync?: RowPick['sync'] }) {
  const [current, onPick] = useState<Priority | null>(start);
  return <SetRow {...rest} onOpen={open} pick={{ current, onPick, sync, onRetry: open }} />;
}
function TimePickable({ start = null, ...rest }: Omit<Parameters<typeof TimeRow>[0], 'pick'> & { start?: Priority | null }) {
  const [current, onPick] = useState<Priority | null>(start);
  return <TimeRow {...rest} onOpen={open} pick={{ current, onPick }} />;
}

const lead = {
  label: 'Next for you',
  big: 'in 40 min',
  name: 'Beta Collective',
  stageName: 'Forest Stage',
  stageColor: FOREST,
  spoken: 'Next for you: Beta Collective at Forest Stage, in 40 min. Open Now and Next.',
  leaveNow: false,
  timing: null,
  onOpen: open,
};

/** Every state of a row in a list. */
export const SetRows: Story = {
  render: () => (
    <div>
      <Pickable first words={row('Kilo', 'Main Stage')} stageColor={MAIN} start="want-to-see" clash={{ otherName: 'Papa', overlapMinutes: 40, more: 1, tight: false }} />
      <Pickable words={row('Papa', 'Forest Stage', '18:05', '19:15')} stageColor={FOREST} />
      <Pickable words={row('Gamma', 'Main Stage', '21:15', '22:45')} stageColor={MAIN} start="maybe" sync="queued" clash={{ otherName: 'Echo', overlapMinutes: 0, more: 0, tight: true }} />
      <Pickable words={row('Lima', 'Sub', '01:00', '02:30')} stageColor="#7c5cff" start="must" sync="failed" />
      <SetRow words={row('Oscar', 'Forest Stage', '15:55', '17:05')} stageColor={FOREST} onOpen={open} end={<Button variant="quiet">Saw it</Button>} />
      <SetRow words={row('Echo', 'Forest Stage', '20:30', '22:00')} stageColor={FOREST} onOpen={open} pick={{ current: 'must' }} end="15 min left" />
      <SetRow words={row('Hotel', 'Main Stage', '20:00', '21:00')} stageColor={MAIN} onOpen={open} pick={{ current: 'maybe' }} end={null} />
      <SetRow words={row('Delta', 'Main Stage', '16:00', '17:00')} stageColor={MAIN} pick={{ current: 'want-to-see' }}>
        Jordan goes too
      </SetRow>
      <Pickable words={row(LONG, 'The Stage at the Far End of the Second Field', '23:15', '00:45')} stageColor={null} start="must" />
      <SetRow words={setRowWords(set('Nova', '', ''))} onOpen={open} />
    </div>
  ),
};

/** Timeline and My day. */
export const TimeRows: Story = {
  render: () => (
    <div>
      <TimePickable first words={time('Alpha', 'Main Stage', '14:00', '15:00')} stageColor={MAIN} start="must" />
      <TimePickable words={time('Mike', 'Forest Stage', '17:15', '18:00')} stageColor={FOREST} clash={{ otherName: 'Papa', overlapMinutes: 15, more: 0, tight: false }} />
      <TimePickable words={time('Echo', 'Forest Stage', '20:30', '22:00', 'de-DE')} stageColor={FOREST} start="maybe" />
      <TimePickable words={time(LONG, 'Sub', '01:00', '02:30')} stageColor="#7c5cff" start="want-to-see" />
      <TimeRow words={{ name: 'North gate', line: 'Where we meet', spoken: 'North gate, 7:00 PM', time: { time: '7:00', period: 'PM' } }} onOpen={open} end={<FestieIcon name="meet" solid className="size-5" />}>
        <FaceStack people={[{ name: 'jordan' }, { name: 'sam' }]} size={24} />
      </TimeRow>
    </div>
  ),
};

/** The lead over the lineup, and on Now & Next. Each has its own label, because a real page shows only one. */
export const Leads: Story = {
  render: () => (
    <div className="grid gap-6">
      <NextLead {...lead} size="list" />
      <NextLead {...lead} label="Next up" size="page" walk="2 min walk" crewLine="jordan, sam and 3 more go" timing="There by about 6:33 PM. Beta Collective starts 7:10 PM" onGuide={open} />
      <NextLead {...lead} label="Leave now" size="page" name="Victor" big="in 5 min" stageName="Sub" stageColor="#7c5cff" leaveNow walk="7 min walk" timing="About 5 min late. Victor starts 6:35 PM" onGuide={open} />
      <NextLead {...lead} label="Next for your crew" size="list" name={LONG} big="in 2 h 40 min" leaveNow stageName="The Stage at the Far End of the Second Field" />
      <ProgressLine value={3} max={12} label="Sets rated" />
    </div>
  ),
};
