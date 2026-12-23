import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

// Isolate .autodev-data in a fresh temporary directory before importing stores
const originalCwd = process.cwd();
const tempWorkDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autodev-async-writer-test-'));
process.chdir(tempWorkDir);

const {
  cancelPendingLocalWrites,
  createLazyJsonSerializer,
  flushAllLocalStores,
  flushLocalStore,
  getAsyncJsonWriterStats,
  resetAsyncJsonWriterStats,
  scheduleJsonFileWrite,
} = await import('../asyncJsonStoreWriter.ts');
const {
  flushGitHubStateNow,
  scheduleGitHubStateSync,
} = await import('../githubStateStore.ts');
const {
  listFeedbackRecords,
  listProdErrorGroups,
  recordFeedbackItemsBatch,
  resetSignalsStores,
  upsertProdErrorOccurrencesBatch,
} = await import('../signalsStore.ts');
const {
  appendAuditLogsBatch,
  clearAllAuditLogs,
  listAuditLogs,
} = await import('../auditLogStore.ts');
const {
  clearAllRuns,
  getRunById,
  saveRun,
} = await import('../runStore.ts');
const {
  clearRsiHistory,
  getRsiState,
} = await import('../rsiStore.ts');
const { pullUnsyncedSignalsFromAtdV1 } = await import('../signalsService.ts');
const { syncRepoTestReportsAndFailures } = await import('../rsiService.ts');

test.after(async () => {
  await flushAllLocalStores();
  process.chdir(originalCwd);
  fs.rmSync(tempWorkDir, { recursive: true, force: true });
});

test('coalesces rapid back-to-back mutations, writes atomically via rename, and flushes cleanly', async () => {
  resetAsyncJsonWriterStats();
  const targetFile = path.join(tempWorkDir, 'unit-coalesce', 'state.json');
  let stringifyCalls = 0;

  for (let i = 1; i <= 50; i += 1) {
    const snapshot = { version: i, items: [`item-${i}`] };
    scheduleJsonFileWrite(targetFile, () => {
      stringifyCalls += 1;
      return JSON.stringify(snapshot, null, 2);
    });
  }

  // Nothing should be written synchronously yet
  assert.equal(fs.existsSync(targetFile), false);
  assert.equal(stringifyCalls, 0);

  await flushAllLocalStores();

  const stats = getAsyncJsonWriterStats();
  const fileStats = stats.byFile[path.resolve(targetFile)];
  assert.equal(fileStats.scheduledCalls, 50);
  assert.equal(fileStats.coalescedWrites, 49);
  assert.equal(fileStats.diskWritesCompleted, 1);
  assert.equal(stringifyCalls, 1);

  const diskJson = JSON.parse(fs.readFileSync(targetFile, 'utf-8'));
  assert.deepEqual(diskJson, { version: 50, items: ['item-50'] });

  // Verify no leftover .tmp files exist in target directory
  const dirEntries = fs.readdirSync(path.dirname(targetFile));
  assert.deepEqual(dirEntries, ['state.json']);
});

test('serializes overlapping writes in order so a slower write never overwrites a newer snapshot', async () => {
  const targetFile = path.join(tempWorkDir, 'unit-order', 'ordered.json');

  // Schedule initial write and let it start in-flight
  scheduleJsonFileWrite(targetFile, { step: 1 });
  await new Promise((resolve) => setImmediate(resolve));

  // Queue rapid overlapping updates while write #1 may still be in-flight
  for (let step = 2; step <= 25; step += 1) {
    scheduleJsonFileWrite(targetFile, { step });
  }

  await flushLocalStore(targetFile);

  const parsed = JSON.parse(fs.readFileSync(targetFile, 'utf-8'));
  assert.deepEqual(parsed, { step: 25 });
});

test('cancelPendingLocalWrites prevents stale queued writes from overwriting hydrated disk state', async () => {
  const targetFile = path.join(tempWorkDir, 'unit-cancel', 'hydrated.json');
  fs.mkdirSync(path.dirname(targetFile), { recursive: true });
  fs.writeFileSync(targetFile, JSON.stringify({ source: 'initial' }), 'utf-8');

  // Queue a stale local write
  scheduleJsonFileWrite(targetFile, { source: 'stale-local' });

  // Cancel pending local writes before hydration overwrites disk
  await cancelPendingLocalWrites([targetFile]);
  await fs.promises.writeFile(targetFile, JSON.stringify({ source: 'github-hydrated' }), 'utf-8');

  // Flush should be a no-op and must not overwrite hydrated content
  await flushAllLocalStores();

  const parsed = JSON.parse(fs.readFileSync(targetFile, 'utf-8'));
  assert.deepEqual(parsed, { source: 'github-hydrated' });
});

