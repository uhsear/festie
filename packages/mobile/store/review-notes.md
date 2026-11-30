# App Review notes

Festie is a festival crew-coordination app. These notes explain the features App Review may check.

## Sign-in

- Sign in with a username and password, with Sign in with Apple, or with Sign in with Google.
- A demo account is in App Store Connect under App Review Information. It signs in with a username and password.
- Sign in with Apple and Sign in with Google are optional ways to sign in. The demo account does not use them.

## Age

- Festie is for people aged 18 or older.
- Registration asks for a date of birth and blocks anyone under 18.

## Crew location sharing

- Location sharing is off by default.
- The user turns it on for one crew at a time and picks when it stops.
- Sharing stops at the chosen time.
- Background location is used only when the user keeps sharing with the phone locked.
- To try background sharing: sign in with the demo account, open Crew, start live location, choose to keep sharing, pick an end time, then lock the phone. The blue location indicator shows while it runs.
- To stop everything at once, open More, then Privacy and sharing, then Stop all sharing.

## Live screens and widget

- Now & Next, the Home Screen widget, the Live Activity and Festival Wrap fill only during a festival. Wrap opens once a festival ends. Outside the festival dates they show an empty state, not an error.
- The widget and Live Activity show the user's current and next set from their picks. The app starts the Live Activity while a festival is on.

## SOS

- SOS alerts the user's crew only. It does not contact emergency services.
- The SOS button sends one rough position, rounded to about 11 m, to the user's crew only.
- Server code: `routes/crew-sos.ts`.

## Report and block

- The demo crew has a second member. Open Crew, then Members, then tap Report or block next to a member.
- A report goes to an admin queue, and the support inbox gets a notice with the report id and reason.
- A blocked member's picks, notes, status, location, polls, rides and packing items are hidden from the user who blocked them.
- Usernames, display names and crew names are checked against a word filter when they are set, and a name with a blocked word is rejected with a message. Other content is visible only to members of a crew the user joined by invite, and members can report or block each other as above.

## Crew costs

- Crew costs records real-world expenses. Festie processes no payments and sells no digital goods. Payment handles only name the member's own Venmo, Cash App or PayPal.

## Camera

- The camera is used only to scan a plan QR code.
- App code: `components/PlanQRScan.tsx`.

## Offline maps

- A festival can provide a downloadable offline map. Festivals without one show a pin list.

## Account deletion

- Open More, then Delete account.

## Privacy policy date

- The Privacy Policy page shows an effective date of January 10, 2027. The previous policy applies until then.

## Push notifications

- Push notifications are opt-in. The user can turn each type off in More.
