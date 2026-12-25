import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import Pager from './Pager';

const meta = {
  title: 'UI/Pager',
  component: Pager,
  tags: ['autodocs'],
  args: { noun: 'card', count: 5, index: 0, onGo: fn() },
  render: (args) => {
    const [index, setIndex] = useState(args.index);
    return <Pager {...args} index={index} onGo={setIndex} />;
  },
} satisfies Meta<typeof Pager>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Dots: Story = {};
export const ManyPages: Story = { args: { count: 12, index: 11 } };
