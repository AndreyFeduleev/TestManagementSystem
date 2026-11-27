import type {
  CreateIssueInput,
  ExternalIssueSummary,
  IssueTrackerAdapter,
  TrackerConfig,
} from '@testfed/shared';
import { ServiceHttpError } from '../repositoryService.js';

async function readErrorSnippet(res: Response): Promise<string> {
  try {
    const text = (await res.text()).trim().replace(/\s+/g, ' ');
    return text ? `: ${text.slice(0, 200)}` : '';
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
      const base = config.baseUrl.replace(/\/+$/, '');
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
    const base = config.baseUrl.replace(/\/+$/, '');
    const res = await this.fetchFn(
      `${base}/rest/api/2/issue/${encodeURIComponent(key)}?fields=summary,status`,
      {
        method: 'GET',
        headers: this.authHeaders(config),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!res.ok) {
      throw new ServiceHttpError(
        502,
        `Jira getIssue failed with HTTP ${res.status}`,
      );
    }
    const data = (await res.json()) as {
      key?: string;
      fields?: { summary?: string; status?: { name?: string } };
    };
    const issueKey = data.key ?? key;
    return {
      key: issueKey,
      url: `${base}/browse/${encodeURIComponent(issueKey)}`,
      title: data.fields?.summary ?? key,
      status: data.fields?.status?.name ?? 'Open',
    };
  }

  async createIssue(
    config: TrackerConfig,
    draft: CreateIssueInput & { issueType?: string },
  ): Promise<ExternalIssueSummary> {
    const base = config.baseUrl.replace(/\/+$/, '');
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
      throw new ServiceHttpError(
        502,
        `Jira createIssue failed with HTTP ${res.status}`,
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
}
