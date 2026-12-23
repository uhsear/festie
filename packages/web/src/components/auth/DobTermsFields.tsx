import { AUTH_COPY } from '@festie/shared/constants';
import { localIsoDate } from '@festie/shared/utils';
import Checkbox from '../ui/Checkbox';
import Input from '../ui/Input';
import { linkClass } from './linkClass';

interface DobTermsFieldsProps {
  dobId: string;
  dateOfBirth: string;
  onDateOfBirthChange: (value: string) => void;
  tosAccepted: boolean;
  onTosChange: (checked: boolean) => void;
  errors: { dateOfBirth?: string; tosAccepted?: string };
  disabled: boolean;
}

/** Date-of-birth input and Terms checkbox shared by register and finish-signup. */
export default function DobTermsFields({
  dobId,
  dateOfBirth,
  onDateOfBirthChange,
  tosAccepted,
  onTosChange,
  errors,
  disabled,
}: DobTermsFieldsProps) {
  return (
    <>
      <div className="mb-3">
        <Input
          id={dobId}
          label={AUTH_COPY.dobLabel}
          type="date"
          name="dateOfBirth"
          aria-required="true"
          max={localIsoDate()}
          keepHelper
          helperText={AUTH_COPY.dobHint}
          value={dateOfBirth}
          onChange={(e) => onDateOfBirthChange(e.target.value)}
          readOnly={disabled}
          error={errors.dateOfBirth}
        />
      </div>

      <Checkbox
        id="authTos"
        className="my-2.5 text-[length:var(--font-size-14)] text-[var(--color-text-secondary)]"
        checked={tosAccepted}
        onChange={(e) => onTosChange(e.target.checked)}
        disabled={disabled}
        aria-invalid={Boolean(errors.tosAccepted)}
        aria-describedby={errors.tosAccepted ? 'authTos-error' : undefined}
        label={
          <>
            {AUTH_COPY.tosAgreePrefix}{' '}
            <a href="/terms.html" target="_blank" rel="noopener noreferrer" className={linkClass}>
              {AUTH_COPY.tosTerms}
              <span className="sr-only">{AUTH_COPY.opensInNewTab}</span>
            </a>{' '}
            {AUTH_COPY.tosAnd}{' '}
            <a href="/privacy.html" target="_blank" rel="noopener noreferrer" className={linkClass}>
              {AUTH_COPY.tosPrivacy}
              <span className="sr-only">{AUTH_COPY.opensInNewTab}</span>
            </a>
          </>
        }
      />
      {errors.tosAccepted && (
        <p id="authTos-error" role="alert" className="text-sm text-[var(--color-text-danger)] mb-3">
          {errors.tosAccepted}
        </p>
      )}
    </>
  );
}
