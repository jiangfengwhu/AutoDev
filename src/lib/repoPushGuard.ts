import { FIXED_TARGET_REPO } from './workflowBuilder.ts';

export const DEFAULT_REPO_PUSH_ENABLED = false;

export type RepoPushConfigSource = 'default_disabled' | 'env_override' | 'runtime_override';

export interface RepoPushConfigState {
  enabled: boolean;
  source: RepoPushConfigSource;
  targetRepoFullName: string;
  envAllowRepoPush: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

export type RepoCommitMutationCategory =
  | 'contents_commit'
  | 'git_object_commit'
  | 'git_ref_mutation'
  | 'pr_merge_commit'
  | 'pull_request_create'
  | 'workflow_code_push_dispatch';

export interface RepoCommitMutationCheck {
  isCommitMutation: boolean;
  category?: RepoCommitMutationCategory;
  description?: string;
}

/**
 * Classifies whether a GitHub REST API request mutates commits, files, git objects,
 * branches/refs, PR merges, or dispatches code-pushing workflows on the protected target repo.
 */
export function isTargetRepoCommitMutation(
  apiPath: string,
  method: string,
  targetRepoFullName: string = FIXED_TARGET_REPO.fullName
): RepoCommitMutationCheck {
  const upperMethod = (method || 'GET').toUpperCase();
  if (upperMethod === 'GET' || upperMethod === 'HEAD' || upperMethod === 'OPTIONS') {
    return { isCommitMutation: false };
  }

  const normalizedRepo = targetRepoFullName.trim().toLowerCase();
  if (!normalizedRepo || !normalizedRepo.includes('/')) {
    return { isCommitMutation: false };
  }

  const [rawPath] = apiPath.split('?');
  let decodedPath = rawPath;
  try {
    decodedPath = decodeURIComponent(rawPath);
  } catch {
    decodedPath = rawPath;
  }

  const lowerPath = decodedPath.toLowerCase();
  const repoPrefix = `/repos/${normalizedRepo}/`;
  if (!lowerPath.startsWith(repoPrefix)) {
    return { isCommitMutation: false };
  }

  const subPath = lowerPath.slice(repoPrefix.length);

  // 1. Direct file commit via Contents API (PUT / DELETE /contents/*)
  if (subPath.startsWith('contents/') && (upperMethod === 'PUT' || upperMethod === 'DELETE')) {
    return {
      isCommitMutation: true,
      category: 'contents_commit',
      description: `向目标仓库提交文件变更 (${upperMethod} /${subPath})`,
    };
  }

  // 2. Low-level Git Data API object creation (blobs / trees / commits)
  if (
    (subPath === 'git/blobs' ||
      subPath === 'git/trees' ||
      subPath === 'git/commits' ||
      subPath.startsWith('git/blobs/') ||
      subPath.startsWith('git/trees/') ||
      subPath.startsWith('git/commits/')) &&
    upperMethod === 'POST'
  ) {
    return {
      isCommitMutation: true,
      category: 'git_object_commit',
      description: `向目标仓库写入 Git 提交对象 (${upperMethod} /${subPath})`,
    };
  }

  // 3. Branch / Ref creation, update, or deletion (POST / PATCH / DELETE /git/refs*)
  if (
    (subPath === 'git/refs' || subPath.startsWith('git/refs/')) &&
    (upperMethod === 'POST' || upperMethod === 'PATCH' || upperMethod === 'DELETE')
  ) {
    return {
      isCommitMutation: true,
      category: 'git_ref_mutation',
      description: `变更目标仓库分支引用 (${upperMethod} /${subPath})`,
    };
  }

  // 4. PR merge or branch merge commits (PUT /pulls/:num/merge or POST /merges)
  if (
    (/^pulls\/\d+\/merge$/.test(subPath) && upperMethod === 'PUT') ||
    (subPath === 'merges' && upperMethod === 'POST')
  ) {
    return {
      isCommitMutation: true,
      category: 'pr_merge_commit',
      description: `向目标仓库合入分支产生合并提交 (${upperMethod} /${subPath})`,
    };
  }

  // 5. Creating Pull Requests on the target repo
  if (subPath === 'pulls' && upperMethod === 'POST') {
    return {
      isCommitMutation: true,
      category: 'pull_request_create',
      description: '向目标仓库创建 Pull Request',
    };
  }

  // 6. Dispatching AGY Coding / Planning workflows that push commits into the target repo
  if (
    upperMethod === 'POST' &&
    (subPath === 'actions/workflows/autodev-agy.yml/dispatches' ||
      subPath === 'actions/workflows/autodev-plan.yml/dispatches')
  ) {
    return {
      isCommitMutation: true,
      category: 'workflow_code_push_dispatch',
      description: `派发会向目标仓库推送 commit 的自动化 Workflow (/${subPath})`,
    };
  }

  return { isCommitMutation: false };
}

export function isProtectedTargetRepo(
  repoFullName?: string | null,
  targetRepoFullName: string = FIXED_TARGET_REPO.fullName
): boolean {
  if (!repoFullName) return true;
  return repoFullName.trim().toLowerCase() === targetRepoFullName.trim().toLowerCase();
}

export function formatRepoPushBlockedError(
  actionLabel: string,
  targetRepoFullName: string = FIXED_TARGET_REPO.fullName
): string {
  return `已拦截「${actionLabel}」：当前已禁用向目标仓库 ${targetRepoFullName} 推送任何 commit（默认关闭）。如需恢复代码推送，请在「环境与引擎装配 (OPS) → 目标仓库代码推送开关」中手动开启，或配置环境变量 AUTODEV_ALLOW_REPO_PUSH=1。`;
}
