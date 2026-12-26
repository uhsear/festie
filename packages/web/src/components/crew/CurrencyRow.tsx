import { useState } from 'react';
import { Wallet } from 'lucide-react';
import { CREW_CURRENCIES } from '@festie/shared/constants';
import Button from '../ui/Button';
import Row from '../ui/Row';
import Sheet from '../ui/Sheet';

const LABEL_ONLY = 'A label only. Amounts do not change';
const currencyName = (code: string) => new Intl.DisplayNames(['en'], { type: 'currency' }).of(code) ?? code;

interface CurrencyRowProps {
  currency: string;
  /** The owner of a crew that still counts in an old currency can move it to one of CREW_CURRENCIES. */
  canChange: boolean;
  busy: boolean;
  onChange: (code: string) => void;
}

/** What the amounts of the crew are in. */
export default function CurrencyRow({ currency, canChange, busy, onChange }: CurrencyRowProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Row
        lead={<Wallet className="size-5" />}
        name="Currency"
        second={
          <>
            <span className="block">Amounts in {currency}</span>
            {canChange && <span className="block">{LABEL_ONLY}</span>}
          </>
        }
        action={
          canChange && (
            <Button variant="quiet" disabled={busy} aria-label={`Change currency, ${currency} now`} onClick={() => setOpen(true)}>
              {currency}
            </Button>
          )
        }
      />
      {canChange && (
        <Sheet open={open} onOpenChange={setOpen} title="Currency" description={`${LABEL_ONLY}.`}>
          <div>
            {[currency, ...CREW_CURRENCIES.filter((c) => c !== currency)].map((code) => (
              <Row
                key={code}
                name={currencyName(code)}
                end={code}
                chosen={code === currency}
                onPress={() => {
                  setOpen(false);
                  if (code !== currency) onChange(code);
                }}
              />
            ))}
          </div>
        </Sheet>
      )}
    </>
  );
}
