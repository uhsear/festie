/** The organizer profile: what is saved must not count as unsaved, also when the reload after the save fails. */
// @ts-expect-error -- @types/react-dom is not a mobile dependency; the calls below are typed by usage
import { createRoot } from 'react-dom/client';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MANAGE_PROFILE_COPY as COPY } from '@festie/shared/constants/manageActivityCopy';
import ManageProfileScreen from '../app/manage/profile';

const h = vi.hoisted(() => ({
  Part: ({ children }: { children?: unknown }) => children ?? null,
  dirty: false,
  fields: {} as Record<string, { value: string; onChangeText: (text: string) => void }>,
  buttons: {} as Record<string, () => void>,
  fetch: vi.fn(),
  update: vi.fn(),
}));
vi.mock('react-native', () => ({ View: h.Part, Text: h.Part, ScrollView: h.Part }));
vi.mock('expo-router', () => ({ Stack: { Screen: () => null }, useLocalSearchParams: () => ({ orgId: 'o1' }) }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock('@festie/shared/services', () => ({ mapErrorToUserMessage: () => '' }));
vi.mock('@festie/shared/services/organizer', async (original) => ({
  ...(await original<object>()),
  fetchManageOrganization: h.fetch,
  updateManageOrganization: h.update,
}));
vi.mock('@festie/shared/stores', () => ({ useUIStore: { getState: () => ({ showToast: () => {} }) } }));
vi.mock('../components/admin/useUnsavedGuard', () => ({
  useUnsavedGuard: (dirty: boolean) => {
    h.dirty = dirty;
    return { leaveDialog: null };
  },
}));
vi.mock('../components/Button', () => ({
  default: ({ label, onPress }: { label: string; onPress: () => void }) => {
    h.buttons[label] = onPress;
    return null;
  },
}));
vi.mock('../components/TextField', () => ({
  default: ({ label, value, onChangeText }: { label: string; value: string; onChangeText: (text: string) => void }) => {
    h.fields[label] = { value, onChangeText };
    return null;
  },
}));
vi.mock('../components/LoadErrorState', () => ({ default: () => null }));
vi.mock('../components/LoadingState', () => ({ default: () => null }));
vi.mock('../hooks/useAnnounce', () => ({ useAnnounceIos: () => {} }));
vi.mock('../hooks/useTokens', () => ({ makeStyles: () => () => ({}), typeStyle: () => ({}) }));

function emptyPage() {
  const nothing = () => {};
  const node = { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', addEventListener: nothing, appendChild: nothing, insertBefore: nothing, removeChild: nothing };
  const createTextNode = (text: string) => ({ ...node, nodeType: 3, nodeName: '#text', nodeValue: text });
  return { ...node, ownerDocument: { nodeType: 9, addEventListener: nothing, createTextNode } };
}
let root: { render: (node: ReactNode) => void; unmount: () => void };
const type = (label: string, text: string) => act(async () => h.fields[label]!.onChangeText(text));

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('window', { HTMLIFrameElement: class {} });
  h.fetch.mockReset().mockResolvedValueOnce({ id: 'o1', name: 'Venue', displayName: 'Old', contactEmail: null, website: null, role: 'owner', status: 'active', verified: false });
  h.update.mockReset().mockResolvedValue({});
  root = createRoot(emptyPage());
  await act(async () => root.render(<ManageProfileScreen />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

it('counts nothing as unsaved after a save whose reload failed, and compares later edits with what was saved', async () => {
  await type(COPY.displayName, ' New ');
  expect(h.dirty).toBe(true);
  h.fetch.mockRejectedValueOnce(new Error('no signal'));
  await act(async () => h.buttons[COPY.save]!());
  expect(h.update).toHaveBeenCalledTimes(1);
  expect(h.fetch).toHaveBeenCalledTimes(2);
  expect(h.fields[COPY.displayName]!.value).toBe('New');
  expect(h.dirty).toBe(false);

  await type(COPY.displayName, 'Old');
  expect(h.dirty).toBe(true);
});

it('still counts the text as unsaved when the save itself failed', async () => {
  await type(COPY.displayName, 'New');
  h.update.mockRejectedValueOnce(new Error('no signal'));
  await act(async () => h.buttons[COPY.save]!());
  expect(h.dirty).toBe(true);
});
