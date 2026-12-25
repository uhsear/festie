import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import Sheet from './Sheet';
import ActionRow from './ActionRow';
import Button from './Button';

const meta = {
  title: 'UI/Sheet',
  component: Sheet,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div style={{ minHeight: 400 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Sheet>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    open: true,
    onOpenChange: fn(),
    title: 'Join a crew',
    description: 'Enter the code a crew member shared with you.',
    children: <p className="text-sm text-text-secondary">Codes are six characters long.</p>,
  },
};

export const NonModal: Story = {
  args: {
    open: true,
    onOpenChange: fn(),
    modal: false,
    title: 'Pending sync',
    description: 'Changes made offline are waiting to upload.',
    children: <p className="text-sm text-text-secondary">2 changes queued.</p>,
  },
};

const withRow = {
  open: true,
  onOpenChange: fn(),
  title: 'Share your picks',
  children: <p className="text-sm text-text-secondary">Anyone with the link can see your picks.</p>,
  footer: <ActionRow main={{ label: 'Share link' }} second={{ label: 'Copy link' }} />,
};

export const LastRow: Story = { args: withRow };

/** A phone of 320px. It is under 680px high, so the second button stands above the main one. */
export const LastRow320: Story = { args: withRow, globals: { viewport: { value: 'mobile1' } } };

/** 320px with text at 140 %. Not in the docs page, where the text size would reach every story. */
export const LastRowLargeText: Story = {
  args: withRow,
  tags: ['!autodocs'],
  globals: { viewport: { value: 'mobile1' } },
  decorators: [
    (Story) => (
      <>
        <style>{':root { font-size: 140%; }'}</style>
        <Story />
      </>
    ),
  ],
};

export const Interactive: Story = {
  args: { open: false, onOpenChange: fn(), title: 'Interactive', children: null },
  render: () => {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Button variant="primary" onClick={() => setOpen(true)}>
          Open sheet
        </Button>
        <Sheet open={open} onOpenChange={setOpen} title="Filters" description="Choose which sets to show.">
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Done
          </Button>
        </Sheet>
      </>
    );
  },
};
