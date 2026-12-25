import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import EmptyState from './EmptyState';

const meta = {
  title: 'UI/EmptyState',
  component: EmptyState,
  tags: ['autodocs'],
  argTypes: {
    title: { control: 'text' },
    description: { control: 'text' },
  },
} satisfies Meta<typeof EmptyState>;

export default meta;
type Story = StoryObj<typeof meta>;

// -- Default (title only) --

export const Default: Story = {
  args: {
    title: 'No items found',
  },
};

// -- With Description --

export const WithDescription: Story = {
  args: {
    title: 'No festivals yet',
    description: 'Create or join a festival to get started with your crew.',
  },
};

// -- With CTA --

export const WithCTA: Story = {
  args: {
    illustration: 'crew',
    title: 'No crew members',
    description: 'Invite friends to join your festival crew.',
    cta: {
      label: 'Invite Friends',
      onClick: fn(),
    },
  },
};

// -- A search or a filter found nothing --

export const Filtered: Story = {
  args: {
    filtered: true,
    title: 'No sets match',
    description: 'Try another word, or clear the filters.',
    cta: { label: 'Clear filters', onClick: fn() },
  },
};

// -- A failed load --

export const FailedLoad: Story = {
  args: {
    illustration: 'loadError',
    title: "Couldn't load festivals",
    description: 'Check your connection and try again.',
    cta: { label: 'Try again', onClick: fn() },
  },
};

// -- A part of a page --

export const Compact: Story = {
  args: {
    compact: true,
    title: 'No polls yet',
    description: 'Ask your crew something.',
    cta: { label: 'New poll', onClick: fn() },
  },
};

// -- A page of its own --

export const Page: Story = {
  args: {
    page: true,
    illustration: 'notFound',
    title: "This link doesn't work",
    description: 'The person may have stopped sharing it.',
    cta: { label: 'Open Festie', onClick: fn() },
    help: 'Ask them to send you a new link.',
  },
};

// -- Variations --

export const CalendarEmpty: Story = {
  args: {
    illustration: 'lineup',
    title: 'No events today',
    description: 'Check back later or browse upcoming days.',
    cta: {
      label: 'Browse Schedule',
      onClick: fn(),
    },
  },
};

export const MinimalTitleOnly: Story = {
  args: {
    title: 'Nothing here',
  },
};

// -- With illustration --

export const WithIllustration: Story = {
  args: {
    illustration: 'picks',
    title: 'No picks yet',
    description: 'Browse the lineup and tap the sets you want to see.',
    cta: { label: 'Browse the lineup', onClick: fn() },
  },
};

// -- Two buttons --

export const WithTwoButtons: Story = {
  args: {
    illustration: 'crew',
    title: 'No crew yet',
    description: 'Plan with your friends. Make a crew, or join one with a code.',
    cta: { label: 'Create crew', onClick: fn() },
    secondaryCta: { label: 'Join with code', onClick: fn() },
  },
};
