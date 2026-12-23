import { expect, it } from 'vitest';
import { read } from './read-source';

it('a ride edit saved offline is announced as queued, never celebrated as sent', () => {
  const src = read('components/CrewRides.tsx');
  const submit = src.slice(src.indexOf('const handleSubmit'), src.indexOf('const handleSeat'));
  expect(submit).toMatch(/const saved = editingId\s*\? await updateRideOffer\([^)]*\)\s*: await createRideOffer\([^)]*\);/);
  expect(submit).toMatch(/if \(isPending\(saved\)\) AccessibilityInfo\.announceForAccessibility\(QUEUED_WRITE_MESSAGE\);\s*else haptics\.success\(\);/);
  expect(submit.match(/haptics\.success/g)).toHaveLength(1);
});
