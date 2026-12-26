import { describe, it, expect } from 'vitest';
import { read } from './read-source';

// Source-level guards (mobile tests run without an RN renderer). R4-291: organizer team screen on mobile.
describe('organizer team on mobile (R4-291)', () => {
  const team = read('app/manage/team.tsx');
  const web = read('../web/src/components/manage/ManageTeam.tsx');

  it('loads the organization and shows load errors through LoadErrorState with RETRY_LABEL', () => {
    expect(team).toContain('fetchManageOrganization(orgId)');
    expect(team).toContain('<LoadErrorState');
    expect(team).toContain('label: RETRY_LABEL');
    expect(team).toContain('mapErrorToUserMessage(loadError, COPY.loadError.fallback)');
  });

  it('gates every control on owner role and never offers changes on an owner row', () => {
    expect(team).toContain('isOrgOwner(detail.role)');
    expect(team).toContain('const canManage = isOwner && detail.status === \'active\'');
    expect(team).toContain('canChangeTeamMember(canManage, m.role)');
    expect(team).toContain('canChangeTeamMember(canManage, p.role)');
    expect(team).toContain('{canManage ? (');
    expect(team).toContain('isOwner && detail.pending.length > 0');
  });

  it('asks before every removal and demotion path, through the admin ConfirmDialog', () => {
    expect(team).toContain("from '../../components/admin/ConfirmDialog'");
    expect(team).toContain('run: () => removeManageMember(orgId0, m.userId)');
    expect(team).toContain('run: () => removeManageInvitation(orgId0, p.email)');
    expect(team).toContain('destructive');
    // Removals only run from the confirm handler, never straight from a button.
    expect(team).not.toMatch(/onPress=\{\(\) =>\s*(void )?(removeManage|act\()/);
    expect(team).toContain('changeManageMemberRole(orgId0, userId, next as OrgRole)');
  });

  it('runs member changes behind the password check and maps errors', () => {
    expect(team).toContain('withReauth(run, ask, { retryWrongPassword: true })');
    expect(team).toContain('mapErrorToUserMessage(error, fail)');
  });

  it('guards the add-member draft against leaving', () => {
    expect(team).toContain("from '../../components/admin/useUnsavedGuard'");
    // After a failed reload the form and the question are gone, so Back must not be held there.
    expect(team).toContain("useUnsavedGuard(email.trim() !== '' && !!detail && !loadError)");
    expect(team).toContain('{leaveDialog}');
  });

  it('uses house components with 44pt targets and has no profile section', () => {
    expect(team).toContain("from '../../components/TextField'");
    // Button owns the target height: 48 by default, 44 for size sm.
    expect(team).toContain("from '../../components/Button'");
    expect(team).toContain('<Button label={COPY.contactFestie} variant="secondary" size="sm"');
    expect(team).not.toMatch(/AppPressable|Pressable|TouchableOpacity/);
    expect(read('components/Button.tsx')).toMatch(/sizeSm: \{[^}]*minHeight: 44/);
    expect(team).not.toContain('updateManageOrganization');
  });

  it('scrolls to each result note and speaks it, because the buttons sit far below it', () => {
    expect(team).toContain('const scrollRef = useNoticeScroll<ScrollViewInstance>(note);');
    expect(team).toMatch(/<ScrollView\s+ref=\{scrollRef\}/);
    expect(team).toContain('accessibilityRole="alert" accessibilityLiveRegion="polite"');
  });

  it('marks the own row and links a member without a display name to the account page', () => {
    expect(team).toMatch(/\{m\.userId === user\?\.id \? \(\s*<View style=\{styles\.youBadge\}>\s*<Text style=\{styles\.youBadgeText\}>\{COPY\.you\}/);
    expect(team).toContain('!user.name && detail.members.some((m) => m.userId === user.id)');
    // The own row takes a name saved in Account from the store, because the team loads only once.
    expect(team).toContain('const name = m.userId === user?.id ? user.name || m.name : m.name;');
    expect(team).toContain('const label = name ?? m.email ?? COPY.teammate;');
    expect(team).toContain('{name && m.email ?');
    expect(team).toMatch(/\{needsName \? \([\s\S]*?label=\{COPY\.addDisplayName\}[\s\S]*?params: \{ section: 'account' \}/);
    expect(read('app/settings/[section].tsx')).toContain('<AccountDisplayNameSection');
  });

  it('takes its words and rules from shared manageTeamCopy, and web uses the same file', () => {
    expect(team).toContain("from '@festie/shared/constants/manageTeamCopy'");
    expect(web).toContain("from '@festie/shared/constants/manageTeamCopy'");
    expect(team).not.toMatch(/>\s*Remove\s*</);
    expect(team).not.toContain("'Role changed.'");
    expect(team).not.toContain("'@festie/shared/constants'");
  });
});
