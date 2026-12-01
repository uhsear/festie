// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

// Lists the failing entries in node:test TAP output. Node 22 reports a failed
// suite-level before()/after() hook as `not ok` on the suite, yet prints
// `# fail 0` and exits 0, so neither the summary nor the exit code is enough.
// A failing todo test is expected and does not count.
export function failedTests(tap) {
  return tap
    .split(/\r?\n/)
    .filter((line) => /^\s*not ok \d+/.test(line) && !/(?<!\\)# TODO/.test(line))
    .map((line) => line.trim());
}
