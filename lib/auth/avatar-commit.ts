/**
 * Copyright (c) 2026 Asir Khan. All rights reserved.
 * All Rights Reserved. See the LICENSE file.
 */
/**
 * Write a processed avatar to disk and commit it to the user row (POST /account/avatar and the
 * Discord avatar import at sign-up). Returns the updated user, or null when the user is gone.
 */

import crypto from 'crypto';
import { downloadDiscordAvatar } from '../oauth/discord';

export async function commitAvatar(userId: string, processed: Buffer, deps: any) {
  const { stores, runUserTask, getUserById, writeAvatarFile, removeAvatarFile, createVersionToken } = deps;
  return runUserTask(userId, async () => {
    const currentUser = await getUserById(userId);
    if (!currentUser) return null;
    const avatarKey = currentUser.avatarKey || crypto.randomBytes(12).toString('hex');
    try {
      await writeAvatarFile(avatarKey, processed);
      const committedUser = await stores.users.update(userId, {
        avatarKey,
        avatarVersion: createVersionToken(),
        avatarUpdatedAt: new Date().toISOString(),
      });
      if (!committedUser) await removeAvatarFile(avatarKey).catch(() => {});
      return committedUser;
    } catch (err) {
      await removeAvatarFile(avatarKey).catch(() => {});
      throw new Error('Avatar write failed during upload', { cause: err });
    }
  });
}

/**
 * Import a Discord avatar for a user who just signed up. Never throws: a failed download, a
 * bad image or a write error is logged and the account simply keeps no avatar.
 */
export async function importDiscordAvatar(userId: string, avatarUrl: string, deps: any) {
  const { config, log, oauth, processAvatarUpload } = deps;
  try {
    const raw = await downloadDiscordAvatar(oauth.discordFetch, avatarUrl, config.AVATAR_MAX_UPLOAD_BYTES);
    const user = await commitAvatar(userId, await processAvatarUpload(raw), deps);
    if (user) deps.invalidateUserCache();
    return user;
  } catch (err) {
    log.warn('oauth:discord-avatar-skipped', { userId, error: (err as Error).message });
    return null;
  }
}
