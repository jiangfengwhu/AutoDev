import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  getGitHubActionRunDetail,
  invalidateGitHubReadCache,
  readPlanChannelJson,
} from './githubService.ts';
import { RSI_SYNC_CONCURRENCY, syncRepoTestReportsAndFailures } from './rsiService.ts';
import { getRsiState, reloadRsiStateFromDisk } from './rsiStore.ts';
import { flushGitHubStateNow } from './githubStateStore.ts';
import { AUTODEV_LIVE_LOG_ISSUE_TITLE } from '../src/lib/workflowBuilder.ts';
import { AUTODEV_PLAN_CHANNEL_BRANCH } from '../src/lib/planProtocol.ts';

const DATA_DIR = path.join(process.cwd(), '.autodev-data');
const RSI_STORE_FILE = path.join(DATA_DIR, 'rsi-state-v1.json');

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function textResponse(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/plain' },
  });
}

function setupIsolatedTestEnv(t: test.TestContext) {
  const originalFetch = globalThis.fetch;
  const originalGithubToken = process.env.GITHUB_TOKEN;
  const originalGeminiKey = process.env.GEMINI_API_KEY;
  const originalShushengKey = process.env.SHUSHENG_APIKEY;
  const originalBackupKey = process.env.AUTODEV_BACKUP_API_KEY;
  const hadRsiFile = fs.existsSync(RSI_STORE_FILE);
  const originalRsiContent = hadRsiFile ? fs.readFileSync(RSI_STORE_FILE, 'utf-8') : null;

  // Reset local RSI store to empty state for this test
  if (fs.existsSync(RSI_STORE_FILE)) {
    fs.unlinkSync(RSI_STORE_FILE);
  }
  reloadRsiStateFromDisk();
  invalidateGitHubReadCache();

  process.env.GITHUB_TOKEN = 'test-github-token';
  delete process.env.GEMINI_API_KEY;
  delete process.env.SHUSHENG_APIKEY;
  delete process.env.AUTODEV_BACKUP_API_KEY;

  t.after(async () => {
    // Unset token first so flushGitHubStateNow cancels any pending debounce timer immediately
    delete process.env.GITHUB_TOKEN;
    await flushGitHubStateNow('test-cleanup');

    globalThis.fetch = originalFetch;
    if (originalGithubToken === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = originalGithubToken;

    if (originalGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalGeminiKey;

    if (originalShushengKey === undefined) delete process.env.SHUSHENG_APIKEY;
    else process.env.SHUSHENG_APIKEY = originalShushengKey;

    if (originalBackupKey === undefined) delete process.env.AUTODEV_BACKUP_API_KEY;
    else process.env.AUTODEV_BACKUP_API_KEY = originalBackupKey;

    if (hadRsiFile && originalRsiContent !== null) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(RSI_STORE_FILE, originalRsiContent, 'utf-8');
    } else if (fs.existsSync(RSI_STORE_FILE)) {
      fs.unlinkSync(RSI_STORE_FILE);
    }
    reloadRsiStateFromDisk();
    invalidateGitHubReadCache();
  });
}

function buildMockWorkflowRuns(count: number, failingIndices: Set<number>) {
  const baseMs = Date.parse('2026-12-01T12:00:00.000Z');
  return Array.from({ length: count }, (_, idx) => {
    const id = 10_000 + (count - idx);
    const createdAt = new Date(baseMs - idx * 120_000).toISOString();
    const updatedAt = new Date(baseMs - idx * 120_000 + 45_000).toISOString();
    const isFailed = failingIndices.has(idx);
    return {
      id,
      name: isFailed ? 'AutoDev E2E Suite' : 'AutoDev CI Build',
      head_branch: `feat/run-${id}`,
      status: 'completed',
      conclusion: isFailed ? 'failure' : 'success',
      html_url: `https://github.com/acme/demo/actions/runs/${id}`,
      created_at: createdAt,
      updated_at: updatedAt,
      event: 'push',
      run_number: count - idx,
    };
  });
}

test('getGitHubActionRunDetail skips /issues and /issues/{num}/comments when includeLiveStream is false', async (t) => {
  setupIsolatedTestEnv(t);
  const requestedUrls: string[] = [];

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    requestedUrls.push(url);

    if (url.includes('/actions/runs/5001/jobs')) {
      return jsonResponse({
        jobs: [
          {
            id: 7001,
            name: 'test-job',
            status: 'completed',
            conclusion: 'success',
            runner_name: 'ubuntu-latest',
            html_url: 'https://github.com/acme/demo/actions/runs/5001/job/7001',
            steps: [{ number: 1, name: 'Run tests', status: 'completed', conclusion: 'success' }],
          },
        ],
      });
    }
    if (url.includes('/actions/jobs/7001/logs')) {
      return textResponse('All 5 tests passed');
    }
    return jsonResponse({ message: 'unexpected url: ' + url }, 404);
  }) as typeof fetch;

  const detail = await getGitHubActionRunDetail('acme', 'demo', 5001, {
    includeLiveStream: false,
  });

  assert.equal(detail.liveAgyStream, null);
  assert.equal(detail.jobs.length, 1);
  assert.equal(detail.jobs[0].id, 7001);
  assert.equal(detail.jobs[0].logTail, 'All 5 tests passed');
  assert.equal(
    requestedUrls.filter((u) => u.includes('/issues')).length,
    0,
    'expected zero /issues or /issues/{num}/comments requests when includeLiveStream is false'
  );
});

