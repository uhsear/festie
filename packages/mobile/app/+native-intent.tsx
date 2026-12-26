import { rewriteWebPathForApp } from '@festie/shared/utils';
import { leaveSheet } from '../lib/leaveSheet';

// Web-only public paths open the closest mobile screen (see rewriteWebPathForApp).
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | Promise<string> {
  const target = rewriteWebPathForApp(path) ?? path;
  // The router waits for this answer before it opens a link in the running app.
  return initial ? target : new Promise((resolve) => leaveSheet(() => resolve(target)));
}
