import type { Response } from 'express';

import { ErrorCodes, sendError } from '../response.js';

/** True when the festival lookup found a row. Otherwise sends the 404 "Festival not found" and returns false, so the route returns. */
export async function festivalExistsOr404(res: Response, found: boolean | Promise<boolean>): Promise<boolean> {
  if (await found) return true;
  sendError(res, 404, 'Festival not found', ErrorCodes.NOT_FOUND);
  return false;
}
