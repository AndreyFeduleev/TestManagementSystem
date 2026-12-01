import type {
  CreateIssueInput,
  ExternalIssueSummary,
  IssueTrackerAdapter,
  TrackerConfig,
} from '@testfed/shared';
import { ServiceHttpError } from '../repositoryService.js';

interface YouTrackCustomField {
  name?: string;
  value?: { name?: string } | { name?: string }[] | null;
}

interface YouTrackIssuePayload {
  idReadable?: string;
  summary?: string;
  description?: string | null;
  project?: { id?: string; shortName?: string };
  customFields?: YouTrackCustomField[];
}

function normalizeYouTrackBaseUrl(rawUrl: string): string {
  return rawUrl
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/(issues|projects|api)$/i, '');
}

function extractYouTrackStatus(fields?: YouTrackCustomField[]): string {
  if (!fields) return 'Open';
  const stateField = fields.find(
    (f) => f.name?.toLowerCase() === 'state' || f.name?.toLowerCase() === 'stage',
  );
  if (!stateField || !stateField.value) return 'Open';
  if (Array.isArray(stateField.value)) {
    return stateField.value[0]?.name ?? 'Open';
  }
  return stateField.value.name ?? 'Open';
}

async function readErrorSnippet(res: Response): Promise<string> {
  try {
    const text = (await res.text()).trim().replace(/\s+/g, ' ');
    return text ? `: ${text.slice(0, 220)}` : '';
  } catch {
    return '';
  }
}

export class YouTrackAdapter implements IssueTrackerAdapter {
  readonly provider = 'youtrack' as const;

  constructor(private readonly fetchFn: typeof fetch = fetch) {}

