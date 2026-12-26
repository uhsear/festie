import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { EXPENSE_CATEGORIES } from '@festie/shared/constants';
import ExpenseItem from './ExpenseItem';

const meta = {
  title: 'Crew/ExpenseItem',
  component: ExpenseItem,
  tags: ['autodocs'],
  args: {
    id: 'expense-1',
    description: 'Campsite firewood',
    amount: '24.50',
    paidByName: 'Alex',
    paidByMe: false,
    splitCount: 4,
    category: EXPENSE_CATEGORIES[0],
    shareLine: 'Your share $6.13',
    canRemove: false,
    onRemove: fn(),
    isRemoving: false,
  },
  parameters: { layout: 'padded' },
  // The row is a list item, so it needs its list.
  decorators: [
    (Story) => (
      <ul>
        <Story />
      </ul>
    ),
  ],
} satisfies Meta<typeof ExpenseItem>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Nothing to do, for example in a finished festival: the row says everything. */
export const Default: Story = {
  args: { trailLine: 'Added by Sam' },
};

/** A tap opens the sheet with the facts, Edit and Remove. */
export const OpensItsSheet: Story = {
  args: { paidByMe: true, canEdit: true, canRemove: true, onEdit: fn(), addedLine: '22h ago' },
};

export const LongName: Story = {
  args: {
    ...OpensItsSheet.args,
    paidByMe: false,
    paidByName: 'sam_the_very_long_name',
    description: 'Groceries and a very long description of what we bought',
    amount: '99999999.99',
  },
};

export const Planned: Story = {
  args: { planned: true, shareLine: null },
};

export const NotSentYet: Story = {
  args: { optimistic: true, paidByMe: true },
};
