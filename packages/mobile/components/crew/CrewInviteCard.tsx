import { View, Text } from 'react-native';
import { crewCopy } from '@festie/shared/utils';
import type { Crew } from '@festie/shared/types';
import { MAX_FONT_SCALE, useLargeText } from '../../hooks/useTokens';
import Button from '../Button';
import type { Dispatch, SetStateAction } from 'react';
import { useStyles } from './styles';

interface CrewInviteCardProps {
  crew: Crew;
  handleShareInvite: (code: string, crewName: string) => void;
  setInviteQrOpen: Dispatch<SetStateAction<boolean>>;
}

export default function CrewInviteCard({
  crew,
  handleShareInvite,
  setInviteQrOpen,
}: CrewInviteCardProps) {
  const styles = useStyles();
  const largeText = useLargeText();
  return (
    <View style={styles.inviteCard}>
      <Text style={styles.inviteCardTitle}>{crewCopy.inviteCardTitle}</Text>
      <Text style={styles.inviteCardBody}>{crewCopy.inviteCardBody(crew.name)}</Text>
      <View style={[styles.forceAddRow, largeText && styles.buttonsStacked]}>
        <Button
          icon="share-outline"
          label="Share link"
          onPress={() => handleShareInvite(crew.inviteCode!, crew.name)}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={!largeText && styles.flexButton}
        />
        <Button
          icon="qr-code-outline"
          label="QR code"
          variant="secondary"
          onPress={() => setInviteQrOpen(true)}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={!largeText && styles.flexButton}
        />
      </View>
    </View>
  );
}