test('getGitHubActionRunDetail defaults includeLiveStream to true and returns parsed liveAgyStream', async (t) => {
  setupIsolatedTestEnv(t);
  const requestedUrls: string[] = [];

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    requestedUrls.push(url);

    if (url.includes('/actions/runs/5002/jobs')) {
      return jsonResponse({
        jobs: [
          {
            id: 7002,
            name: 'coding-job',
            status: 'in_progress',
            conclusion: null,
            runner_name: 'self-hosted',
            html_url: 'https://github.com/acme/demo/actions/runs/5002/job/7002',
            steps: [],
          },
        ],
      });
    }
    if (url.includes('/issues?state=open&per_page=30')) {
      return jsonResponse([
        { number: 42, title: AUTODEV_LIVE_LOG_ISSUE_TITLE, comments: 1 },
      ]);
    }
    if (url.includes('/issues/42/comments?per_page=100&page=1')) {
      return jsonResponse([
        {
          id: 9001,
          updated_at: '2026-12-01T12:00:00Z',
          body: [
            '<!-- AUTODEV-LIVE-LOG:5002 -->',
            '- Status: RUNNING',
            '- Branch: feat/live-stream',
            '- Model: gemini-3',
            '```text',
            'server/rsiService.ts',
            '```',
            '```text',
            'Streaming live output...',
            '```',
          ].join('\n'),
        },
      ]);
    }
    return jsonResponse({ message: 'unexpected url: ' + url }, 404);
  }) as typeof fetch;

  const detail = await getGitHubActionRunDetail('acme', 'demo', 5002);

  assert.ok(detail.liveAgyStream, 'expected liveAgyStream to be populated by default');
  assert.equal(detail.liveAgyStream?.statusLabel, 'RUNNING');
  assert.equal(detail.liveAgyStream?.branch, 'feat/live-stream');
  assert.equal(detail.liveAgyStream?.output, 'Streaming live output...');
  assert.ok(requestedUrls.some((u) => u.includes('/issues?state=open&per_page=30')));
  assert.ok(requestedUrls.some((u) => u.includes('/issues/42/comments?per_page=100&page=1')));
});

