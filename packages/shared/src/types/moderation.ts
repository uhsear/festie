import type { paths } from './api.gen';

// The request and response shapes of the four moderation routes come from the OpenAPI spec (api.gen.ts), whose
// request half is derived from the Zod schemas in lib/schemas/moderation.ts. Run `npm run gen:api-types` after a change.
type Json<T> = T extends { content: { 'application/json': infer B } } ? B : never;

/** POST /moderation/reports body. */
export type ReportUserBody = Json<NonNullable<paths['/api/v1/moderation/reports']['post']['requestBody']>>;
/** POST /moderation/set-reports body. */
export type ReportSetBody = Json<NonNullable<paths['/api/v1/moderation/set-reports']['post']['requestBody']>>;
/** POST /moderation/reports response: the new or the already open report. */
export type ReportCreated = Json<paths['/api/v1/moderation/reports']['post']['responses'][201]>;
/** GET /moderation/blocks response. */
export type BlockListResponse = Json<paths['/api/v1/moderation/blocks']['get']['responses'][200]>;
/** POST /moderation/blocks and DELETE /moderation/blocks/{userId} response. */
export type BlockedFlag = Json<paths['/api/v1/moderation/blocks']['post']['responses'][200]>;

export type ReportReason = ReportUserBody['reason'];
/** The picker order. `satisfies` fails the typecheck if the server list changes and this one does not. */
export const REPORT_REASONS = ['harassment', 'inappropriate', 'spam', 'impersonation', 'safety', 'other'] as const satisfies readonly ReportReason[];

export type SetReportReason = ReportSetBody['reason'];
/** The picker order for a set report. */
export const SET_REPORT_REASONS = ['wrong_time', 'wrong_stage', 'cancelled', 'other'] as const satisfies readonly SetReportReason[];

export type ReportStatus = 'open' | 'actioned' | 'dismissed';

export const REPORT_DETAILS_MAX = 500;

export type BlockedUser = NonNullable<BlockListResponse['blocks']>[number];

/** One row of the admin report queue. It holds usernames, never email addresses. */
export interface UserReport {
  id: string;
  reporterUsername: string;
  reportedUsername: string;
  reportedUserId: string | null;
  crewId: string | null;
  crewName: string;
  reason: ReportReason | SetReportReason;
  /** Set when the report is about a set, not a member. `setLabel` is the festival and artist at report time. */
  festivalId: string | null;
  setId: string | null;
  setLabel: string;
  /** Plain text. Render it as text, never as markup. */
  details: string;
  status: ReportStatus;
  resolutionNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
}
