import TabsRedirect from '../components/TabsRedirect';

const HREF = { pathname: '/(tabs)', params: { scheduleView: 'timeline' } } as const;

// Deep-link shim: a shared web /timeline link should resolve on mobile instead
// of 404ing. Mobile has no standalone /timeline route — Timeline is a Schedule
// view mode, so carry that explicit request to the tab instead of letting its
// festival default overwrite the shared link. PUBLIC: not in AuthGate's
// guestBlocked.
export default function TimelineDeepLink() {
  return <TabsRedirect href={HREF} />;
}