test('syncRepoTestReportsAndFailures bounds concurrency <= 4 for 15 runs & 4 incidents, skips live-stream, preserves order, and isolates errors', async (t) => {
  setupIsolatedTestEnv(t);
  process.env.SHUSHENG_APIKEY = 'test-shusheng-key';

  // Runs at indices 1, 4, 9, 13 fail -> 4 new incidents
  const failingIndices = new Set([1, 4, 9, 13]);
  const workflowRuns = buildMockWorkflowRuns(15, failingIndices);
  const requestedUrls: string[] = [];

  let activeRunFetches = 0;
  let peakRunFetches = 0;
  let activeAttributions = 0;
  let peakAttributions = 0;
  let attributionCallCount = 0;

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    requestedUrls.push(url);

    // GitHub Actions runs list
    if (url.includes('/actions/runs?per_page=20')) {
      return jsonResponse({ workflow_runs: workflowRuns });
    }

    // Plan channel structured JSON (404 -> triggers fallback to getGitHubActionRunDetail)
    if (url.includes('/contents/.autodev-test-reports/')) {
      activeRunFetches += 1;
      peakRunFetches = Math.max(peakRunFetches, activeRunFetches);
      try {
        await delay(20);
        return jsonResponse({ message: 'Not Found' }, 404);
      } finally {
        activeRunFetches -= 1;
      }
    }

    // Fallback run jobs
    const jobsMatch = url.match(/\/actions\/runs\/(\d+)\/jobs/);
    if (jobsMatch) {
      const runId = Number(jobsMatch[1]);
      const run = workflowRuns.find((r) => r.id === runId);
      activeRunFetches += 1;
      peakRunFetches = Math.max(peakRunFetches, activeRunFetches);
      try {
        // Vary delay slightly so runs complete out-of-order if parallelized
        await delay(runId % 2 === 0 ? 30 : 15);
        // Simulate a transient error on one passing run to verify error isolation
        if (runId === workflowRuns[7].id) {
          return jsonResponse({ message: 'Internal Server Error' }, 500);
        }
        return jsonResponse({
          jobs: [
            {
              id: runId * 10,
              name: 'ci-job',
              status: 'completed',
              conclusion: run?.conclusion ?? 'success',
              runner_name: 'ubuntu-latest',
              html_url: `https://github.com/acme/demo/actions/runs/${runId}/job/${runId * 10}`,
              steps: [
                {
                  number: 1,
                  name: 'Run tests',
                  status: 'completed',
                  conclusion: run?.conclusion ?? 'success',
                },
              ],
            },
          ],
        });
      } finally {
        activeRunFetches -= 1;
      }
    }

    // Job logs
    const logsMatch = url.match(/\/actions\/jobs\/(\d+)\/logs/);
    if (logsMatch) {
      const jobId = Number(logsMatch[1]);
      const runId = Math.floor(jobId / 10);
      const run = workflowRuns.find((r) => r.id === runId);
      await delay(10);
      if (run?.conclusion === 'failure') {
        return textResponse('FAIL src/app.test.ts\n1 failed, 2 passed');
      }
      return textResponse('PASS src/app.test.ts\n3 passed');
    }

    // Shusheng LLM attribution endpoint
    if (url.includes('/chat/completions')) {
      activeAttributions += 1;
      peakAttributions = Math.max(peakAttributions, activeAttributions);
      const callNum = ++attributionCallCount;
      try {
        await delay(35);
        // Simulate 1 failing attribution to verify per-incident error isolation
        if (callNum === 2) {
          return jsonResponse({ error: { message: 'mock attribution error' } }, 400);
        }
        return jsonResponse({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  rootCauseCategory: 'test_assertion',
                  rootCauseSummary: `Root cause #${callNum}`,
                  shouldCodifyAsRule: false,
                  decisionRationale: 'Transient assertion mismatch',
                  confidence: 0.88,
                }),
              },
            },
          ],
        });
      } finally {
        activeAttributions -= 1;
      }
    }

    return jsonResponse({ message: 'unexpected url: ' + url }, 404);
  }) as typeof fetch;

  const result = await syncRepoTestReportsAndFailures('acme', 'demo', {
    autoAnalyzeLimit: 4,
  });

  // Regression check: zero /issues or /issues/{num}/comments calls
  const issueRequests = requestedUrls.filter((u) => u.includes('/issues'));
  assert.equal(
    issueRequests.length,
    0,
    `syncRepoTestReportsAndFailures must not call /issues endpoints, got: ${issueRequests.join(', ')}`
  );

  // Regression check: runs must execute concurrently (> 1) and be bounded (<= 4)
  assert.ok(
    peakRunFetches > 1,
    `expected concurrent run fetches (> 1), got peak concurrency ${peakRunFetches}`
  );
  assert.ok(
    peakRunFetches <= RSI_SYNC_CONCURRENCY,
    `expected peak run fetch concurrency <= ${RSI_SYNC_CONCURRENCY}, got ${peakRunFetches}`
  );

  // Incident attribution must execute concurrently (> 1) and be bounded (<= 4)
  assert.ok(
    peakAttributions > 1,
    `expected concurrent incident attributions (> 1), got peak concurrency ${peakAttributions}`
  );
  assert.ok(
    peakAttributions <= RSI_SYNC_CONCURRENCY,
    `expected peak attribution concurrency <= ${RSI_SYNC_CONCURRENCY}, got ${peakAttributions}`
  );

  // Exact counts (15 reports synced even though run[7] detail failed gracefully; 4 incidents created; 3 analyzed + 1 isolated error)
  assert.equal(result.syncedReportsCount, 15);
  assert.equal(result.newIncidentsCount, 4);
  assert.equal(result.analyzedCount, 3);

  // Verify deterministic order of persisted reports & incidents matching completedRuns order
  const state = getRsiState();
  assert.equal(state.testReports.length, 15);
  assert.deepEqual(
    state.testReports.map((r) => r.actionsRunId),
    workflowRuns.map((r) => r.id)
  );
  assert.equal(state.incidents.length, 4);
  assert.deepEqual(
    state.incidents.map((i) => i.relatedActionsRunId),
    Array.from(failingIndices)
      .sort((a, b) => a - b)
      .map((idx) => workflowRuns[idx].id)
  );

  // Verify second sync skips all 15 cached runs before starting per-run network I/O
  const urlsBeforeSecondSync = requestedUrls.length;
  invalidateGitHubReadCache();
  const secondResult = await syncRepoTestReportsAndFailures('acme', 'demo', {
    autoAnalyzeLimit: 0,
  });
  assert.equal(secondResult.syncedReportsCount, 0);
  assert.equal(secondResult.newIncidentsCount, 0);
  const secondSyncUrls = requestedUrls.slice(urlsBeforeSecondSync);
  assert.equal(secondSyncUrls.length, 1, 'second sync should only list workflow runs and skip all 15 cached runs');
  assert.ok(secondSyncUrls[0].includes('/actions/runs?per_page=20'));
});

