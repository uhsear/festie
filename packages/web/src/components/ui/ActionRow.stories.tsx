import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import ActionRow, { YesNo } from './ActionRow';

const meta = {
  title: 'UI/ActionRow',
  component: ActionRow,
  tags: ['autodocs'],
  args: { main: { label: 'Save 2 changes', short: 'Save 2' }, second: { label: 'Discard' } },
  decorators: [
    (Story) => (
      <div className="w-[min(24rem,80vw)]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ActionRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Row: Story = {};

export const WithQuiet: Story = { args: { quiet: { label: 'Skip' } } };

export const Bar: Story = { args: { bar: 'float', note: '2 unsaved changes' } };

export const BarSaving: Story = {
  args: {
    bar: 'float',
    main: { label: 'Save 2 changes', isLoading: true, loadingLabel: 'Saving…' },
    second: { label: 'Discard', disabled: true },
  },
};

export const BarFailed: Story = {
  args: {
    bar: 'float',
    failed: { title: 'Couldn’t save', detail: 'No connection. Your 2 changes are kept.' },
    main: { label: 'Try again' },
  },
};

export const BarSelection: Story = {
  args: { bar: 'edge', selected: 3, onClear: fn(), main: { label: 'Approve' }, second: { label: 'Dismiss' } },
};

export const Question: Story = {
  render: () => <YesNo danger no={{ label: 'Cancel' }} yes={{ label: 'Leave' }} />,
};