test('shared lazy serializer executes JSON.stringify once across local write and GitHub state sync, deferring sha256 until flush', async () => {
  const prevToken = process.env.GITHUB_TOKEN;
  const origFetch = globalThis.fetch;
  const origCreateHash = crypto.createHash;

  let sha256Calls = 0;
  (crypto as unknown as { createHash: typeof crypto.createHash }).createHash = ((
    algorithm: string,
    options?: crypto.HashOptions
  ) => {
    if (algorithm === 'sha256') sha256Calls += 1;
    return origCreateHash.call(crypto, algorithm, options);
  }) as typeof crypto.createHash;

  process.env.GITHUB_TOKEN = 'test-token-for-lazy-sync';

  // Mock GitHub Git Data API for flushGitHubStateNow
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/git/ref/heads/autodev-state')) {
      return new Response(JSON.stringify({ object: { sha: 'head-sha-1' } }), { status: 200 });
    }
    if (url.includes('/git/commits/head-sha-1')) {
      return new Response(JSON.stringify({ tree: { sha: 'tree-sha-1' } }), { status: 200 });
    }
    if (url.includes('/git/blobs')) {
      return new Response(JSON.stringify({ sha: 'blob-sha-1' }), { status: 201 });
    }
    if (url.includes('/git/trees')) {
      return new Response(JSON.stringify({ sha: 'tree-sha-2' }), { status: 201 });
    }
    if (url.includes('/git/commits')) {
      return new Response(JSON.stringify({ sha: 'commit-sha-2' }), { status: 201 });
    }
    if (url.includes('/git/refs/heads/autodev-state')) {
      return new Response(JSON.stringify({ ref: 'refs/heads/autodev-state' }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  }) as typeof fetch;

  try {
    const targetFile = path.join(tempWorkDir, 'unit-lazy', 'feedback.json');
    let serializeCount = 0;
    const baseSerialize = createLazyJsonSerializer({ records: [{ id: 'fb-1' }], batches: [] });
    const trackedSerialize = () => {
      serializeCount += 1;
      return baseSerialize();
    };

    // Call both local schedule and GitHub sync 10 times with latest serializer
    const origStringify = JSON.stringify;
    let jsonStringifyCount = 0;
    JSON.stringify = ((...args: Parameters<typeof JSON.stringify>) => {
      jsonStringifyCount += 1;
      return origStringify(...args);
    }) as typeof JSON.stringify;

    try {
      scheduleJsonFileWrite(targetFile, trackedSerialize);
      scheduleGitHubStateSync('feedback', trackedSerialize);

      // Zero synchronous JSON.stringify or sha256 during scheduling
      assert.equal(jsonStringifyCount, 0);
      assert.equal(sha256Calls, 0);

      await flushAllLocalStores();
      // Local disk write invokes serializer once -> 1 JSON.stringify, still 0 sha256
      assert.equal(jsonStringifyCount, 1);
      assert.equal(sha256Calls, 0);
    } finally {
      JSON.stringify = origStringify;
    }

    // Flushing GitHub state reuses cached JSON string and hashes once
    await flushGitHubStateNow('unit-test');
    assert.equal(serializeCount, 2); // called by local writer + github sync, memoized inside createLazyJsonSerializer
    assert.equal(sha256Calls, 1);
  } finally {
    (crypto as unknown as { createHash: typeof crypto.createHash }).createHash = origCreateHash;
    globalThis.fetch = origFetch;
    if (prevToken === undefined) {
      delete process.env.GITHUB_TOKEN;
    } else {
      process.env.GITHUB_TOKEN = prevToken;
    }
  }
});

