import { useRef, type ReactNode } from 'react';
import {
  View,
  Text,
  ScrollView,
  Linking,
  Alert,
  AccessibilityInfo,
  findNodeHandle,
  type HostInstance,
  type ScrollViewInstance,
} from 'react-native';
import { useRouter } from 'expo-router';
import AppPressable from '../components/AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { ACCOUNT_COPY, GUEST_LEGAL_COPY } from '@festie/shared/constants';
import { FESTIE_ORIGIN } from '@festie/shared/utils';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useListBottomInset } from '../hooks/useListBottomInset';
import { alertLinkFailed, openPage } from '../components/GuestLegalFooter';
import ScreenHeader from '../components/ScreenHeader';

/**
 * Privacy Policy screen — a self-contained native mirror of the canonical
 * static document served on web at /privacy.html.
 *
 * Checked against the code and the applicable rules in an AI-assisted review
 * on November 3, 2026. No attorney has reviewed it.
 *
 * The web policy remains the single source of truth; this screen reproduces
 * its text word for word (effective January 16, 2027) as a typed data array so it
 * renders like the rest of the app and works offline. Emails open the mail
 * client and the Terms reference opens the web Terms of Service in an in-app
 * browser sheet.
 */

const EFFECTIVE_DATE = 'January 16, 2027';
const PREVIOUS_POLICY_PATH = '/privacy-previous.html';
const OPERATOR_NAME = 'Asir Khan';
const CONTACT_EMAIL = 'privacy@festie.us';
const SERVICE_URL = FESTIE_ORIGIN;
const DELETE_ACCOUNT_PATH = '/delete-account';
const ACCOUNT_PATH = '/account';

const openEmail = (address: string = CONTACT_EMAIL) => {
  Linking.openURL(`mailto:${address}`).catch(() =>
    Alert.alert(ACCOUNT_COPY.contactSupport, ACCOUNT_COPY.contactSupportNoMail(address)),
  );
};

const openExternal = (url: string) => {
  const own = /^https:\/\/festie\.us(\/.*)?$/.exec(url);
  if (own) {
    void openPage(own[1] ?? '/');
    return;
  }
  Linking.openURL(url).catch((err) => {
    console.warn('privacy: open link failed', err);
    alertLinkFailed(url);
  });
};

// https URLs and festie.us addresses; trailing sentence punctuation is not part of the link.
const LINK_RUN = /https:\/\/[^\s)]*[^\s).,;]|[\w.+-]+@festie\.us/g;

