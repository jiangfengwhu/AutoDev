import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  WorkflowDispatchValidationError,
  buildAgyPlanWorkflowYaml,
  buildAgyRunnerWorkflowYaml,
  buildCloudflareDeployWorkflowYaml,
  buildDailyFeedbackCronWorkflowYaml,
  validateAgyMode,
  validateAgyModel,
  validateAllowedActor,
  validateE2eTestPath,
  validateGitBranchName,
  validatePrNumber,
  validateWorkerName,
} from './workflowBuilder';
import {
  dispatchAgyWorkflow,
  dispatchCloudflareDeployWorkflow,
} from '../../server/githubService';

const DANGEROUS_EXPR_RE =
  /\$\{\{\s*(inputs\.[a-zA-Z0-9_]+|github\.head_ref|github\.ref_name|github\.repository|steps\.target\.outputs\.[a-zA-Z0-9_]+|steps\.agy\.outputs\.[a-zA-Z0-9_]+)/g;

function extractRunBlocks(yaml: string): string[] {
  return [...yaml.matchAll(/^(\s*)run:\s*\|\n([\s\S]*?)(?=\n\s{0,8}\S|\s*$)/gm)].map(
    (m) => m[2]
  );
}

test('generated workflow YAML run: blocks contain zero untrusted GitHub Actions expressions', () => {
  const workflows: Array<[string, string]> = [
    ['autodev-agy.yml', buildAgyRunnerWorkflowYaml('example-user')],
    ['autodev-deploy-cf.yml', buildCloudflareDeployWorkflowYaml('example-user')],
    ['autodev-plan.yml', buildAgyPlanWorkflowYaml('example-user')],
    ['autodev-daily-feedback.yml', buildDailyFeedbackCronWorkflowYaml('example-user')],
  ];

  for (const [name, yaml] of workflows) {
    const runBlocks = extractRunBlocks(yaml);
    assert.ok(runBlocks.length > 0, `${name} should contain at least one run: block`);
    for (const body of runBlocks) {
      const dangerousHits = [...body.matchAll(DANGEROUS_EXPR_RE)].map((m) => m[0]);
      assert.deepEqual(
        dangerousHits,
        [],
        `${name} has unsafe run: expressions: ${dangerousHits.join(', ')}`
      );
      const anyExprHits = [...body.matchAll(/\$\{\{[^}]+\}\}/g)].map((m) => m[0]);
      assert.deepEqual(
        anyExprHits,
        [],
        `${name} has raw GitHub Actions expressions inside run: block: ${anyExprHits.join(', ')}`
      );
    }
  }
});

test('buildAgyRunnerWorkflowYaml binds inputs via step env and uses safe heredoc GITHUB_OUTPUT writes', () => {
  const yaml = buildAgyRunnerWorkflowYaml('example-user');

  // Step 1 env bindings & heredoc output writer
  assert.ok(yaml.includes('INPUT_PR_BRANCH: ${{ inputs.pr_branch || github.head_ref }}'));
  assert.ok(yaml.includes("INPUT_AGY_MODEL: ${{ inputs.agy_model || 'gemini-4-hydrogen-high' }}"));
  assert.ok(yaml.includes("INPUT_AGY_MODE: ${{ inputs.agy_mode || 'auto' }}"));
  assert.ok(yaml.includes("INPUT_PR_NUMBER: ${{ inputs.pr_number || github.event.pull_request.number || '' }}"));
  assert.ok(yaml.includes("INPUT_E2E_PATH: ${{ inputs.e2e_test_path || '' }}"));
  assert.ok(yaml.includes('write_output "branch" "${INPUT_PR_BRANCH}"'));
  assert.ok(yaml.includes("printf '%s<<%s\\n'"));

  // Post Summary Comment step env bindings
  assert.ok(yaml.includes('VERIFIED_COMPLETE: ${{ steps.agy.outputs.verified_complete }}'));
  assert.ok(yaml.includes('RESOLVED_MODEL: ${{ steps.agy.outputs.resolved_model || steps.target.outputs.model }}'));
  assert.ok(yaml.includes('TARGET_MODE: ${{ steps.target.outputs.mode }}'));
  assert.ok(yaml.includes('COMMIT_SHA: ${{ steps.agy.outputs.commit_sha }}'));
  assert.ok(yaml.includes('REPAIR_ROUNDS: ${{ steps.agy.outputs.repair_rounds || 0 }}'));
  assert.ok(yaml.includes('PASSED_COUNT: ${{ steps.agy.outputs.passed_count }}'));
  assert.ok(yaml.includes('FAILED_COUNT: ${{ steps.agy.outputs.failed_count }}'));
  assert.ok(yaml.includes('AGY_EXIT: ${{ steps.agy.outputs.agy_exit }}'));
  assert.ok(yaml.includes('TARGET_PR_NUM: ${{ steps.target.outputs.pr_number }}'));
  assert.ok(yaml.includes('gh pr comment "${TARGET_PR_NUM}" --body-file /tmp/autodev-pr-summary.md || true'));

  // Execute the target output writer bash snippet against a crafted newline payload to verify heredoc isolation
  const tmpOut = path.join(os.tmpdir(), `gh-out-test-${Date.now()}.txt`);
  try {
    const targetStepMatch = yaml.match(
      /- name: Resolve Target Branch & Model Settings[\s\S]*?run: \|\n([\s\S]*?)\n\n\s+- name: Checkout PR Branch/
    );
    assert.ok(targetStepMatch, 'Expected Resolve Target Branch & Model Settings run block');
    const script = targetStepMatch[1].replace(/^ {10}/gm, '');
    execFileSync('bash', ['-euo', 'pipefail', '-c', script], {
      env: {
        ...process.env,
        GITHUB_OUTPUT: tmpOut,
        INPUT_PR_BRANCH: 'autodev/feat-1\nbranch=injected',
        INPUT_AGY_MODEL: 'gemini-4-hydrogen-high',
        INPUT_AGY_MODE: 'auto',
        INPUT_PR_NUMBER: '42',
        INPUT_E2E_PATH: '',
      },
    });
    const outContent = fs.readFileSync(tmpOut, 'utf8');
    assert.match(outContent, /^branch<<AUTODEV_OUT_[0-9a-f]{32}\n/m);
    assert.match(outContent, /^e2e_test_path<<AUTODEV_OUT_[0-9a-f]{32}\n\nAUTODEV_OUT_[0-9a-f]{32}\n/m);
  } finally {
    fs.rmSync(tmpOut, { force: true });
  }
});

test('buildCloudflareDeployWorkflowYaml binds target_branch, repository, and worker_name via step env', () => {
  const yaml = buildCloudflareDeployWorkflowYaml('example-user');

  assert.ok(yaml.includes('TARGET_BRANCH: ${{ inputs.target_branch || github.ref_name }}'));
  assert.ok(yaml.includes('TARGET_REPO: ${{ github.repository }}'));
  assert.ok(yaml.includes('WORKER_NAME: ${{ inputs.worker_name }}'));
  assert.ok(yaml.includes('https://github.com/${TARGET_REPO}/settings/secrets/actions'));
  assert.ok(yaml.includes('found on branch ${TARGET_BRANCH}.'));
  assert.ok(yaml.includes('npx --yes wrangler deploy --name "${WORKER_NAME}"'));
});

test('allowedActor validator enforces GitHub username allowlist across all 4 workflow builders', () => {
  for (const valid of ['a', 'jiangfengwhu', 'example-user', 'User-123', 'a'.repeat(39)]) {
    assert.equal(validateAllowedActor(valid), valid);
    assert.ok(buildAgyRunnerWorkflowYaml(valid).includes(`github.actor == '${valid}'`));
    assert.ok(buildCloudflareDeployWorkflowYaml(valid).includes(`github.actor == '${valid}'`));
    assert.ok(buildAgyPlanWorkflowYaml(valid).includes(`github.actor == '${valid}'`));
    assert.ok(buildDailyFeedbackCronWorkflowYaml(valid).includes(`github.actor == '${valid}'`));
  }

  const invalidActors = [
    '',
    '-leading',
    'trailing-',
    'bad actor',
    "foo' || true || '",
    'foo\nbar',
    'user$name',
    'user`id`',
    'a'.repeat(40),
  ];
  for (const bad of invalidActors) {
    assert.throws(() => validateAllowedActor(bad), WorkflowDispatchValidationError);
    assert.throws(() => buildAgyRunnerWorkflowYaml(bad), WorkflowDispatchValidationError);
    assert.throws(() => buildCloudflareDeployWorkflowYaml(bad), WorkflowDispatchValidationError);
    assert.throws(() => buildAgyPlanWorkflowYaml(bad), WorkflowDispatchValidationError);
    assert.throws(() => buildDailyFeedbackCronWorkflowYaml(bad), WorkflowDispatchValidationError);
  }
});

test('dispatch parameter validators allow valid values and reject injection payloads', () => {
  // Branches
  for (const okBranch of ['main', 'autodev/feat-123', 'release/v1.2.3', 'feat/foo_bar.v2']) {
    assert.equal(validateGitBranchName(okBranch, 'prBranch'), okBranch);
  }
  for (const badBranch of [
    '',
    '-flag',
    '.hidden',
    '/leading',
    'trailing/',
    'trailing.',
    'foo.lock',
    'foo..bar',
    'foo//bar',
    'foo/.bar',
    'main; id',
    'main$(id)',
    'main`id`',
    'main" && id',
    "main' && id",
    'main\nid',
    'main\r\nid',
    ' main',
  ]) {
    assert.throws(
      () => validateGitBranchName(badBranch, 'prBranch'),
      WorkflowDispatchValidationError,
      `Expected branch "${badBranch}" to be rejected`
    );
  }

  // Worker name (empty allowed)
  assert.equal(validateWorkerName(undefined), '');
  assert.equal(validateWorkerName(''), '');
  assert.equal(validateWorkerName('atd-v1-preview_1'), 'atd-v1-preview_1');
  for (const badWorker of ['-evil', 'name with space', 'name$(id)', 'name`id`', 'name;id', 'a'.repeat(64)]) {
    assert.throws(() => validateWorkerName(badWorker), WorkflowDispatchValidationError);
  }

  // AGY model
  assert.equal(validateAgyModel(undefined), '');
  assert.equal(validateAgyModel(''), '');
  assert.equal(validateAgyModel('gemini-4-hydrogen-high'), 'gemini-4-hydrogen-high');
  assert.equal(validateAgyModel('gemini-3.8-flash-high'), 'gemini-3.8-flash-high');
  for (const badModel of ['-flag', 'model; id', 'model$(id)', 'a..b', 'model\nfoo']) {
    assert.throws(() => validateAgyModel(badModel), WorkflowDispatchValidationError);
  }

  // AGY mode
  assert.equal(validateAgyMode(undefined), '');
  assert.equal(validateAgyMode(''), '');
  for (const okMode of ['auto', 'accept-edits', 'plan']) {
    assert.equal(validateAgyMode(okMode), okMode);
  }
  for (const badMode of ['unsafe', 'auto; id', 'auto\nmode']) {
    assert.throws(() => validateAgyMode(badMode), WorkflowDispatchValidationError);
  }

  // PR number
  assert.equal(validatePrNumber(undefined), undefined);
  assert.equal(validatePrNumber(''), undefined);
  assert.equal(validatePrNumber(42), 42);
  assert.equal(validatePrNumber('123'), 123);
  for (const badPr of [0, -1, 1.5, '0', '-5', '12; id', 'abc', ' 12 ']) {
    assert.throws(() => validatePrNumber(badPr), WorkflowDispatchValidationError);
  }

  // E2E test path (empty allowed; vault prefix starting with '.' allowed)
  assert.equal(validateE2eTestPath(undefined), '');
  assert.equal(validateE2eTestPath(''), '');
  assert.equal(validateE2eTestPath('tests/e2e/login.spec.ts'), 'tests/e2e/login.spec.ts');
  assert.equal(
    validateE2eTestPath('.autodev-e2e-vault/run-1/e2e.spec.ts'),
    '.autodev-e2e-vault/run-1/e2e.spec.ts'
  );
  for (const badPath of [
    '../etc/passwd',
    '/etc/passwd',
    '-rf',
    'tests//e2e.spec.ts',
    'tests/e2e/',
    'tests/e2e.spec.ts; id',
    'tests/e2e.spec.ts$(id)',
    'tests/e2e.spec.ts\nfoo=bar',
  ]) {
    assert.throws(() => validateE2eTestPath(badPath), WorkflowDispatchValidationError);
  }
});

test('githubService dispatch helpers reject invalid inputs before any GitHub API call', async () => {
  await assert.rejects(
    () =>
      dispatchAgyWorkflow({
        owner: 'jiangfengwhu',
        repo: 'atd-v1',
        prBranch: 'autodev/feat-1"; id #',
      }),
    WorkflowDispatchValidationError
  );

  await assert.rejects(
    () =>
      dispatchAgyWorkflow({
        owner: 'jiangfengwhu',
        repo: 'atd-v1',
        prBranch: 'autodev/feat-1',
        agyMode: 'auto; id',
      }),
    WorkflowDispatchValidationError
  );

  await assert.rejects(
    () =>
      dispatchAgyWorkflow({
        owner: 'jiangfengwhu',
        repo: 'atd-v1',
        prBranch: 'autodev/feat-1',
        e2eTestPath: '../../etc/passwd',
      }),
    WorkflowDispatchValidationError
  );

  await assert.rejects(
    () =>
      dispatchCloudflareDeployWorkflow({
        owner: 'jiangfengwhu',
        repo: 'atd-v1',
        targetBranch: 'main$(id)',
      }),
    WorkflowDispatchValidationError
  );

  await assert.rejects(
    () =>
      dispatchCloudflareDeployWorkflow({
        owner: 'jiangfengwhu',
        repo: 'atd-v1',
        targetBranch: 'main',
        workerName: 'worker"; id #',
      }),
    WorkflowDispatchValidationError
  );
});

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close();
        reject(new Error('Failed to acquire free port'));
        return;
      }
      const port = addr.port;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

