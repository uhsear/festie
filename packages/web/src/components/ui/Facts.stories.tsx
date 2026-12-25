import type { Meta, StoryObj } from '@storybook/react-vite';
import { Footprints } from 'lucide-react';
import ClashNoteLine from './ClashNote';
import FaceStackDiscs from './FaceStack';
import QuietFactLine from './QuietFact';
import StageNameLine from './StageName';
import StatusWordLine from './StatusWord';

const meta = { title: 'UI/Facts' } satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const COLUMN = 'flex flex-col items-start gap-3';
const LONG = 'The Very Long Named Stage Beside The Lake With The Old Oak Tree';

export const StageName: Story = {
  render: () => (
    <div className={COLUMN}>
      <StageNameLine color="#496ea2" name="Lake Stage" />
      <StageNameLine color="#9d4d8d" name="Lake Stage" size="md" />
      <StageNameLine name="No colour yet" />
      <div className="w-48">
        <StageNameLine color="#788b41" name={LONG} />
      </div>
    </div>
  ),
};

export const StatusWord: Story = {
  render: () => (
    <div className={COLUMN}>
      <StatusWordLine kind="live">Playing</StatusWordLine>
      <StatusWordLine kind="soon">In 25m</StatusWordLine>
      <StatusWordLine kind="later">In 1h 10m</StatusWordLine>
      <StatusWordLine kind="over">Ended</StatusWordLine>
      <StatusWordLine kind="waiting">Not sent yet</StatusWordLine>
      <StatusWordLine kind="draft">Draft</StatusWordLine>
      <StatusWordLine kind="done">Sent</StatusWordLine>
      <StatusWordLine kind="failed">Failed</StatusWordLine>
    </div>
  ),
};

export const QuietFact: Story = {
  render: () => (
    <div className={COLUMN}>
      <QuietFactLine>12 people</QuietFactLine>
      <QuietFactLine sign={<Footprints />} about>
        6 min walk
      </QuietFactLine>
      <div className="w-48">
        <QuietFactLine sign={<Footprints />}>{LONG}</QuietFactLine>
      </div>
    </div>
  ),
};

export const ClashNote: Story = {
  render: () => (
    <div className={COLUMN}>
      <ClashNoteLine minutes={30} withName="Gamma" />
      <ClashNoteLine minutes={80} withName="Gamma" onPress={() => {}} />
      <ClashNoteLine />
    </div>
  ),
};

const people = ['Ana Lee', 'Ben', 'Cem', 'Dee', 'Eve'].map((name) => ({ name }));

export const FaceStack: Story = {
  render: () => (
    <div className={COLUMN}>
      <FaceStackDiscs people={people.slice(0, 1)} />
      <FaceStackDiscs people={people.slice(0, 3)} />
      <FaceStackDiscs people={people.slice(0, 4)} />
      <FaceStackDiscs people={[{ name: 'Ana Lee', old: true }, ...people]} size={40} />
      <FaceStackDiscs people={Array.from({ length: 1000 }, (_, i) => ({ name: `Person ${i}` }))} size={24} />
    </div>
  ),
};
