import { View, Text, Linking, Alert } from 'react-native';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { ACCOUNT_COPY, GUEST_LEGAL_COPY, SUPPORT_EMAIL } from '@festie/shared/constants';
import { FESTIE_ORIGIN } from '@festie/shared/utils';
import AppPressable from './AppPressable';
import { makeStyles, typeStyle } from '../hooks/useTokens';

const useStyles = makeStyles((t) => ({
  // The first word stands on the left edge; the space between two words belongs to their targets.
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: t.spacing[4],
    marginHorizontal: -t.spacing[2],
  },
  link: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: t.spacing[2],
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkText: {
    ...typeStyle('label', 400),
    color: t.colors.text.secondary,
  },
}));

/** Tell the user a link did not open and where to go instead (a silent dead tap says nothing). */
export function alertLinkFailed(url: string) {
  Alert.alert("Couldn't open the page", `Visit ${url.replace(/^https?:\/\//, '')} in your browser.`);
}

export async function openPage(path: string) {
  const url = `${FESTIE_ORIGIN}${path}`;
  try {
    await WebBrowser.openBrowserAsync(url);
  } catch (err) {
    console.warn('guest footer: in-app browser failed', err);
    Linking.openURL(url).catch((e) => {
      console.warn('guest footer: browser fallback failed', e);
      alertLinkFailed(url);
    });
  }
}

interface LegalLink {
  label: string;
  /** Spoken only: says where the link goes. */
  hint: string;
  onPress: () => void;
}

/** One line of quiet text links. */
function LegalLinks({ items, testID }: { items: LegalLink[]; testID?: string }) {
  const styles = useStyles();
  return (
    <View style={styles.row} testID={testID}>
      {items.map((item) => (
        <AppPressable
          key={item.label}
          style={styles.link}
          onPress={item.onPress}
          accessibilityRole="link"
          accessibilityLabel={item.label}
          accessibilityHint={item.hint}
        >
          <Text style={styles.linkText}>{item.label}</Text>
        </AppPressable>
      ))}
    </View>
  );
}

/** Privacy, Terms and Help for signed-out visitors. Privacy opens the in-app policy screen. */
export default function GuestLegalFooter() {
  const router = useRouter();
  const { privacy, terms, help, termsPath, helpHref } = GUEST_LEGAL_COPY;
  const items = [
    { label: privacy, hint: 'Opens the privacy policy', onPress: () => router.push('/privacy') },
    { label: terms, hint: 'Opens the terms of service in a browser', onPress: () => void openPage(termsPath) },
    {
      label: help,
      hint: 'Opens an email to support',
      // No mail account set up: show the address instead of a dead tap (same fallback as Account).
      onPress: () =>
        Linking.openURL(helpHref).catch(() =>
          Alert.alert(ACCOUNT_COPY.contactSupport, ACCOUNT_COPY.contactSupportNoMail(SUPPORT_EMAIL)),
        ),
    },
  ];
  return <LegalLinks items={items} testID="guest-legal-footer" />;
}
