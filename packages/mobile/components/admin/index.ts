/**
 * Barrel for the admin native-UI primitives. Import destructive-confirm and the
 * form fields from here so admin screens have one stable seam:
 *   import { ConfirmDialog, LabeledTextInput, ModalSelect } from '../../components/admin';
 */
export { default as ConfirmDialog } from './ConfirmDialog';
export type { ConfirmDialogProps } from './ConfirmDialog';

export { useReauthPrompt } from './ReauthDialog';

export { default as SelectionBar } from './SelectionBar';
export type { SelectionBarProps } from './SelectionBar';

export { default as UserPicker } from './UserPicker';
export type { UserPickerProps } from './UserPicker';

export {
  LabeledTextInput,
  ModalSelect,
  HexColorField,
  DateField,
  TimeField,
  STAGE_COLOR_PRESETS,
  isValidDate,
  isValidTime,
} from './AdminFields';
export type {
  LabeledTextInputProps,
  ModalSelectProps,
  SelectOption,
  HexColorFieldProps,
  DateTimeFieldProps,
} from './AdminFields';

export { default as ShiftTimesDialog } from './ShiftTimesDialog';
export type { ShiftTimesDialogProps } from './ShiftTimesDialog';
export { default as ArtistMergePanel } from './ArtistMergePanel';
export type { ArtistMergePanelProps } from './ArtistMergePanel';
export { useNoticeScroll } from './useNoticeScroll';
export { useLeaveGuard, useUnsavedGuard } from './useUnsavedGuard';
export { default as PromptDialog } from './PromptDialog';
export type { PromptDialogProps } from './PromptDialog';
export { default as FilterChip } from './FilterChip';
export type { FilterChipProps } from './FilterChip';