/** Renders text with every https URL and festie.us email as a tappable link run. */
function LinkedText({ text }: { text: string }) {
  const styles = useStyles();
  const parts: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(LINK_RUN)) {
    const start = m.index ?? 0;
    if (start > last) parts.push(text.slice(last, start));
    const label = m[0];
    const isEmail = !label.startsWith('https://');
    parts.push(
      <Text
        key={start}
        style={styles.inlineLink}
        accessibilityRole="link"
        onPress={() => (isEmail ? openEmail(label) : openExternal(label))}
      >
        {label}
      </Text>,
    );
    last = start + label.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

const openService = () => {
  Linking.openURL(SERVICE_URL).catch((err) => {
    console.warn('privacy: open service failed', err);
    alertLinkFailed(SERVICE_URL);
  });
};

interface Subsection {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
}

interface PolicySection {
  title: string;
  body?: string[];
  bullets?: string[];
  subsections?: Subsection[];
}

const SUMMARY: string[] = [
  'Festie stores what you give it: your account, your picks and notes, your crews, and what you post to a crew.',
  'Your crews see your name, photo, picks, status and payment handles. People outside your crews see nothing, unless you turn on your public schedule page or send a picks link.',
  'Live location is off until you turn it on for one crew. We do not save it.',
  'If you turn on Share my picks in Discord, your picks can be compared in the party favors Discord server. It is off until you turn it on, and you can turn it off at any time.',
  'We do not use tracking or advertising cookies.',
  'You can download your data or delete your account in More at any time. More › Privacy and sharing shows who can see what.',
];

const SECTIONS: PolicySection[] = [
  {
    title: 'Who runs Festie',
    body: [
      'Festie is run by an individual developer, Asir Khan, in Florida, United States. In this policy, “we” and “us” mean Asir Khan. Under EU and UK data protection law, Asir Khan is the controller of your personal data.',
      'Email privacy@festie.us with any privacy question or request. Send security reports to security@festie.us. We answer privacy requests within 30 days.',
    ],
  },
  {
    title: 'What we collect',
    body: [
      'We collect what you give us, what your device sends when you use a feature, and what your crews add. We do not buy data about you from anyone.',
    ],
    subsections: [
      {
        heading: 'Your account',
        bullets: [
          'Username: You choose it when you sign up. It is how you sign in, and other people in Festie see it.',
          'Sign in with Apple or Google (optional): If you use it, we store the account ID that Apple or Google gives us, the email address it shares with us (with Apple, this can be a private relay address) and whether that address is verified. For Apple we also keep an encrypted Apple sign-in token.',
          'Sign in with Discord (optional): If you use it, we store the account ID that Discord gives us and the email address it shares with us, but only when Discord says that address is verified. We use your Discord username to suggest a Festie username when you sign up, and we copy your Discord avatar once to be your Festie photo. You can edit the suggested username before you finish signing up, and you can change the photo later. We do not store any Discord sign-in token.',
          'Password: We store only a scrypt hash of it, never the password itself.',
          'Date of birth: You give it when you sign up so we can check that you are 18 or older. We keep it with your account.',
          'Email address (required): You give it when you sign up. With Sign in with Apple, you can give a private relay address instead of your own. We use it to verify your address, reset your password, warn you when someone asks to change it, and send the notification emails you leave on.',
          'Display name and photo (optional): Your crews see them. We store your photo on our server. If Apple shares your name when you sign up, we use it as your display name. You can change it in More.',
          'Payment handles (optional): Your Venmo, Cash App and PayPal names. Members of your crews can see them so they can pay you back. Festie never sends money and never shares these names with a payment company.',
          'Terms acceptance: when you accepted the Terms of Service, and which version.',
        ],
      },
      {
        heading: 'Festival and crew data',
        bullets: [
          'Picks and notes: the sets you pick, how much you want to see each one, and your notes.',
          'Ratings: the ratings and notes you give sets.',
          'Caught sets and followed festivals: the sets you mark as seen, and the festivals you follow for lineup and set-time news.',
          'Crews: the crews you create or join, and your role in each.',
          'Crew plans: which days you are coming, the meeting points you say you will be at, and the rides you join.',
          'What you post to a crew: statuses, expenses and payment reminders, polls and votes, packing items, rides and meeting points. Your crew sees them, and the crew activity feed records them.',
          'Blocks and reports: the members you block, and each report you send about a member: the member, the crew, the reason and what you wrote.',
          'Sharing settings: whether your public schedule page is on, the picks links you create, and, if you linked Discord, whether Share my picks in Discord is on. While it is on, we also store when you turned it on and the version of the consent text you saw.',
          'Calendar links: if you add a festival to your calendar, the private feed link for it.',
        ],
      },
      {
        heading: 'Location',
        bullets: [
          'Location (optional): (1) Status location: when you use your location for the ETA in a crew status, the status keeps where you were. Your crew sees it until a later status replaces it with a newer position, or until you use Stop all sharing in More. (2) Meeting points: the place of a meeting point you create. (3) Live location: when you turn it on for a crew, that crew sees where you are until the time you pick. With each position the app sends its accuracy, direction and speed, and your battery level if you turn on Show my battery level. If your battery runs low while you share, your crew feed notes it once. We do not save live location. The server holds your latest position for about two minutes so crewmates who open the app can see you.',
          'SOS: When you send an SOS, it can include one rough position, rounded to about 11 metres. Your crew sees it in the SOS alert and in the crew activity. We keep it with the crew activity until the crew or your account is deleted.',
          'Check-in timer: If you set a check-in timer for your crew, our server runs the timer and can keep one rough position, rounded to about 11 metres. If you do not check in by then, your crew gets an alert. We delete the timer and the position one hour after the timer ends.',
          'When we ask: The app asks for your location while it is open, and only when you use one of these features. If you choose to keep sharing live location while your phone is locked, the app asks for background location and sends your position to that crew until the time you picked. Then it stops on its own. The app never tracks you in the background in any other case.',
          'Camera: The app uses the camera only to scan a plan QR code. The picture stays on your phone.',
        ],
      },
      {
        heading: 'Notifications and email',
        bullets: [
          'Device Tokens: the push address that your phone or browser gives us, so we can send you notifications. We delete a push address after 60 days without use.',
          'Notification history: the title and text of notifications we send you, so you can read them later in the app.',
          'Notification settings: which kinds of notification you want, your quiet hours and your time zone.',
        ],
      },
      {
        heading: 'Technical data',
        bullets: [
          'Security log: We record every request that changes data in Festie (a POST, PUT, PATCH or DELETE request), including sign-ins, sign-outs and account changes. Each record holds your user ID, the action, what it applied to, your IP address and the user agent text your device sends. We use it to find and stop attacks and abuse. We keep these records for up to 90 days.',
          'IP address: We also use it to limit how fast requests can arrive and to block abuse. These counters are short-lived.',
          'Sign-in sessions: a session token, when the session started and when it was last used, and a device name worked out from your browser or app, so you can tell your sessions apart. We store only a hash of each token.',
          'Error reports: When Festie hits an error, Sentry receives the error details, timings of a small sample of screens and requests, and the app or browser version. Reports from the app also carry your device model, your OS version and a random install ID that Sentry creates. Reports from our server also carry your user ID, but never your cookies or sign-in token.',
          'Usage counts: The website reports page-speed measurements. It also counts when the install prompt is shown, accepted or dismissed, with the user-agent text that your browser sends. None of this is linked to your account. We delete the install-prompt counts after 90 days.',
          'Sign-up source: Links that Festie\'s share buttons create carry a source tag in the address, such as share-festival, share-wrap, share-picks or crew-invite. If you sign up from a link with a source tag, we add one to a daily count for that tag. The count holds nothing about you.',
        ],
      },
      {
        heading: 'If you work with a festival organizer account',
        bullets: [
          'Organization details: the organization\'s name, contact email and the festivals it runs.',
          'Team members: which Festie accounts belong to the organization, their role, and a log of what each member changed. Other members of the same organization see your display name in that log.',
          'Invitations: the email address of someone invited to join the organization, even if they do not have a Festie account yet. The invitation expires after 90 days, and we delete it 120 days after we sent it. We also delete it when the invitation is accepted or cancelled.',
          'Uploads: files the organization uploads, such as site maps.',
        ],
      },
    ],
  },
  {
    title: 'How we use your data and why',
    body: [
      'We use your data only to run Festie, keep it safe and follow the law. We never use it for advertising or profiling. Under EU and UK law, each use has one of these legal bases.',
    ],
    subsections: [
      {
        heading: 'To provide Festie (contract)',
        paragraphs: [
          'We need your account, picks, crews and what you post to a crew to give you the service you signed up for. We need your date of birth to check that you can use Festie.',
        ],
      },
      {
        heading: 'With your permission (consent)',
        paragraphs: [
          'We send push notifications, use your location, turn on your public schedule page and share your picks in Discord only after you choose to. You can take back your consent at any time in More or in your device settings. This does not affect what we did before.',
        ],
      },
      {
        heading: 'To keep Festie safe and working (legitimate interests)',
        paragraphs: [
          'We keep the security log, error reports and usage counts to protect accounts, stop abuse and fix problems. We send notification emails about festivals and crews you are in, and you can turn them off at any time.',
          'We keep the full IP address in the security log because a shortened address would make attacks much harder to trace. We keep it for up to 90 days. We may share it with the police when the law requires it.',
        ],
      },
      {
        heading: 'To follow the law (legal obligation)',
        paragraphs: [
          'We keep or disclose data when the law requires it, for example to answer a valid court order.',
        ],
      },
    ],
  },
  {
    title: 'Who can see your data',
    subsections: [
      {
        heading: 'People and companies',
        bullets: [
          'Your crews: Members of a crew see your name, photo, picks, status, payment handles and what you post to that crew. Live location and status location go only to the crew you share them with.',
          'Anyone with a link: If you turn on your public schedule page, anyone with its link can see your picks. It is off by default. A picks link you send works the same way for one festival, until you reset your links in More › Privacy and sharing. These pages tell search engines not to list them.',
          "Members of the party favors Discord server: Only if you linked Discord and turned on Share my picks in Discord. Anyone in the party favors Discord server who linked Discord in Festie and turned on Share my picks in Discord can post a comparison of your festival picks in the channel with /clash. Everyone in the server can see a comparison. People you blocked in Festie can't run /clash with you, but they can still read comparisons others post. A comparison shows which sets you picked. One that was already posted stays visible until our bot deletes it, 30 days after the festival ends. If the bot cannot reach it, for example because it lost access to the channel or the thread was archived, we remove it by hand. Turning off the setting, or unlinking Discord, stops new comparisons at once. Linking Discord alone shows less: members of the server can see a festie role on your Discord profile, and /clash can only say that you can't be compared right now.",
          'Festival organizers: A verified organizer sees counts for its own festival, such as how many people picked a set or set a reminder. It never sees names or who picked what. We show counts only when at least 20 people joined the festival, and we hide any count below 5. Announcements from an organizer reach people who follow or joined its festival, under the "Schedule changes" notification switch.',
          'Our service providers: the companies in the next section, only to run Festie for us.',
          'Festie support: If you report a member, we read the report, the reason, what you wrote and both usernames. The member you report is not told who reported them.',
          'Members you block: You stop seeing their picks, notes, status, location, polls, rides, packing items and crew activity, and stop getting notifications they cause. You still see their SOS alerts, meeting points and shared expenses. They stop getting your live location, your status and your SOS alerts. They can still see your picks and your other crew posts.',
          'Police and courts: only when the law requires it.',
          'A new owner: If Festie is sold or merged, your data passes to the new owner under this policy, and we tell you first.',
        ],
      },
      {
        heading: 'Nobody else',
        paragraphs: [
          'We do not sell your personal information. We do not share it for cross-context behavioral advertising.',
        ],
      },
    ],
  },
  {
    title: 'Service providers',
    body: [
      'These companies process data for us. Each one gets only what it needs to do its job.',
    ],
    subsections: [
      {
        heading: 'Cloudflare',
        bullets: [
          'Purpose: Carries all traffic to and from Festie and protects it from attacks.',
          'Data processed: IP addresses and request details.',
          'Privacy policy: https://www.cloudflare.com/privacy/',
        ],
      },
      {
        heading: 'Firebase Cloud Messaging (Google)',
        bullets: [
          'Purpose: Delivers push notifications to Android phones and web browsers.',
          'Data processed: Device tokens and the notification content.',
          'Privacy policy: https://firebase.google.com/support/privacy',
        ],
      },
      {
        heading: 'Apple Push Notification service',
        bullets: [
          'Purpose: Delivers push notifications to iPhones. Our server connects to Apple directly.',
          'Data processed: The iPhone device token and the notification content.',
          'Privacy policy: https://www.apple.com/legal/privacy/',
        ],
      },
      {
        heading: 'Browser push services',
        bullets: [
          'Purpose: Delivers notifications to web browsers that do not use Firebase, such as Firefox and Safari. Our server sends each notification to the push service of your browser maker.',
          'Data processed: The browser push address and the notification content, encrypted so the push service cannot read it.',
          'Privacy policy: the privacy policy of your browser maker.',
        ],
      },
      {
        heading: 'Sign in with Apple and Google',
        bullets: [
          'Purpose: Lets you sign in with your Apple or Google account, if you choose to.',
          'Data processed: Apple or Google confirms who you are and sends us your account ID and email address. We send them nothing else about you.',
          'Privacy policy: https://www.apple.com/legal/privacy/ and https://policies.google.com/privacy',
        ],
      },
      {
        heading: 'Discord',
        bullets: [
          "Purpose: Lets you sign in with your Discord account, if you choose to. Discord also hosts the party favors server, where Festie's bot posts a picks comparison when someone asks for one and you allow it.",
          'Data processed: Discord confirms who you are and sends us your account ID, username, avatar and email address. We keep the email only if Discord says it is verified. When you sign in, we send Discord nothing else about you. If you turn on Share my picks in Discord, a comparison that includes your picks is posted in the party favors server, so Discord receives it. When you link Discord, our bot also gives you the festie role in the party favors server, so Discord receives the fact that you linked.',
          'Privacy policy: https://discord.com/privacy',
        ],
      },
      {
        heading: 'Sentry (Functional Software, Inc.)',
        bullets: [
          'Purpose: Error reports, so we can find and fix crashes.',
          'Data processed: Error details, performance timings, app or browser version, device model, OS version and a random install ID, and on server errors your user ID.',
          'Privacy policy: https://sentry.io/privacy/',
        ],
      },
      {
        heading: 'Resend',
        bullets: [
          'Purpose: Sends our emails.',
          'Data processed: Your email address, your username and the content of the email.',
          'Privacy policy: https://resend.com/legal/privacy-policy',
        ],
      },
      {
        heading: 'GitHub (Microsoft)',
        bullets: [
          'Purpose: Stores encrypted copies of our database off site.',
          'Data processed: Encrypted backup files only. We encrypt each backup before it leaves our server, so GitHub cannot read it. We keep a limited number of recent backups.',
          'Privacy policy: https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement',
        ],
      },
      {
        heading: 'Spotify',
        bullets: [
          'Purpose: We look up artist names, photos and genres for festival lineups.',
          'Data processed: Artist names only. No information about you is sent to Spotify.',
          'Privacy policy: https://www.spotify.com/legal/privacy-policy/',
        ],
      },
      {
        heading: 'Services your device contacts directly',
        paragraphs: [
          'Some parts of Festie load straight from other services. Those services see your IP address and what your device asks for.',
        ],
        bullets: [
          'OpenFreeMap: the map tiles on festival and crew maps.',
          'Expo: the app downloads its updates from Expo, and Expo receives a random install ID.',
          "Google and Apple: when the website shows its sign-in buttons, your browser loads Google's and Apple's sign-in scripts. Their own privacy policies apply.",
          "Discord: Sign in with Discord sends you to Discord's own page to approve the sign-in. Discord's own privacy policy applies there.",
          "Spotify: artist photos, and the Spotify player when you open it on a set. The player is Spotify's own page and may set Spotify cookies. Spotify's own privacy policy applies to the player.",
        ],
      },
      {
        heading: 'Services that get no data about you',
        paragraphs: [
          "Our server looks up festival venues with OpenStreetMap Nominatim and festival weather with Open-Meteo. It sends them only the festival's place, never anything about you.",
        ],
      },
    ],
  },
  {
    title: 'Email',
    body: [
      'We send these kinds of email, to the address on your account.',
    ],
    bullets: [
      'Account email: verifying your address, resetting your password, and security alerts when someone asks to change your email and when it changes. These are needed to run your account.',
      'Notification email: your festival wrap-up is ready, a festival lineup, its days or its set times are out, or a crew you were in formed again. Each one names the setting that controls it and links to where you turn it off.',
      'Policy notice: when we change this policy or the Terms, we email every account. It is a legal notice, so the notification settings do not turn it off.',
      'Organizer email: if you work with a festival organizer account, we email you when an organization adds you, when we publish a festival you asked us to review or ask for changes to it, and when we pause an organization or make it active again.',
      'No advertising: We do not send advertising email, and we never give your address to anyone to market to you.',
    ],
  },
  {
    title: 'Cookies, device storage and tracking',
    subsections: [
      {
        heading: 'What we store',
        paragraphs: [
          "The website uses one HTTP-only cookie to keep you signed in. While you sign in with or link Discord on the website, it also sets a second HTTP-only cookie. It lasts up to 10 minutes, it is sent only to the Discord sign-in address, and it ties the sign-in you started to your browser. We remove it when the sign-in ends. The app keeps its sign-in token in your phone's secure storage. Both keep your settings and a copy of your festival data on your device, so Festie works offline.",
        ],
      },
      {
        heading: 'No tracking',
        paragraphs: [
          'We do not use tracking or advertising cookies. We do not track you across other apps or websites, and we do not use advertising IDs.',
        ],
      },
      {
        heading: 'Do Not Track and Global Privacy Control',
        paragraphs: [
          'We do not track you or sell your data, so these browser signals have nothing to turn off. Festie treats every visitor as if the signal were on.',
        ],
      },
      {
        heading: 'No cookie banner',
        paragraphs: [
          'The sign-in cookies are strictly necessary to run the service, so the website does not need a cookie banner.',
        ],
      },
    ],
  },
  {
    title: 'How long we keep data',
    bullets: [
      'Your account and what you post: until you delete your account, plus the 30-day grace period below.',
      'Live location: about two minutes on the server, and never in our database.',
      'SOS position: with the crew activity, until the crew or your account is deleted.',
      'Discord link and sharing setting: until you unlink Discord or delete your account. Turning off Share my picks in Discord, or unlinking Discord, stops the sharing at once. The time you turned sharing on and the consent text version are kept only while sharing is on. We delete them when you turn sharing off, unlink Discord or delete your account.',
      'Picks comparisons in Discord: our bot deletes each public comparison 30 days after the festival ends. If the bot cannot reach one, we remove it by hand.',
      'Reports: 12 months after you send them, even if either account is deleted.',
      'Blocks: until you unblock the member or delete your account.',
      'Security log: up to 90 days.',
      'Sign-in sessions: A session ends 30 days after you sign in. The app renews its session while you use it.',
      'Notification history: 90 days. The inbox shows the newest 50. We keep a record that a news alert was sent for up to a year, so you do not get it twice.',
      'Install-prompt counts: 90 days.',
      'Backups: up to 13 weeks. Data you delete leaves the backups when the last backup that holds it is deleted, within 13 weeks. Copies that leave our server are encrypted first.',
    ],
    subsections: [
      {
        heading: 'When you delete your account',
        paragraphs: [
          'In More, choose Delete account and confirm with your password, or by signing in again if you use Apple, Google or Discord. You are signed out everywhere, your devices stop getting notifications and your festival plans are hidden from others at once. Your picks stop being shared in Discord at once.',
          "If you sign in again within 30 days, your account comes back. After 30 days we delete your account and its data for good. A crew you created passes to its longest-standing member, or is deleted if you were the only member. Expenses you paid or shared stay in that crew's records, without your name.",
        ],
      },
    ],
  },
  {
    title: 'Your rights and choices',
    body: [
      'Everyone gets these rights, wherever you live. Most of them work in the app, without emailing us.',
    ],
    subsections: [
      {
        heading: 'Right of access',
        paragraphs: [
          'In More › Offline and data, choose Download my data. You get a JSON file with your account, linked sign-ins, your Discord sharing setting (with the time you turned it on and the consent text version), picks and notes, caught sets, followed festivals, crews, crew days, ratings, expenses and payment reminders, polls and votes, packing items, rides, meeting points, crew activity, crew statuses (with any status location), calendar links, devices, sessions and notification settings. You can download it once a day.',
        ],
      },
      {
        heading: 'Right of rectification',
        paragraphs: [
          'You can change your display name, photo, email and payment handles in More at any time. Your username cannot be changed.',
        ],
      },
      {
        heading: 'Right to erasure',
        paragraphs: [
          'Delete your account in the app or at https://festie.us/account. The section above says what happens next. If you cannot sign in, email privacy@festie.us.',
        ],
      },
      {
        heading: 'Right to data portability',
        paragraphs: [
          'The file from Download my data is JSON, a common machine-readable format, so you can keep it or move it to another service. The file also lists the members you blocked and the reports you sent.',
        ],
      },
      {
        heading: 'Control what you share',
        paragraphs: [
          'Turn off notification types, set quiet hours, stop live location, turn off your public schedule page, turn off Share my picks in Discord, or use Stop all sharing in More › Privacy and sharing. Stop all sharing also turns off Share my picks in Discord. You can unlink Discord if you have another way to sign in. Festie keeps no Discord token and cancels its Discord access right after each sign-in. If Festie still shows under Authorized Apps in your Discord settings, you can remove it there. You can also turn off location, notifications and photo access for Festie in your device settings.',
        ],
      },
      {
        heading: 'Right to object and to restrict processing',
        paragraphs: [
          'You can object to a use based on our legitimate interests, or ask us to limit how we use your data. Email privacy@festie.us. We stop unless we have strong legitimate grounds or need the data for a legal claim.',
        ],
      },
      {
        heading: 'How we handle requests',
        paragraphs: [
          'We answer within 30 days. Before we act on an emailed request, we check that it comes from the account owner, usually from the email address on the account. Someone you authorise can ask for you, with your signed permission. Using a right never costs you anything, and we never treat you differently for it.',
        ],
      },
      {
        heading: 'Appeals',
        paragraphs: [
          'If we turn down a request, reply to our answer to appeal. We decide an appeal within 45 days and explain the result. If you still disagree, you can contact your state attorney general or your data protection authority.',
        ],
      },
    ],
  },
  {
    title: 'EU and UK users',
    bullets: [
      'Your rights: Under the GDPR and the UK GDPR you can ask for access, rectification, erasure, restriction and data portability, object to processing, and take back your consent at any time. The section above says how.',
      'Automated decisions: We make no decisions about you by automated means that have legal or similarly significant effects.',
      "Complaints: You can complain to the data protection authority where you live or work. In the UK, that is the Information Commissioner's Office (https://ico.org.uk). We would like the chance to help first at privacy@festie.us.",
      "International transfers: Festie's server is in the United States, and most of our providers process data there. For data from the EU or UK, we rely on the Standard Contractual Clauses (with the UK addendum) in our providers' data processing terms, or on the EU-US Data Privacy Framework where a provider is certified.",
      'What you must give: A username, a password, an email address and your date of birth are needed to create an account. Everything else is optional.',
    ],
  },
  {
    title: 'US state privacy rights',
    body: [
      "This section covers the California Consumer Privacy Act, as amended by the California Privacy Rights Act, and similar laws in Virginia, Colorado, Connecticut, Utah, Texas, Oregon and other states. We give these rights to everyone, even where a law does not apply to a service of Festie's size.",
    ],
    subsections: [
      {
        heading: 'Categories we collect',
        bullets: [
          'Identifiers: username, email address, Apple, Google or Discord account ID, IP address and device tokens.',
          'Customer records: display name, photo and payment handles.',
          'Age: date of birth.',
          'Internet activity: the security log, error reports and sign-in sessions.',
          'Precise geolocation: status location, meeting points, live location and SOS position, only when you choose to share them.',
          'Content you create: picks, notes, ratings and what you post to a crew.',
          'Inferences: none. We build no profile of you.',
        ],
      },
      {
        heading: 'Sources and purposes',
        paragraphs: [
          'We get this data from you, from your device when you use a feature, and from your crew members, for example when they split an expense with you. We use it to run Festie, keep it secure, fix problems and follow the law.',
        ],
      },
      {
        heading: 'Disclosures',
        paragraphs: [
          'We disclose personal information for business purposes only to the service providers listed above, under terms that limit their use of it. If you turn on Share my picks in Discord, your picks are shown in the party favors Discord server as described under Who can see your data.',
        ],
      },
      {
        heading: 'No sale or sharing',
        paragraphs: [
          'We do not sell personal information, and we do not share it for cross-context behavioral advertising. We have not done either in the past 12 months. We have no actual knowledge of selling or sharing the data of anyone under 16.',
        ],
      },
      {
        heading: 'Sensitive personal information',
        paragraphs: [
          'Precise geolocation and your sign-in details count as sensitive. We use them only to provide Festie, and we use precise geolocation only after you choose to share it. We do not use sensitive data to infer anything about you, and we never sell it.',
        ],
      },
      {
        heading: 'Your rights under these laws',
        paragraphs: [
          'You can ask to know what we collect and why, get a copy, delete it, correct it, and opt out of sale, sharing, targeted advertising and profiling. We do none of those last four, so there is nothing to opt out of. We will not discriminate against you for using any right. Use Download my data and Delete account in the app, or email privacy@festie.us.',
        ],
      },
    ],
  },
  {
    title: 'Age requirement and children',
    body: [
      'You must be 18 or older to use Festie. We check your date of birth when you sign up and do not create an account for anyone under 18.',
      'Festie is not directed to children under 13, and we do not knowingly collect data from them.',
      'If we learn that an account belongs to someone under 18, we close the account and delete its data. If you think a child is using Festie, email privacy@festie.us.',
    ],
  },
  {
    title: 'Security',
    bullets: [
      'Encryption: All traffic to and from Festie uses HTTPS. Backups are encrypted before they leave our server.',
      'Passwords and tokens: We store passwords only as scrypt hashes, and sign-in tokens only as SHA-256 hashes.',
      'Protection: Requests are rate limited, all input is checked, and the website uses a strict Content Security Policy.',
      'Breaches: No system is perfectly secure. If a breach puts your data at risk, we will tell you and the authorities as the law requires. Florida law gives us at most 30 days to do so.',
    ],
  },
  {
    title: 'App stores',
    body: [
      "Festie's App Store and Google Play listings link to this policy. You can delete your account inside the app (More, then Delete account) or on the web at https://festie.us/account.",
    ],
  },
  {
    title: 'Changes to this policy',
    body: [
      'The effective date at the top shows when this policy last changed. Before a change that affects how we use your data takes effect, we tell you in the app or by email. If a change needs your consent, we ask for it first.',
    ],
    subsections: [
      {
        heading: 'Version history',
        paragraphs: [
          'January 16, 2027: added Sign in with Discord and the Share my picks in Discord setting. The setting is off until you turn it on. It is a new use of your picks, and it needs your consent: people in the party favors Discord server can compare them. The Discord parts of this policy apply from the day Sign in with Discord becomes available, if that is earlier than January 16, 2027.',
          'January 10, 2027: added festival organizers and what they can see; corrected how long we keep notification history and backups; Spotify cookies; how to confirm deletion if you use Apple or Google. No new use of the data we already had.',
          'November 18, 2026: clarified the examples of sign-up source tags. No change in how we collect, use or share data.',
          'November 3, 2026: full rewrite of this policy.',
        ],
      },
    ],
  },
  {
    title: 'Other documents',
    body: [
      'Our Terms of Service set the rules for using Festie.',
      'To delete your account, use our account deletion page.',
    ],
  },
  {
    title: 'Contact',
    body: [
      'Email privacy@festie.us with questions or requests about this policy or your data. We answer within 30 days.',
    ],
  },
];

// Same split as web: a short label before the first colon (no sentence break before it) is emphasised.
const LEAD_IN = /^([^:.]{1,60}:)(\s[\s\S]*)$/;

// `plain` skips the lead-in split: summary bullets are whole sentences, not labelled items.
// A shortcut back to the contents helps only where the reader has scrolled far; 20 identical stops are noise.
const isLongSection = (s: PolicySection) =>
  (s.body?.length ?? 0) + (s.bullets?.length ?? 0) + (s.subsections?.length ?? 0) * 3 >= 6;

function Bullet({ text, plain = false }: { text: string; plain?: boolean }) {
  const styles = useStyles();
  const match = plain ? null : LEAD_IN.exec(text);
  return (
    <View style={styles.bulletRow}>
      <View style={styles.bulletDot} />
      <Text style={styles.bulletText} selectable>
        {match ? <Text style={styles.bulletLead}>{match[1]}</Text> : null}
        <LinkedText text={match ? (match[2] ?? '') : text} />
      </Text>
    </View>
  );
}

function ContactCard() {
  const t = useTokens();
  const styles = useStyles();
  return (
    <View style={styles.contactCard}>
      <View style={styles.contactRow}>
        <Text style={styles.contactLabel}>Run by</Text>
        <Text style={styles.contactValue}>{OPERATOR_NAME}</Text>
      </View>
      <AppPressable
        style={styles.contactRow}
        onPress={() => openEmail()}
        activeOpacity={0.7}
        accessibilityRole="link"
        accessibilityLabel={`Email ${CONTACT_EMAIL}`}
      >
        <Text style={styles.contactLabel}>Email</Text>
        <View style={styles.contactLinkRow}>
          <Ionicons name="mail-outline" size={t.iconSize.sm} color={t.colors.accent.aqua} />
          <Text style={styles.contactLink}>{CONTACT_EMAIL}</Text>
        </View>
      </AppPressable>
      <AppPressable
        style={styles.contactRow}
        onPress={openService}
        activeOpacity={0.7}
        accessibilityRole="link"
        accessibilityLabel={`Open ${SERVICE_URL}`}
      >
        <Text style={styles.contactLabel}>Service</Text>
        <View style={styles.contactLinkRow}>
          <Ionicons name="globe-outline" size={t.iconSize.sm} color={t.colors.accent.aqua} />
          <Text style={styles.contactLink}>{SERVICE_URL}</Text>
        </View>
      </AppPressable>
    </View>
  );
}

export default function PrivacyScreen() {
  const t = useTokens();
  const styles = useStyles();
  const bottomPad = useListBottomInset({ base: t.spacing[10] });
  const scrollRef = useRef<ScrollViewInstance>(null);
  // Section tops inside the scroll content, filled by onLayout, so the contents list can jump.
  const sectionTops = useRef<Record<number, number>>({});
  const headingRefs = useRef<Record<number, HostInstance | null>>({});
  const tocTop = useRef(0);
  const tocHeadingRef = useRef<HostInstance | null>(null);
  const router = useRouter();

  const backToContents = () => {
    scrollRef.current?.scrollTo({ y: tocTop.current });
    const handle = tocHeadingRef.current ? findNodeHandle(tocHeadingRef.current) : null;
    if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
  };

  // Scroll alone leaves the screen reader on the contents row; move it to the heading it jumped to.
  const jumpTo = (index: number) => {
    scrollRef.current?.scrollTo({ y: sectionTops.current[index] ?? 0 });
    const node = headingRefs.current[index];
    const handle = node ? findNodeHandle(node) : null;
    if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
  };

  return (
    <View style={styles.container}>
      <ScreenHeader
        title={ACCOUNT_COPY.privacyTitle}
        // On a small phone in large text one line would cut it.
        titleLines={2}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      />

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.scroll, { paddingBottom: bottomPad }]}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.effective}>
          This policy takes effect {EFFECTIVE_DATE}. Until then the previous policy applies.
        </Text>
        <AppPressable
          style={styles.linkRow}
          onPress={() => void openPage(PREVIOUS_POLICY_PATH)}
          activeOpacity={0.7}
          accessibilityRole="link"
          accessibilityLabel="Read the previous policy"
          accessibilityHint="Opens in a browser sheet"
        >
          <Ionicons name="time-outline" size={t.iconSize.action} color={t.colors.accent.aqua} />
          <Text style={styles.linkText}>Read the previous policy</Text>
          <Ionicons name="open-outline" size={t.iconSize.sm} color={t.colors.accent.aqua} />
        </AppPressable>
        <View style={styles.contactCard}>
          <Text style={styles.sectionTitle} accessibilityRole="header">
            In short
          </Text>
          {SUMMARY.map((line, i) => (
            <Bullet key={i} text={line} plain />
          ))}
        </View>
        <View
          style={styles.contactCard}
          onLayout={(e) => {
            tocTop.current = e.nativeEvent.layout.y;
          }}
        >
          <Text
            ref={(node) => {
              tocHeadingRef.current = node;
            }}
            style={styles.sectionTitle}
            accessibilityRole="header"
          >
            On this page
          </Text>
          {SECTIONS.map((section, index) => (
            <AppPressable
              key={section.title}
              style={styles.tocRow}
              onPress={() => jumpTo(index)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`${index + 1}. ${section.title}`}
              accessibilityHint="Jumps to this section"
            >
              <Text style={styles.linkText}>{`${index + 1}. ${section.title}`}</Text>
            </AppPressable>
          ))}
        </View>
        {SECTIONS.map((section, index) => (
          <View
            key={section.title}
            style={styles.section}
            onLayout={(e) => {
              sectionTops.current[index] = e.nativeEvent.layout.y;
            }}
          >
            <Text
              ref={(node) => {
                headingRefs.current[index] = node;
              }}
              style={styles.sectionTitle}
              accessibilityRole="header"
            >
              {`${index + 1}. ${section.title}`}
            </Text>

            {section.body?.map((paragraph, i) => (
              <Text key={i} style={styles.paragraph} selectable>
                <LinkedText text={paragraph} />
              </Text>
            ))}

            {/* The operator box mirrors the web's bordered contact box. */}
            {index === 0 ? <ContactCard /> : null}

            {section.bullets?.map((bullet, i) => (
              <Bullet key={i} text={bullet} />
            ))}

            {section.subsections?.map((sub) => (
              <View key={sub.heading} style={styles.subsection}>
                <Text style={styles.subHeading} accessibilityRole="header">{sub.heading}</Text>
                {sub.paragraphs?.map((paragraph, i) => (
                  <Text key={i} style={styles.paragraph} selectable>
                    <LinkedText text={paragraph} />
                  </Text>
                ))}
                {sub.bullets?.map((bullet, i) => (
                  <Bullet key={i} text={bullet} />
                ))}
              </View>
            ))}

            {/* Tappable Terms link for the Other documents section. */}
            {section.title === 'Other documents' ? (
              <AppPressable
                style={styles.linkRow}
                onPress={() => void openPage(GUEST_LEGAL_COPY.termsPath)}
                activeOpacity={0.7}
                accessibilityRole="link"
                accessibilityLabel="Read the Terms of Service"
                accessibilityHint="Opens in a browser sheet"
              >
                <Ionicons name="document-text-outline" size={t.iconSize.action} color={t.colors.accent.aqua} />
                <Text style={styles.linkText}>Terms of Service</Text>
                <Ionicons name="open-outline" size={t.iconSize.sm} color={t.colors.accent.aqua} />
              </AppPressable>
            ) : null}
            {section.title === 'Other documents' ? (
              <AppPressable
                style={styles.linkRow}
                onPress={() => void openPage(DELETE_ACCOUNT_PATH)}
                activeOpacity={0.7}
                accessibilityRole="link"
                accessibilityLabel="Delete your account"
                accessibilityHint="Opens in a browser sheet"
              >
                <Ionicons name="trash-outline" size={t.iconSize.action} color={t.colors.accent.aqua} />
                <Text style={styles.linkText}>Delete your account</Text>
                <Ionicons name="open-outline" size={t.iconSize.sm} color={t.colors.accent.aqua} />
              </AppPressable>
            ) : null}

            {/* Web links the account page named in the App stores text. */}
            {section.title === 'App stores' ? (
              <AppPressable
                style={styles.linkRow}
                onPress={() => void openPage(ACCOUNT_PATH)}
                activeOpacity={0.7}
                accessibilityRole="link"
                accessibilityLabel="Open festie.us/account"
                accessibilityHint="Opens in a browser sheet"
              >
                <Ionicons name="person-circle-outline" size={t.iconSize.action} color={t.colors.accent.aqua} />
                <Text style={styles.linkText}>festie.us/account</Text>
                <Ionicons name="open-outline" size={t.iconSize.sm} color={t.colors.accent.aqua} />
              </AppPressable>
            ) : null}

            {/* Contact box for the final Contact section. */}
            {section.title === 'Contact' ? <ContactCard /> : null}

            {isLongSection(section) ? (
              <AppPressable
                style={styles.linkRow}
                onPress={backToContents}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Back to contents"
              >
                <Ionicons name="arrow-up-outline" size={t.iconSize.sm} color={t.colors.accent.aqua} />
                <Text style={styles.linkText}>Back to contents</Text>
              </AppPressable>
            ) : null}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  container: {
    flex: 1,
    backgroundColor: t.colors.bg.primary,
  },
  scroll: {
    paddingTop: t.spacing[4],
    paddingHorizontal: t.spacing[4],
    gap: t.spacing[5],
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
  },
  effective: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  section: {
    gap: t.spacing[3],
  },
  sectionTitle: {
    ...typeStyle('title'),
    color: t.colors.text.primary,
  },
  subsection: {
    gap: t.spacing[2],
    paddingTop: t.spacing[1],
  },
  subHeading: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
  },
  paragraph: {
    ...typeStyle('body'),
    color: t.colors.text.secondary,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: t.spacing[3],
  },
  bulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: t.spacing[2],
    backgroundColor: t.colors.accent.aqua,
  },
  bulletText: {
    ...typeStyle('body'),
    color: t.colors.text.secondary,
    flex: 1,
  },
  inlineLink: {
    color: t.colors.accent.aqua,
    textDecorationLine: 'underline',
  },
  bulletLead: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
  },
  contactCard: {
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    padding: t.spacing[4],
    gap: t.spacing[3],
  },
  contactRow: {
    gap: t.spacing[1],
    minHeight: 44,
    justifyContent: 'center',
  },
  contactLabel: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  contactValue: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  contactLinkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  contactLink: {
    ...typeStyle('body'),
    color: t.colors.accent.aqua,
    flexShrink: 1,
  },
  tocRow: {
    minHeight: 44,
    justifyContent: 'center',
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingVertical: t.spacing[2],
    minHeight: 44,
  },
  linkText: {
    ...typeStyle('body'),
    color: t.colors.accent.aqua,
    flex: 1,
  },
}));