test('benchmark: 15 uncached fallback runs achieve zero tracking-issue calls and >= 3x speedup over serial baseline', async (t) => {
  setupIsolatedTestEnv(t);

  const workflowRuns = buildMockWorkflowRuns(15, new Set());
  const PER_REQUEST_LATENCY_MS = 12;

  function createMockFetcher() {
    const stats = {
      totalGitHubRequests: 0,
      trackingIssueRequests: 0,
    };

    const mockFetch = (async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      stats.totalGitHubRequests += 1;
      if (url.includes('/issues')) {
        stats.trackingIssueRequests += 1;
      }

      await delay(PER_REQUEST_LATENCY_MS);

      if (url.includes('/actions/runs?per_page=20')) {
        return jsonResponse({ workflow_runs: workflowRuns });
      }
      if (url.includes('/contents/.autodev-test-reports/')) {
        return jsonResponse({ message: 'Not Found' }, 404);
      }
      const jobsMatch = url.match(/\/actions\/runs\/(\d+)\/jobs/);
      if (jobsMatch) {
        const runId = Number(jobsMatch[1]);
        return jsonResponse({
          jobs: [
            {
              id: runId * 10,
              name: 'build-and-test',
              status: 'completed',
              conclusion: 'success',
              runner_name: 'ubuntu-latest',
              html_url: `https://github.com/acme/demo/actions/runs/${runId}/job/${runId * 10}`,
              steps: [{ number: 1, name: 'Test', status: 'completed', conclusion: 'success' }],
            },
          ],
        });
      }
      if (url.includes('/issues?state=open&per_page=30')) {
        return jsonResponse([
          { number: 99, title: AUTODEV_LIVE_LOG_ISSUE_TITLE, comments: 5 },
        ]);
      }
      if (url.includes('/issues/99/comments')) {
        return jsonResponse([]);
      }
      if (url.includes('/actions/jobs/') && url.includes('/logs')) {
        return textResponse('PASS all tests');
      }
      return jsonResponse({ message: 'Not Found' }, 404);
    }) as typeof fetch;

    return { mockFetch, stats };
  }

  // 1. Serial baseline (previous behavior: serial loop + readPlanChannelJson + getGitHubActionRunDetail with live stream)
  const baseline = createMockFetcher();
  globalThis.fetch = baseline.mockFetch;
  invalidateGitHubReadCache();

  const baselineStart = performance.now();
  // Simulate the exact serial baseline: list runs + serial loop over 15 uncached runs with includeLiveStream: true
  await baseline.mockFetch('https://api.github.com/repos/acme/demo/actions/runs?per_page=20');
  for (const run of workflowRuns) {
    invalidateGitHubReadCache('/issues');
    await readPlanChannelJson(
      'acme',
      'demo',
      `.autodev-test-reports/${run.id}.json`,
      AUTODEV_PLAN_CHANNEL_BRANCH
    ).catch(() => null);
    await getGitHubActionRunDetail('acme', 'demo', run.id, { includeLiveStream: true });
  }
  const baselineDurationMs = performance.now() - baselineStart;

  // 2. Optimized bounded-concurrency syncRepoTestReportsAndFailures (concurrency 4 + includeLiveStream: false)
  const optimized = createMockFetcher();
  globalThis.fetch = optimized.mockFetch;
  invalidateGitHubReadCache();
  if (fs.existsSync(RSI_STORE_FILE)) {
    fs.unlinkSync(RSI_STORE_FILE);
  }
  reloadRsiStateFromDisk();

  const optimizedStart = performance.now();
  const syncResult = await syncRepoTestReportsAndFailures('acme', 'demo', {
    autoAnalyzeLimit: 0,
  });
  const optimizedDurationMs = performance.now() - optimizedStart;

  const speedup = baselineDurationMs / optimizedDurationMs;

  console.log(
    `[Benchmark 15 uncached fallback runs] ` +
      `serial baseline: ${baselineDurationMs.toFixed(1)}ms (${baseline.stats.totalGitHubRequests} GitHub REST calls, ${baseline.stats.trackingIssueRequests} tracking-issue calls) | ` +
      `bounded-pool (c=${RSI_SYNC_CONCURRENCY}): ${optimizedDurationMs.toFixed(1)}ms (${optimized.stats.totalGitHubRequests} GitHub REST calls, ${optimized.stats.trackingIssueRequests} tracking-issue calls) | ` +
      `speedup: ${speedup.toFixed(2)}x`
  );

  assert.equal(syncResult.syncedReportsCount, 15);
  assert.equal(
    optimized.stats.trackingIssueRequests,
    0,
    'optimized sync must execute zero /issues or /issues/{num}/comments requests'
  );
  assert.ok(
    baseline.stats.trackingIssueRequests >= 30,
    `expected serial baseline to execute >= 30 tracking-issue requests, got ${baseline.stats.trackingIssueRequests}`
  );
  assert.ok(
    optimized.stats.totalGitHubRequests <= baseline.stats.totalGitHubRequests - 30,
    `expected at least 30 fewer GitHub REST calls (baseline=${baseline.stats.totalGitHubRequests}, optimized=${optimized.stats.totalGitHubRequests})`
  );
  assert.ok(
    speedup >= 3,
    `expected >= 3x speedup over serial baseline, got ${speedup.toFixed(2)}x (baseline=${baselineDurationMs.toFixed(1)}ms, optimized=${optimizedDurationMs.toFixed(1)}ms)`
  );
});