test('100-item pullUnsyncedSignalsFromAtdV1 persists once per store, keeps event-loop stall & probe lag under 15ms', async () => {
  resetSignalsStores();
  clearAllAuditLogs();
  await flushAllLocalStores();

  // Pre-populate stores to match realistic populated-store benchmark
  const seedFeedback = Array.from({ length: 150 }, (_, idx) => ({
    content: `历史用户反馈 #${idx}：希望在列表页增加筛选与导出功能，方便日常排查。`,
    pageRoute: `/page-${idx % 10}`,
    appVersion: '1.0.0',
    categoryHint: 'feature' as const,
  }));
  const seedErrors = Array.from({ length: 80 }, (_, idx) => ({
    source: 'backend' as const,
    errorName: `SeedError${idx}`,
    message: `Seed production error message ${idx} on route /api/seed/${idx}`,
    stack: `SeedError${idx}: fail\n  at handler (src/routes/seed${idx}.ts:42:11)`,
    route: `/api/seed/${idx}`,
    environment: 'production' as const,
    httpStatus: 500,
    appVersion: '1.0.0',
  }));
  const seedLogs = Array.from({ length: 150 }, (_, idx) => ({
    category: 'planning' as const,
    action: 'user_feedback_ingested' as const,
    repoFullName: 'jiangfengwhu/atd-v1',
    detail: `Seed audit log entry #${idx}`,
  }));

  recordFeedbackItemsBatch('jiangfengwhu/atd-v1', seedFeedback);
  upsertProdErrorOccurrencesBatch('jiangfengwhu/atd-v1', seedErrors);
  appendAuditLogsBatch(seedLogs);
  await flushAllLocalStores();

  resetAsyncJsonWriterStats();

  const prevIngestToken = process.env.AUTODEV_INGEST_TOKEN;
  const prevAtdUrl = process.env.ATD_V1_APP_URL;
  const prevGhToken = process.env.GITHUB_TOKEN;
  const origFetch = globalThis.fetch;
  const origWriteFileSync = fs.writeFileSync;
  const origStringify = JSON.stringify;
  const origCreateHash = crypto.createHash;

  process.env.AUTODEV_INGEST_TOKEN = 'test-ingest-token';
  process.env.ATD_V1_APP_URL = 'https://atd-v1.example.test';
  process.env.GITHUB_TOKEN = 'test-gh-token-bench';

  const feedbackPayload = Array.from({ length: 50 }, (_, idx) => ({
    id: `ext-fb-${idx}`,
    content: `线上真实反馈 #${idx}：点击保存按钮后偶发提示超时，希望能优化响应速度。`,
    pageRoute: `/dashboard/${idx % 5}`,
    appVersion: '1.2.3',
    categoryHint: 'bug',
  }));
  const errorsPayload = Array.from({ length: 50 }, (_, idx) => ({
    id: `ext-err-${idx}`,
    source: 'frontend',
    errorName: `TypeError`,
    message: `Cannot read properties of undefined (reading 'field_${idx}')`,
    stack: `TypeError: Cannot read properties of undefined\n  at renderWidget (src/components/Widget${idx}.tsx:${10 + idx}:5)`,
    route: `/dashboard/${idx % 5}`,
    environment: 'production',
    httpStatus: 500,
    appVersion: '1.2.3',
  }));

  let syncWriteCount = 0;
  let storeStringifyCount = 0;
  let sha256Count = 0;

  // Start a local HTTP health probe server to verify concurrent HTTP responsiveness
  const healthServer = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"ok":true}');
  });
  await new Promise<void>((resolve) => healthServer.listen(0, '127.0.0.1', resolve));
  const healthPort = (healthServer.address() as { port: number }).port;
  const runHealthProbe = () =>
    new Promise<{ statusCode: number; latencyMs: number }>((resolve, reject) => {
      const start = performance.now();
      const req = http.get(`http://127.0.0.1:${healthPort}/health`, (res) => {
        res.resume();
        res.on('end', () => {
          resolve({ statusCode: res.statusCode ?? 0, latencyMs: performance.now() - start });
        });
      });
      req.on('error', reject);
    });
  // Warm up local HTTP server before measuring event-loop lag
  await runHealthProbe();

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith(`http://127.0.0.1:${healthPort}`)) {
      return origFetch(input, init);
    }
    if (url.includes('/api/signals/pull')) {
      return new Response(
        origStringify({ feedback: feedbackPayload, errors: errorsPayload }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('/api/signals/ack')) {
      return new Response('{"ok":true}', { status: 200 });
    }
    // GitHub state sync endpoints
    if (url.includes('/git/ref/heads/autodev-state')) {
      return new Response(origStringify({ object: { sha: 'head-bench-1' } }), { status: 200 });
    }
    if (url.includes('/git/commits/head-bench-1')) {
      return new Response(origStringify({ tree: { sha: 'tree-bench-1' } }), { status: 200 });
    }
    if (url.includes('/git/blobs')) {
      return new Response(origStringify({ sha: 'blob-bench-1' }), { status: 201 });
    }
    if (url.includes('/git/trees')) {
      return new Response(origStringify({ sha: 'tree-bench-2' }), { status: 201 });
    }
    if (url.includes('/git/commits')) {
      return new Response(origStringify({ sha: 'commit-bench-2' }), { status: 201 });
    }
    if (url.includes('/git/refs/heads/autodev-state')) {
      return new Response(origStringify({ ref: 'refs/heads/autodev-state' }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  }) as typeof fetch;

  (fs as unknown as { writeFileSync: typeof fs.writeFileSync }).writeFileSync = ((
    ...args: Parameters<typeof fs.writeFileSync>
  ) => {
    syncWriteCount += 1;
    return origWriteFileSync(...args);
  }) as typeof fs.writeFileSync;

  JSON.stringify = ((value: unknown, replacer?: unknown, space?: unknown) => {
    // Count pretty-printed store snapshot serializations (space === 2)
    if (space === 2) {
      storeStringifyCount += 1;
    }
    return origStringify(value, replacer as never, space as never);
  }) as typeof JSON.stringify;

  (crypto as unknown as { createHash: typeof crypto.createHash }).createHash = ((
    algorithm: string,
    options?: crypto.HashOptions
  ) => {
    const hash = origCreateHash.call(crypto, algorithm, options);
    if (algorithm === 'sha256') {
      const origUpdate = hash.update.bind(hash);
      hash.update = ((data: crypto.BinaryLike, inputEncoding?: crypto.Encoding) => {
        // Count store-persistence SHA-256 hashes (JSON arrays/objects) rather than per-error fingerprint hashes
        if (typeof data === 'string' && (data.startsWith('{') || data.startsWith('['))) {
          sha256Count += 1;
        }
        return origUpdate(data as never, inputEncoding as never);
      }) as typeof hash.update;
    }
    return hash;
  }) as typeof crypto.createHash;

  // Warm up signal pull/validation paths once so benchmark measures steady-state server latency rather than cold JIT
  await pullUnsyncedSignalsFromAtdV1({ force: true });
  await flushAllLocalStores();
  await flushGitHubStateNow('bench-warmup');
  resetAsyncJsonWriterStats();

  // Reset counters after warmup
  syncWriteCount = 0;
  storeStringifyCount = 0;
  sha256Count = 0;

  try {
    // Track event-loop stall via high-resolution interval sampler + concurrent HTTP health probe
    let maxTimerLagMs = 0;
    let lastTick = performance.now();
    const sampler = setInterval(() => {
      const now = performance.now();
      const lag = Math.max(0, now - lastTick - 2);
      if (lag > maxTimerLagMs) maxTimerLagMs = lag;
      lastTick = now;
    }, 2);

    const startPull = performance.now();
    const [pullResult, probeResult] = await Promise.all([
      pullUnsyncedSignalsFromAtdV1({ force: true }),
      runHealthProbe(),
    ]);
    const pullDurationMs = performance.now() - startPull;
    assert.equal(probeResult.statusCode, 200);
    const probeLatencyMs = probeResult.latencyMs;

    await flushAllLocalStores();
    clearInterval(sampler);

    console.log(
      `[Benchmark 100-item pull] SYNC_WRITE_COUNT=${syncWriteCount} JSON_STRINGIFY_COUNT=${storeStringifyCount} SHA256_REQUEST_PATH=${sha256Count} EVENT_LOOP_LAG_MS=${maxTimerLagMs.toFixed(2)} PROBE_LATENCY_MS=${probeLatencyMs.toFixed(2)} PULL_TOTAL_MS=${pullDurationMs.toFixed(2)}`
    );

    assert.equal(pullResult.pulledFeedback, 50);
    assert.equal(pullResult.pulledErrors, 50);

    // Zero synchronous disk writes
    assert.equal(syncWriteCount, 0);

    // Regression: each of the 3 stores was scheduled exactly ONCE for the 100-item batch
    const stats = getAsyncJsonWriterStats();
    const dataDir = path.join(tempWorkDir, '.autodev-data');
    assert.equal(stats.byFile[path.resolve(dataDir, 'feedback-v1.json')]?.scheduledCalls, 1);
    assert.equal(stats.byFile[path.resolve(dataDir, 'prod-errors-v1.json')]?.scheduledCalls, 1);
    assert.equal(stats.byFile[path.resolve(dataDir, 'audit-logs-v1.json')]?.scheduledCalls, 1);

    // At most 3 JSON.stringify passes for the 3 stores
    assert.ok(
      storeStringifyCount <= 3,
      `Expected <= 3 store JSON.stringify passes, got ${storeStringifyCount}`
    );

    // Zero sha256 calls on the request path (deferred until GitHub flush)
    assert.equal(sha256Count, 0);

    // Event-loop stall under 15ms and concurrent HTTP health probe completes promptly
    assert.ok(
      maxTimerLagMs < 15,
      `Expected event-loop lag < 15ms, got ${maxTimerLagMs.toFixed(2)}ms (pull=${pullDurationMs.toFixed(2)}ms)`
    );
    assert.ok(
      probeLatencyMs < 30,
      `Expected concurrent HTTP probe to complete promptly (< 30ms), got ${probeLatencyMs.toFixed(2)}ms`
    );

    // Flushing GitHub state reuses cached JSON strings and computes at most 3 SHA-256 hashes
    await flushGitHubStateNow('bench-verify');
    assert.ok(
      storeStringifyCount <= 3,
      `Expected <= 3 total store JSON.stringify passes after GitHub flush, got ${storeStringifyCount}`
    );
    assert.ok(
      sha256Count <= 3,
      `Expected <= 3 SHA-256 hashes after GitHub flush, got ${sha256Count}`
    );

    // Verify disk persistence integrity
    const feedbackDisk = JSON.parse(
      fs.readFileSync(path.join(dataDir, 'feedback-v1.json'), 'utf-8')
    );
    const errorsDisk = JSON.parse(
      fs.readFileSync(path.join(dataDir, 'prod-errors-v1.json'), 'utf-8')
    );
    const logsDisk = JSON.parse(
      fs.readFileSync(path.join(dataDir, 'audit-logs-v1.json'), 'utf-8')
    );
    assert.equal(feedbackDisk.records.length, listFeedbackRecords(400).length);
    assert.equal(errorsDisk.groups.length, listProdErrorGroups(250).length);
    assert.equal(logsDisk.length, listAuditLogs().length);
  } finally {
    healthServer.close();
    (fs as unknown as { writeFileSync: typeof fs.writeFileSync }).writeFileSync = origWriteFileSync;
    JSON.stringify = origStringify;
    (crypto as unknown as { createHash: typeof crypto.createHash }).createHash = origCreateHash;
    globalThis.fetch = origFetch;
    if (prevIngestToken === undefined) delete process.env.AUTODEV_INGEST_TOKEN;
    else process.env.AUTODEV_INGEST_TOKEN = prevIngestToken;
    if (prevAtdUrl === undefined) delete process.env.ATD_V1_APP_URL;
    else process.env.ATD_V1_APP_URL = prevAtdUrl;
    if (prevGhToken === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = prevGhToken;
  }
});

test('syncRepoTestReportsAndFailures invokes persistence once per store per batch rather than once per run', async () => {
  clearAllRuns();
  clearRsiHistory({ keepRules: false });
  await flushAllLocalStores();

  // Seed 6 pipeline runs that match incoming completed GitHub Actions runs
  for (let i = 1; i <= 6; i += 1) {
    saveRun({
      id: `run-batch-${i}`,
      createdAt: new Date(Date.now() - i * 1000).toISOString(),
      repoFullName: 'jiangfengwhu/atd-v1',
      defaultBranch: 'main',
      prdTitle: `Batch PRD ${i}`,
      prdContent: 'Test PRD',
      status: 'pr_created',
      checkedCriteriaIds: [],
      draftPr: {
        branchName: `autodev/batch-${i}`,
        prNumber: 100 + i,
        prUrl: `https://github.com/jiangfengwhu/atd-v1/pull/${100 + i}`,
        title: `PR ${i}`,
        createdAt: new Date().toISOString(),
      },
    } as never);
  }
  await flushAllLocalStores();
  resetAsyncJsonWriterStats();

  const prevGhToken = process.env.GITHUB_TOKEN;
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  const origFetch = globalThis.fetch;
  const origWriteFileSync = fs.writeFileSync;

  process.env.GITHUB_TOKEN = 'test-gh-token-rsi';
  delete process.env.GEMINI_API_KEY;

  let syncWriteCount = 0;
  (fs as unknown as { writeFileSync: typeof fs.writeFileSync }).writeFileSync = ((
    ...args: Parameters<typeof fs.writeFileSync>
  ) => {
    syncWriteCount += 1;
    return origWriteFileSync(...args);
  }) as typeof fs.writeFileSync;

  const mockActionRuns = Array.from({ length: 6 }, (_, idx) => {
    const num = idx + 1;
    return {
      id: 9000 + num,
      name: 'AutoDev AGY',
      status: 'completed',
      conclusion: num % 2 === 0 ? 'failure' : 'success',
      html_url: `https://github.com/jiangfengwhu/atd-v1/actions/runs/${9000 + num}`,
      head_branch: `autodev/batch-${num}`,
      created_at: new Date(Date.now() - (10 - num) * 60_000).toISOString(),
      updated_at: new Date(Date.now() - (10 - num) * 30_000).toISOString(),
      event: 'workflow_dispatch',
    };
  });

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/actions/runs?')) {
      return new Response(JSON.stringify({ workflow_runs: mockActionRuns }), { status: 200 });
    }
    const reportMatch = url.match(/\.autodev-test-reports\/(\d+)\.json/);
    if (reportMatch) {
      const actionsRunId = Number(reportMatch[1]);
      const num = actionsRunId - 9000;
      const isFail = num % 2 === 0;
      const reportBody = {
        runId: `run-batch-${num}`,
        branch: `autodev/batch-${num}`,
        kind: 'e2e',
        total: 4,
        passed: isFail ? 3 : 4,
        failed: isFail ? 1 : 0,
        skipped: 0,
        durationMs: 1234,
        executedAt: new Date().toISOString(),
        agySessionId: `sess-${num}`,
        agyExitCode: isFail ? 1 : 0,
        codingFinalOutput: `Completed coding output for batch ${num}`,
        cases: [
          {
            id: `tc-${num}`,
            title: `Case ${num}`,
            status: isFail ? 'failed' : 'passed',
            durationMs: 250,
            error: isFail ? `Assertion failed on run ${num}` : undefined,
          },
        ],
      };
      return new Response(
        JSON.stringify({
          content: Buffer.from(JSON.stringify(reportBody), 'utf-8').toString('base64'),
          encoding: 'base64',
        }),
        { status: 200 }
      );
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;

  try {
    const result = await syncRepoTestReportsAndFailures('jiangfengwhu', 'atd-v1', {
      autoAnalyzeLimit: 0,
    });
    await flushAllLocalStores();

    assert.equal(result.syncedReportsCount, 6);
    assert.equal(result.newIncidentsCount, 3);
    assert.equal(syncWriteCount, 0);

    const stats = getAsyncJsonWriterStats();
    const dataDir = path.join(tempWorkDir, '.autodev-data');
    assert.equal(stats.byFile[path.resolve(dataDir, 'runs-v1.json')]?.scheduledCalls, 1);
    assert.equal(stats.byFile[path.resolve(dataDir, 'rsi-state-v1.json')]?.scheduledCalls, 1);

    // Verify all 6 runs received both AGY session and coding output
    for (let i = 1; i <= 6; i += 1) {
      const run = getRunById(`run-batch-${i}`);
      assert.equal(run?.lastAgySession?.sessionId, `sess-${i}`);
      assert.equal(run?.latestCodingOutput?.content, `Completed coding output for batch ${i}`);
    }

    // Verify RSI state persisted all 6 reports and 3 failure incidents
    const rsi = getRsiState();
    assert.equal(rsi.testReports.length, 6);
    assert.equal(rsi.incidents.length, 3);
    assert.ok(typeof rsi.lastSyncedAt === 'string');

    // Clear debounced GitHub sync timer before exiting test
    await flushGitHubStateNow('test-cleanup').catch(() => {});
  } finally {
    (fs as unknown as { writeFileSync: typeof fs.writeFileSync }).writeFileSync = origWriteFileSync;
    globalThis.fetch = origFetch;
    if (prevGhToken === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = prevGhToken;
    if (prevGeminiKey !== undefined) process.env.GEMINI_API_KEY = prevGeminiKey;
  }
});
