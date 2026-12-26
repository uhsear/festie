import { useState } from 'react';
import { ScrollView } from 'react-native';
import { CREW_CURRENCIES } from '@festie/shared/constants';
import { useTokens } from '../../hooks/useTokens';
import Button from '../Button';
import Row from '../Row';
import SheetShell from '../SheetShell';
import Sign from '../Sign';

/** For the owner of a crew that still counts in an old currency: move it to one of CREW_CURRENCIES. */
export default function CurrencyRow({ currency, onChange }: { currency: string; onChange: (code: string) => void }) {
  const t = useTokens();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Row
        lead={<Sign name="wallet" size={t.iconSize.md} color={t.colors.text.secondary} />}
        name="Currency"
        second="A label only. Amounts do not change"
        action={
          <Button variant="quiet" label={currency} accessibilityLabel={`Change currency, ${currency} now`} onPress={() => setOpen(true)} />
        }
      />
      <SheetShell visible={open} onClose={() => setOpen(false)} title="Currency" backdropLabel="Close">
        <ScrollView>
          {[currency, ...CREW_CURRENCIES.filter((c) => c !== currency)].map((code, i) => (
            <Row
              key={code}
              name={code}
              chosen={code === currency}
              divider={i > 0}
              onPress={() => {
                setOpen(false);
                if (code !== currency) onChange(code);
              }}
            />
          ))}
        </ScrollView>
      </SheetShell>
    </>
  );
}
