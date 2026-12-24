/**
 * Copyright (c) 2026 Asir Khan. All rights reserved.
 * All Rights Reserved. See the LICENSE file.
 */
/**
 * Write a processed avatar to disk and commit it to the user row (POST /account/avatar and the
 * Discord avatar import at sign-up). Returns the updated user, or null when the user is gone.
 * Every upload gets a new key, so the current photo stays intact until the row names the new one.
 */

import crypto from 'crypto';
import { pendingAvatarKeys } from '../avatar-storage';
import { downloadDiscordAvatar } from '../oauth/discord';

export async function commitAvatar(userId: string, processed: Buffer, deps: any) {
  const { stores, log, runUserTask, getUserById, invalidateUserCache, writeAvatarFile, removeAvatarFile, createVersionToken } = deps;
  return runUserTask(userId, async () => {
    const currentUser = await getUserById(userId);
    if (!currentUser) return null;
    const avatarKey = crypto.randomBytes(12).toString('hex');
    pendingAvatarKeys.add(avatarKey);
    try {
      await writeAvatarFile(avatarKey, processed);
      const committedUser = await stores.users.update(userId, {
        avatarKey,
        avatarVersion: createVersionToken(),
        avatarUpdatedAt: new Date().toISOString(),
      });
      // Inside the task, so the next upload or removal by this user reads the new key, not a cached old one.
      if (committedUser) invalidateUserCache();
      // No row means the account was deleted meanwhile: a restore needs the old photo, and nothing names the new one.
      const unusedKey = committedUser ? currentUser.avatarKey : avatarKey;
      await removeAvatarFile(unusedKey).catch((error: Error) => {
        log.warn('unused avatar file not removed', { userId, error: error.message });
      });
      return committedUser;
    } catch (err) {
      // The database may have committed before the error, so both files stay. The orphan sweep removes the unused one.
      throw new Error('Avatar write failed during upload', { cause: err });
    } finally {
      pendingAvatarKeys.delete(avatarKey);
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
    return await commitAvatar(userId, await processAvatarUpload(raw), deps);
  } catch (err) {
    log.warn('oauth:discord-avatar-skipped', { userId, error: (err as Error).message });
    return null;
  }
}
