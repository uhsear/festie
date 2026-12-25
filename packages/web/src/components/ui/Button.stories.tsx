import type { Meta, StoryObj } from '@storybook/react-vite';
import { RefreshCw, Download, Star } from 'lucide-react';
import Button from './Button';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

const meta = {
  title: 'UI/Button',
  component: Button,
  tags: ['autodocs'],
  argTypes: {
    variant: {
      control: 'select',
      options: ['primary', 'secondary', 'quiet', 'danger'],
    },
    tone: { control: 'select', options: [undefined, 'danger'] },
    size: {
      control: 'select',
      options: ['md', 'lg'],
    },
    on: { control: 'boolean' },
    floating: { control: 'boolean' },
    isLoading: { control: 'boolean' },
    fullWidth: { control: 'boolean' },
    disabled: { control: 'boolean' },
  },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

// -- Variants --

export const Primary: Story = {
  args: {
    children: 'Guide me',
    variant: 'primary',
  },
};

export const Secondary: Story = {
  args: {
    children: 'Remind me',
    variant: 'secondary',
  },
};

export const Quiet: Story = {
  args: {
    children: 'Cancel',
    variant: 'quiet',
  },
};

export const QuietDanger: Story = {
  args: {
    children: 'Leave crew',
    variant: 'quiet',
    tone: 'danger',
  },
};

export const Danger: Story = {
  args: {
    children: 'Delete',
    variant: 'danger',
  },
};

// -- Sizes --

export const Medium: Story = {
  args: {
    children: 'Medium',
    size: 'md',
  },
};

export const Large: Story = {
  args: {
    children: 'Large',
    size: 'lg',
  },
};

// -- States --

export const Chosen: Story = {
  args: {
    children: "I'll be there",
    variant: 'quiet',
    on: true,
  },
};

export const Floating: Story = {
  args: {
    children: 'Back to top',
    variant: 'quiet',
    floating: true,
  },
};

export const Disabled: Story = {
  args: {
    children: 'Disabled',
    disabled: true,
  },
};

export const Loading: Story = {
  args: {
    children: 'Saving...',
    isLoading: true,
  },
};

export const LoadingDanger: Story = {
  args: {
    children: 'Deleting...',
    variant: 'danger',
    isLoading: true,
  },
};

export const FullWidth: Story = {
  args: {
    children: 'Full Width',
    fullWidth: true,
  },
  decorators: [
    (Story) => (
      <div style={{ width: 360 }}>
        <Story />
      </div>
    ),
  ],
};

export const WithIcon: Story = {
  args: {
    children: RETRY_LABEL,
    variant: 'primary',
    icon: <RefreshCw aria-hidden="true" />,
  },
};

// -- Every kind and state, 320 px wide --

const KINDS = [
  { name: 'Primary', look: { variant: 'primary' } },
  { name: 'Secondary', look: { variant: 'secondary' } },
  { name: 'Quiet', look: { variant: 'quiet' } },
  { name: 'Leave', look: { variant: 'quiet', tone: 'danger' } },
  { name: 'Floating', look: { variant: 'quiet', floating: true } },
  { name: 'Danger', look: { variant: 'danger' } },
] as const;

function EveryKind({ theme }: { theme: 'stage' | 'daylight' }) {
  return (
    <div data-theme={theme} className="flex flex-col gap-3 bg-bg-primary p-4" style={{ width: 320 }}>
      {KINDS.map(({ name, look }) => (
        <div key={name} className="flex flex-wrap items-center gap-2">
          <Button {...look}>{name}</Button>
          <Button {...look} icon={<Download aria-hidden="true" />}>{name}</Button>
          <Button {...look} disabled>{name} off</Button>
          <Button {...look} isLoading loadingLabel="Working…">{name}</Button>
          <Button {...look} size="lg" icon={<Star aria-hidden="true" />}>{name} large</Button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="quiet" on={false}>Not going</Button>
        <Button variant="quiet" on>Going</Button>
      </div>
    </div>
  );
}

export const AllKindsStage: Story = { render: () => <EveryKind theme="stage" /> };

export const AllKindsDaylight: Story = { render: () => <EveryKind theme="daylight" /> };
