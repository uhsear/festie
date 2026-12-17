// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { z } from 'zod';
import { identifier } from './primitives';

// Bot API query (routes/bot.ts). A Discord id is a snowflake: decimal digits only.
const discordId = z.string().regex(/^\d{15,25}$/, 'Invalid Discord id');

export const botPicksQuerySchema = z.object({
  // Postgres rejects NUL in text parameters, which would surface as a 500.
  festivalId: identifier.refine((v) => !v.includes('\u0000'), 'Invalid festival id'),
  discordIds: z
    .string()
    .max(200)
    .transform((v) => v.split(','))
    .pipe(z.array(discordId).min(2).max(5))
    .refine((ids) => new Set(ids).size === ids.length, 'Duplicate Discord ids'),
  // Required since the owner decision of 2026-12-16: only callers who linked Discord may run /clash.
  callerDiscordId: discordId,
});
