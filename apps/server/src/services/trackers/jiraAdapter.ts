import type {
  CreateIssueInput,
  ExternalIssueSummary,
  IssueTrackerAdapter,
  TrackerConfig,
} from '@testfed/shared';
import { ServiceHttpError } from '../repositoryService.js';

function normalizeJiraBaseUrl(rawUrl: string): string {
  return rawUrl
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/(browse|rest\/api\/2)$/i, '');
}

async function readErrorSnippet(res: Response): Promise<string> {
  try {
    const text = (await res.text()).trim().replace(/\s+/g, ' ');
    return text ? `: ${text.slice(0, 220)}` : '';
  } catch {
    return '';
  }
}

export class JiraAdapter implements IssueTrackerAdapter {
  readonly provider = 'jira' as const;

  constructor(private readonly fetchFn: typeof fetch = fetch) {}

  private authHeaders(config: TrackerConfig): Record<string, string> {
    const creds = config.credentials.trim();
    const authHeader =
      config.authType === 'basic'
        ? `Basic ${Buffer.from(creds, 'utf8').toString('base64')}`
        : `Bearer ${creds}`;

    return {
      Authorization: authHeader,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
  }

  async testConnection(
    config: TrackerConfig,
  ): Promise<{ ok: boolean; message?: string }> {
    try {
      const base = normalizeJiraBaseUrl(config.baseUrl);
      const res = await this.fetchFn(`${base}/rest/api/2/myself`, {
        method: 'GET',
        headers: this.authHeaders(config),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        const snippet = await readErrorSnippet(res);
        return { ok: false, message: `Jira returned HTTP ${res.status}${snippet}` };
      }
      const data = (await res.json()) as { displayName?: string; name?: string };
      return {
        ok: true,
        message: `Connected as ${data.displayName || data.name || 'Jira user'}`,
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
    const base = normalizeJiraBaseUrl(config.baseUrl);
    const res = await this.fetchFn(
      `${base}/rest/api/2/issue/${encodeURIComponent(key)}?fields=summary,description,status`,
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
        `Jira getIssue failed with HTTP ${res.status}${snippet}`,
      );
    }
    const data = (await res.json()) as {
      key?: string;
      fields?: {
        summary?: string;
        description?: string | null;
        status?: { name?: string };
      };
    };
    const issueKey = data.key ?? key;
    return {
      key: issueKey,
      url: `${base}/browse/${encodeURIComponent(issueKey)}`,
      title: data.fields?.summary ?? key,
      status: data.fields?.status?.name ?? 'Open',
      description: data.fields?.description ?? null,
    };
  }

  async createIssue(
    config: TrackerConfig,
    draft: CreateIssueInput & { issueType?: string },
  ): Promise<ExternalIssueSummary> {
    const base = normalizeJiraBaseUrl(config.baseUrl);
    const projectKey = (draft.projectKey || config.defaultProjectKey || '').trim();
    if (!projectKey) {
      throw new ServiceHttpError(400, 'Jira project key is required');
    }

    const res = await this.fetchFn(`${base}/rest/api/2/issue`, {
      method: 'POST',
      headers: this.authHeaders(config),
      body: JSON.stringify({
        fields: {
          project: { key: projectKey },
          summary: draft.title,
          description: draft.description,
          issuetype: { name: draft.issueType || 'Bug' },
        },
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      const snippet = await readErrorSnippet(res);
      throw new ServiceHttpError(
        502,
        `Jira createIssue failed with HTTP ${res.status}${snippet}`,
      );
    }

    const created = (await res.json()) as { key: string };
    return {
      key: created.key,
      url: `${base}/browse/${encodeURIComponent(created.key)}`,
      title: draft.title,
      status: 'Open',
    };
  }

  async searchIssues(
    config: TrackerConfig,
    query: string,
    limit = 25,
  ): Promise<ExternalIssueSummary[]> {
    const base = normalizeJiraBaseUrl(config.baseUrl);
    const effectiveJql =
      query.trim() ||
      (config.defaultProjectKey
        ? `project = "${config.defaultProjectKey}" ORDER BY updated DESC`
        : 'ORDER BY updated DESC');

    const qs = new URLSearchParams({
      jql: effectiveJql,
      maxResults: String(Math.min(Math.max(limit, 1), 50)),
      fields: 'summary,description,status',
    });

    const res = await this.fetchFn(`${base}/rest/api/2/search?${qs.toString()}`, {
      method: 'GET',
      headers: this.authHeaders(config),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      const snippet = await readErrorSnippet(res);
      throw new ServiceHttpError(
        502,
        `Jira searchIssues failed with HTTP ${res.status}${snippet}`,
      );
    }

    const data = (await res.json()) as {
      issues?: {
        key?: string;
        fields?: {
          summary?: string;
          description?: string | null;
          status?: { name?: string };
        };
      }[];
    };

    return (data.issues ?? [])
      .filter((i) => Boolean(i.key))
      .map((i) => {
        const key = i.key!;
        return {
          key,
          url: `${base}/browse/${encodeURIComponent(key)}`,
          title: i.fields?.summary ?? key,
          status: i.fields?.status?.name ?? 'Open',
          description: i.fields?.description ?? null,
        };
      });
  }

  async updateIssueStatus(
    config: TrackerConfig,
    key: string,
    targetStatus: string,
    comment?: string,
  ): Promise<ExternalIssueSummary> {
    const base = normalizeJiraBaseUrl(config.baseUrl);
    const cleanTarget = targetStatus.trim().toLowerCase();
    if (!cleanTarget) {
      throw new ServiceHttpError(400, 'Target status is required');
    }

    const trRes = await this.fetchFn(
      `${base}/rest/api/2/issue/${encodeURIComponent(key)}/transitions`,
      {
        method: 'GET',
        headers: this.authHeaders(config),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!trRes.ok) {
      const snippet = await readErrorSnippet(trRes);
      throw new ServiceHttpError(
        502,
        `Jira transitions lookup failed with HTTP ${trRes.status}${snippet}`,
      );
    }

    const trData = (await trRes.json()) as {
      transitions?: { id: string; name: string; to?: { name?: string } }[];
    };
    const transitions = trData.transitions ?? [];
    const match = transitions.find(
      (tr) =>
        tr.name.toLowerCase() === cleanTarget ||
        tr.to?.name?.toLowerCase() === cleanTarget,
    );

    if (!match) {
      const available = transitions
        .map((tr) => tr.to?.name || tr.name)
        .filter(Boolean)
        .join(', ');
      throw new ServiceHttpError(
        400,
        `Status '${targetStatus}' is not a valid Jira transition. Available transitions: ${available || 'none'}`,
      );
    }

    const execRes = await this.fetchFn(
      `${base}/rest/api/2/issue/${encodeURIComponent(key)}/transitions`,
      {
        method: 'POST',
        headers: this.authHeaders(config),
        body: JSON.stringify({ transition: { id: match.id } }),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!execRes.ok) {
      const snippet = await readErrorSnippet(execRes);
      throw new ServiceHttpError(
        502,
        `Jira transition failed with HTTP ${execRes.status}${snippet}`,
      );
    }

    if (comment && comment.trim()) {
      const commentRes = await this.fetchFn(
        `${base}/rest/api/2/issue/${encodeURIComponent(key)}/comment`,
        {
          method: 'POST',
          headers: this.authHeaders(config),
          body: JSON.stringify({ body: comment.trim() }),
          signal: AbortSignal.timeout(8000),
        },
      );
      if (!commentRes.ok) {
        const snippet = await readErrorSnippet(commentRes);
        throw new ServiceHttpError(
          502,
          `Jira comment failed with HTTP ${commentRes.status}${snippet}`,
        );
      }
    }

    return this.getIssue(config, key);
  }
}
