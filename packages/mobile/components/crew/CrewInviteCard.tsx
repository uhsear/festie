import { View, Text } from 'react-native';
import { crewCopy } from '@festie/shared/utils';
import type { Crew } from '@festie/shared/types';
import { MAX_FONT_SCALE } from '../../hooks/useTokens';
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
  return (
    <View style={styles.inviteCard}>
      <Text style={styles.inviteCardTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {crewCopy.inviteCardTitle}
      </Text>
      <Text style={styles.inviteCardBody} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {crewCopy.inviteCardBody(crew.name)}
      </Text>
      <View style={styles.forceAddRow}>
        <Button
          label="Share invite link"
          onPress={() => handleShareInvite(crew.inviteCode!, crew.name)}
          style={styles.flexButton}
        />
        <Button
          label="Show QR code"
          variant="secondary"
          onPress={() => setInviteQrOpen(true)}
          style={styles.flexButton}
        />
      </View>
    </View>
  );
}