  private authHeaders(config: TrackerConfig): Record<string, string> {
    return {
      Authorization: `Bearer ${config.credentials.trim()}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
  }

  async testConnection(
    config: TrackerConfig,
  ): Promise<{ ok: boolean; message?: string }> {
    try {
      const base = normalizeYouTrackBaseUrl(config.baseUrl);
      const res = await this.fetchFn(`${base}/api/users/me?fields=id,login,name`, {
        method: 'GET',
        headers: this.authHeaders(config),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        const snippet = await readErrorSnippet(res);
        return { ok: false, message: `YouTrack returned HTTP ${res.status}${snippet}` };
      }
      const data = (await res.json()) as { name?: string; login?: string };
      return {
        ok: true,
        message: `Connected as ${data.name || data.login || 'YouTrack user'}`,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Connection failed',
      };
    }
  }

  async getIssue(
    config: TrackerConfig,
    key: string,
  ): Promise<ExternalIssueSummary> {
    const base = normalizeYouTrackBaseUrl(config.baseUrl);
    const res = await this.fetchFn(
      `${base}/api/issues/${encodeURIComponent(key)}?fields=idReadable,summary,description,customFields(name,value(name))`,
      {
        method: 'GET',
        headers: this.authHeaders(config),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!res.ok) {
      const snippet = await readErrorSnippet(res);
      throw new ServiceHttpError(
        502,
        `YouTrack getIssue failed with HTTP ${res.status}${snippet}`,
      );
    }
    const data = (await res.json()) as YouTrackIssuePayload;
    const idReadable = data.idReadable ?? key;
    return {
      key: idReadable,
      url: `${base}/issue/${encodeURIComponent(idReadable)}`,
      title: data.summary ?? key,
      status: extractYouTrackStatus(data.customFields),
      description: data.description ?? null,
    };
  }

  private async resolveProjectId(
    base: string,
    config: TrackerConfig,
    projectKey: string,
  ): Promise<string> {
    const headers = this.authHeaders(config);

    // 1. Direct admin project lookup by shortName/id
    const directRes = await this.fetchFn(
      `${base}/api/admin/projects/${encodeURIComponent(projectKey)}?fields=id,shortName`,
      { method: 'GET', headers, signal: AbortSignal.timeout(8000) },
    );
    if (directRes.ok) {
      const direct = (await directRes.json()) as { id?: string; shortName?: string };
      if (direct.id) return direct.id;
    }

    // 2. Admin projects list query
    const listRes = await this.fetchFn(
      `${base}/api/admin/projects?fields=id,shortName&$top=500&query=${encodeURIComponent(projectKey)}`,
      { method: 'GET', headers, signal: AbortSignal.timeout(8000) },
    );
    if (listRes.ok) {
      const projects = (await listRes.json()) as { id: string; shortName: string }[];
      const match = projects.find(
        (p) => p.shortName?.toLowerCase() === projectKey.toLowerCase(),
      );
      if (match) return match.id;
    }

    // 3. Fallback via issues search when token lacks Admin Read Project permission
    const issueRes = await this.fetchFn(
      `${base}/api/issues?query=${encodeURIComponent(`project: {${projectKey}}`)}&$top=1&fields=project(id,shortName)`,
      { method: 'GET', headers, signal: AbortSignal.timeout(8000) },
    );
    if (issueRes.ok) {
      const issues = (await issueRes.json()) as YouTrackIssuePayload[];
      const proj = issues[0]?.project;
      if (proj?.id && (!proj.shortName || proj.shortName.toLowerCase() === projectKey.toLowerCase())) {
        return proj.id;
      }
    }

    if (!listRes.ok && listRes.status !== 404) {
      const snippet = await readErrorSnippet(listRes);
      throw new ServiceHttpError(
        502,
        `YouTrack project lookup failed with HTTP ${listRes.status}${snippet}`,
      );
    }

    throw new ServiceHttpError(400, `YouTrack project '${projectKey}' not found`);
  }

  async createIssue(
    config: TrackerConfig,
    draft: CreateIssueInput,
  ): Promise<ExternalIssueSummary> {
    const base = normalizeYouTrackBaseUrl(config.baseUrl);
    const projectKey = (draft.projectKey || config.defaultProjectKey || '').trim();
    if (!projectKey) {
      throw new ServiceHttpError(400, 'YouTrack project key is required');
    }

    const projectId = await this.resolveProjectId(base, config, projectKey);

    const createRes = await this.fetchFn(
      `${base}/api/issues?fields=idReadable,summary,description,customFields(name,value(name))`,
      {
        method: 'POST',
        headers: this.authHeaders(config),
        body: JSON.stringify({
          project: { id: projectId },
          summary: draft.title,
          description: draft.description,
        }),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!createRes.ok) {
      const snippet = await readErrorSnippet(createRes);
      throw new ServiceHttpError(
        502,
        `YouTrack createIssue failed with HTTP ${createRes.status}${snippet}`,
      );
    }

    const created = (await createRes.json()) as YouTrackIssuePayload;
    const idReadable = created.idReadable ?? '';
    return {
      key: idReadable,
      url: `${base}/issue/${encodeURIComponent(idReadable)}`,
      title: created.summary ?? draft.title,
      status: extractYouTrackStatus(created.customFields),
      description: created.description ?? null,
    };
  }

  async searchIssues(
    config: TrackerConfig,
    query: string,
    limit = 25,
  ): Promise<ExternalIssueSummary[]> {
    const base = normalizeYouTrackBaseUrl(config.baseUrl);
    const effectiveQuery =
      query.trim() ||
      (config.defaultProjectKey ? `project: {${config.defaultProjectKey}}` : '');
    const qs = new URLSearchParams({
      query: effectiveQuery,
      $top: String(Math.min(Math.max(limit, 1), 50)),
      fields: 'idReadable,summary,description,customFields(name,value(name))',
    });

    const res = await this.fetchFn(`${base}/api/issues?${qs.toString()}`, {
      method: 'GET',
      headers: this.authHeaders(config),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      const snippet = await readErrorSnippet(res);
      throw new ServiceHttpError(
        502,
        `YouTrack searchIssues failed with HTTP ${res.status}${snippet}`,
      );
    }

    const items = (await res.json()) as YouTrackIssuePayload[];
    return items
      .filter((item) => Boolean(item.idReadable))
      .map((item) => {
        const idReadable = item.idReadable!;
        return {
          key: idReadable,
          url: `${base}/issue/${encodeURIComponent(idReadable)}`,
          title: item.summary ?? idReadable,
          status: extractYouTrackStatus(item.customFields),
          description: item.description ?? null,
        };
      });
  }

  async updateIssueStatus(
    config: TrackerConfig,
    key: string,
    targetStatus: string,
    comment?: string,
  ): Promise<ExternalIssueSummary> {
    const base = normalizeYouTrackBaseUrl(config.baseUrl);
    const cleanStatus = targetStatus.trim();
    if (!cleanStatus) {
      throw new ServiceHttpError(400, 'Target status is required');
    }
    const stateToken = cleanStatus.includes(' ') ? `{${cleanStatus}}` : cleanStatus;

    const cmdRes = await this.fetchFn(`${base}/api/commands`, {
      method: 'POST',
      headers: this.authHeaders(config),
      body: JSON.stringify({
        query: `State ${stateToken}`,
        issues: [{ idReadable: key }],
        ...(comment && comment.trim() ? { comment: comment.trim() } : {}),
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!cmdRes.ok) {
      const snippet = await readErrorSnippet(cmdRes);
      throw new ServiceHttpError(
        502,
        `YouTrack updateIssueStatus failed with HTTP ${cmdRes.status}${snippet}`,
      );
    }

    return this.getIssue(config, key);
  }
}