test('POST /api/github/dispatch-agy and /api/github/dispatch-deploy return HTTP 400 on invalid inputs', async () => {
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const editPassword = 'test-edit-passcode-123';
  const child = spawn(
    process.execPath,
    ['--import', 'tsx', 'server.ts'],
    {
      cwd: path.resolve(import.meta.dirname, '../..'),
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(port),
        GITHUB_TOKEN: '',
        AUTODEV_EDIT_PASSWORD: editPassword,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  try {
    // Wait until server is listening
    let ready = false;
    for (let i = 0; i < 60; i++) {
      try {
        const res = await fetch(`${baseUrl}/api/auth/status`);
        if (res.ok) {
          ready = true;
          break;
        }
      } catch {
        // retry
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.ok(ready, 'AutoDev server failed to start for HTTP 400 regression test');

    // Unlock edit session
    const unlockRes = await fetch(`${baseUrl}/api/auth/unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: editPassword }),
    });
    assert.equal(unlockRes.status, 200);
    const { token } = (await unlockRes.json()) as { token: string };
    assert.ok(token);

    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };

    const badAgyPayloads = [
      { prBranch: 'autodev/feat-1"; id #' },
      { prBranch: '-bad-leading-dash' },
      { prBranch: 'autodev/feat..evil' },
      { prBranch: 'autodev/feat-1', baseBranch: 'main$(id)' },
      { prBranch: 'autodev/feat-1', agyModel: 'gemini-4`id`' },
      { prBranch: 'autodev/feat-1', agyMode: 'evil-mode' },
      { prBranch: 'autodev/feat-1', prNumber: '42; id' },
      { prBranch: 'autodev/feat-1', e2eTestPath: '../secret.spec.ts' },
    ];

    for (const payload of badAgyPayloads) {
      const res = await fetch(`${baseUrl}/api/github/dispatch-agy`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(payload),
      });
      assert.equal(
        res.status,
        400,
        `Expected 400 for /api/github/dispatch-agy with ${JSON.stringify(payload)}, got ${res.status}`
      );
    }

    const badDeployPayloads = [
      { targetBranch: 'main$(id)' },
      { targetBranch: '../evil' },
      { targetBranch: 'main', workerName: 'worker"; id #' },
      { targetBranch: 'main', baseBranch: 'main; id' },
    ];

    for (const payload of badDeployPayloads) {
      const res = await fetch(`${baseUrl}/api/github/dispatch-deploy`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(payload),
      });
      assert.equal(
        res.status,
        400,
        `Expected 400 for /api/github/dispatch-deploy with ${JSON.stringify(payload)}, got ${res.status}`
      );
    }
  } finally {
    child.kill('SIGTERM');
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        resolve();
      }, 3000);
      child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
});
