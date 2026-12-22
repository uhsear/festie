/**
 * Most routes write their audit row without awaiting it, so the row can land after the response.
 * Reads until `done` accepts the rows and fails after 5 s. It proves that rows arrived, never that
 * none will: a test that expects no row needs its own wait.
 */
import assert from 'node:assert/strict';

export async function pollAuditRows(
  read: () => Promise<{ rows: any[] }>,
  done: (rows: any[]) => boolean = (rows) => rows.length > 0,
): Promise<any[]> {
  const deadline = Date.now() + 5000;
  for (;;) {
    const { rows } = await read();
    if (done(rows)) return rows;
    if (Date.now() > deadline) assert.fail(`the expected audit rows did not arrive within 5 s; last read: ${JSON.stringify(rows)}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
