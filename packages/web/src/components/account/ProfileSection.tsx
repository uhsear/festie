import React, { useState } from 'react';
import { useAuthStore } from '@festie/shared/stores/authStore';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { ACCOUNT_COPY } from '@festie/shared/constants';
import { displayNameError } from '@festie/shared/utils';
import { useToast } from '../../lib/toastContext';
import Button from '../ui/Button';
import Input from '../ui/Input';
import { AtSign, User } from 'lucide-react';
import { Card } from '../ui/Card';

const DISPLAY_NAME_MAX = 50;

interface ProfileSectionProps {
  user: {
    name?: string;
    username?: string;
  };
}

export default function ProfileSection({ user }: ProfileSectionProps) {
  const { toast } = useToast();
  const updateDisplayName = useAuthStore((s) => s.updateDisplayName);
  const offlineMode = useUIStore((s) => s.offlineMode);

  // Only the user's edit is state, so a refreshed name shows through an untouched field.
  const [draft, setDraft] = useState<string | null>(null);
  const displayName = draft ?? user.name ?? '';
  const [savingDisplayName, setSavingDisplayName] = useState(false);
  // Mirrors the server's noMarkup rule so the message shows while typing, not only after a failed save.
  const markupError = displayNameError(displayName) ?? undefined;

  const handleDisplayNameChange = async (e: React.FormEvent) => {
    e.preventDefault();
    const next = displayName.trim();
    if (!next) return;

    setSavingDisplayName(true);
    try {
      await updateDisplayName(next);
      setDraft(null);
      toast(ACCOUNT_COPY.displayNameSaved, 'success');
    } catch (err) {
      toast(mapErrorToUserMessage(err, ACCOUNT_COPY.displayNameFailed), 'error');
    } finally {
      setSavingDisplayName(false);
    }
  };

  return (
    <>
      {/* Display name section */}
      <Card variant="section" className="space-y-3">
        <h3 className="text-sm font-semibold text-text-secondary flex items-center gap-2">
          <User className="w-4 h-4" aria-hidden="true" />
          {ACCOUNT_COPY.displayNameLabel}
        </h3>

        <form onSubmit={handleDisplayNameChange} className="flex items-start gap-2">
          <Input
            value={displayName}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={ACCOUNT_COPY.displayNamePlaceholder}
            aria-label={ACCOUNT_COPY.displayNameLabel}
            error={markupError}
            className="flex-1"
            autoComplete="name"
            maxLength={DISPLAY_NAME_MAX}
          />
          <Button
            type="submit"
            variant="primary"
            size="md"
            isLoading={savingDisplayName}
            disabled={offlineMode || !!markupError || !displayName.trim() || displayName.trim() === (user.name ?? '')}
            aria-describedby={offlineMode ? ACCOUNT_COPY.offlineNoteId : undefined}
            className="min-h-[44px] min-w-[44px]"
          >
            {ACCOUNT_COPY.save}
          </Button>
        </form>
        {offlineMode && <p className="text-xs text-text-muted">{ACCOUNT_COPY.offlineHint}</p>}
        <p className="text-xs text-text-muted" data-testid="display-name-count">
          {displayName.length}/{DISPLAY_NAME_MAX}
        </p>

        {/* Username is the permanent @handle — shown read-only. */}
        {user.username ? (
          <div className="flex items-center gap-2 pt-1 text-sm text-text-secondary">
            <AtSign className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">
              <span className="text-text-primary font-medium">@{user.username}</span>
              <span className="text-text-muted"> · {ACCOUNT_COPY.usernameLocked}</span>
            </span>
          </div>
        ) : null}
      </Card>
    </>
  );
}
