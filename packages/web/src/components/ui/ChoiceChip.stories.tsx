import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import ChoiceChip from './ChoiceChip';
import RovingGroup from './RovingGroup';

const meta = {
  title: 'UI/ChoiceChip',
  component: ChoiceChip,
  tags: ['autodocs'],
  args: { kind: 'many', label: 'Main Stage', chosen: false, onChange: fn() },
} satisfies Meta<typeof ChoiceChip>;

export default meta;
type Story = StoryObj<typeof ChoiceChip>;

export const OneAnswer: Story = {
  render: () => {
    const [hours, setHours] = useState('4 hours');
    return (
      <RovingGroup itemRole="radio" role="radiogroup" aria-label="Share for" className="flex flex-wrap gap-2">
        {['1 hour', '4 hours', 'Rest of today'].map((label) => (
          <ChoiceChip key={label} kind="one" label={label} chosen={hours === label} onChange={() => setHours(label)} />
        ))}
        <ChoiceChip kind="one" label="All weekend" chosen={false} disabled onChange={() => {}} />
      </RovingGroup>
    );
  },
};

export const ManyAnswers: Story = {
  render: () => (
    <div className="flex flex-wrap gap-2">
      <ChoiceChip kind="many" label="Main Stage" rail="#ff3366" chosen onChange={() => {}} />
      <ChoiceChip kind="many" label="The Neon Garden Pavilion of Endless Lights" rail="#ffb300" chosen={false} onChange={() => {}} />
      <ChoiceChip kind="many" label="Parking" patch="#7c5cff" chosen={false} onChange={() => {}} />
      <ChoiceChip kind="many" label="Fri" second="Dec 25" chosen onChange={() => {}} />
    </div>
  ),
};
