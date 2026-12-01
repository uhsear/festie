/**
 * Avatar helpers — filesystem + multer upload wiring.
 *
 * Extracted from `lib/app-context/index.js` during sprint-6. The factory
 * below takes the three things avatar code needs from the surrounding
 * context (config, sendError, ErrorCodes) and returns every helper the
 * composer used to build inline. Behaviour is byte-identical.
 *
 * Why this cut is clean:
 *   - No shared closures with the rest of the context (no cache versions,
 *     no `_io`, no `state` mutation).
 *   - `AvatarPool` is instantiated here but owned by the caller in the
 *     sense that it's also returned so the composer can expose it on the
 *     context object (`avatarPool` field, consumed by close handlers).
 */
import path from 'path';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';

import { AvatarPool } from '../avatar-pool';
import { avatarStorage } from '../avatar-storage';
import type { AppConfig } from '../config';
import { ALLOWED_AVATAR_MIME_TYPES } from '../constants';
import type { sendError as sendErrorType } from '../response';

/**
 * Build avatar helpers bound to the supplied config + response helpers.
 */
export function createAvatarHelpers({ config, sendError, ErrorCodes }: {
  config: Pick<AppConfig, 'PUBLIC_DIR' | 'AVATAR_MAX_UPLOAD_BYTES'>;
  sendError: typeof sendErrorType;
  ErrorCodes: { INVALID_INPUT: string };
}) {
  function avatarDirPath() {
    return path.join(config.PUBLIC_DIR, 'uploads', 'avatars');
  }

  function ensureAvatarDir() {
    avatarStorage.ensureDir(avatarDirPath());
  }

  function getAvatarFilePath(avatarKey: unknown) {
    const normalizedKey = String(avatarKey || '').toLowerCase();
    if (!/^[a-f0-9]{24,64}$/.test(normalizedKey)) {
      throw new Error('Invalid avatar key');
    }
    return path.join(avatarDirPath(), `${normalizedKey}.webp`);
  }

  const avatarPool = new AvatarPool();
  async function processAvatarUpload(buffer: Buffer) {
    return avatarPool.process(buffer, config);
  }

  async function writeAvatarFile(avatarKey: unknown, buffer: Buffer) {
    // Ordering is observable: the directory is ensured (and swept) before the
    // key is validated, so an invalid key still has both side effects.
    ensureAvatarDir();
    const targetPath = getAvatarFilePath(avatarKey);
    await avatarStorage.writeFileAtomic(targetPath, buffer);
  }

  async function removeAvatarFile(avatarKey: unknown) {
    if (!avatarKey) return;
    const targetPath = getAvatarFilePath(avatarKey);
    await avatarStorage.removeFile(targetPath);
  }

  // Multer instance + the request-middleware wrapper that converts its
  // errors into our sendError format.
  const avatarUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: config.AVATAR_MAX_UPLOAD_BYTES,
      files: 1,
      parts: 10,
    },
    fileFilter: (_req: Request, file: Express.Multer.File, callback: multer.FileFilterCallback) => {
      if (!ALLOWED_AVATAR_MIME_TYPES.has(file.mimetype)) {
        const error: Error & { statusCode?: number } = new Error('Only JPEG, PNG, GIF, or WebP images are allowed');
        error.statusCode = 400;
        callback(error);
        return;
      }
      callback(null, true);
    },
  });

  function handleAvatarUpload(req: Request, res: Response, next: NextFunction) {
    avatarUpload.single('avatar')(req, res, (uploadError?: unknown) => {
      if (!uploadError) return next();
      const error = uploadError as Error & { statusCode?: number };
      if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
        return sendError(res, 400, `Avatar must be ${Math.floor(config.AVATAR_MAX_UPLOAD_BYTES / (1024 * 1024))}MB or smaller`, ErrorCodes.INVALID_INPUT);
      }
      if (error instanceof multer.MulterError) {
        return sendError(res, 400, 'Invalid avatar upload', ErrorCodes.INVALID_INPUT);
      }
      if (error.statusCode) {
        return sendError(res, error.statusCode, error.message, ErrorCodes.INVALID_INPUT);
      }
      return sendError(res, 400, 'Invalid avatar upload', ErrorCodes.INVALID_INPUT);
    });
  }

  // Startup housekeeping — identical to pre-extract behaviour, which ran
  // `ensureAvatarDir()` once inline near the tail of the avatar block.
  ensureAvatarDir();

  return {
    avatarPool,
    avatarDirPath,
    ensureAvatarDir,
    getAvatarFilePath,
    processAvatarUpload,
    writeAvatarFile,
    removeAvatarFile,
    handleAvatarUpload,
  };
}
