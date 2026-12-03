// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { z } from 'zod';
import { identifier } from './primitives';

export const REPORT_REASONS = ['harassment', 'inappropriate', 'spam', 'impersonation', 'safety', 'other'] as const;

export const reportCreateSchema = z.object({
  reportedUserId: identifier,
  crewId: identifier,
  reason: z.enum(REPORT_REASONS),
  details: z.string().trim().max(500).default(''),
});

export const SET_REPORT_REASONS = ['wrong_time', 'wrong_stage', 'cancelled', 'other'] as const;

export const setReportCreateSchema = z.object({
  festivalId: identifier,
  setId: identifier,
  reason: z.enum(SET_REPORT_REASONS),
  details: z.string().trim().max(500).default(''),
});

export const blockCreateSchema = z.object({ userId: identifier });

export const blockUserParams = z.object({ userId: identifier });

export const adminReportListQuery = z.object({
  status: z.enum(['open', 'actioned', 'dismissed', 'all']).default('open'),
  cursor: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(50),
});

export const adminReportResolveSchema = z.object({
  status: z.enum(['actioned', 'dismissed']),
  note: z.string().trim().max(500).optional(),
});

export const reportIdParams = z.object({ id: identifier });
