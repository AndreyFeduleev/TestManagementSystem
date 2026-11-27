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
  customFields?: YouTrackCustomField[];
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
    return text ? `: ${text.slice(0, 200)}` : '';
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
      const base = config.baseUrl.replace(/\/+$/, '');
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
    const base = config.baseUrl.replace(/\/+$/, '');
    const res = await this.fetchFn(
      `${base}/api/issues/${encodeURIComponent(key)}?fields=idReadable,summary,customFields(name,value(name))`,
      {
        method: 'GET',
        headers: this.authHeaders(config),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!res.ok) {
      throw new ServiceHttpError(
        502,
        `YouTrack getIssue failed with HTTP ${res.status}`,
      );
    }
    const data = (await res.json()) as YouTrackIssuePayload;
    const idReadable = data.idReadable ?? key;
    return {
      key: idReadable,
      url: `${base}/issue/${encodeURIComponent(idReadable)}`,
      title: data.summary ?? key,
      status: extractYouTrackStatus(data.customFields),
    };
  }

  async createIssue(
    config: TrackerConfig,
    draft: CreateIssueInput,
  ): Promise<ExternalIssueSummary> {
    const base = config.baseUrl.replace(/\/+$/, '');
    const projectKey = (draft.projectKey || config.defaultProjectKey || '').trim();
    if (!projectKey) {
      throw new ServiceHttpError(400, 'YouTrack project key is required');
    }

    const projRes = await this.fetchFn(
      `${base}/api/admin/projects?fields=id,shortName&query=${encodeURIComponent(projectKey)}`,
      {
        method: 'GET',
        headers: this.authHeaders(config),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!projRes.ok) {
      throw new ServiceHttpError(
        502,
        `YouTrack project lookup failed with HTTP ${projRes.status}`,
      );
    }

    const projects = (await projRes.json()) as { id: string; shortName: string }[];
    const match = projects.find(
      (p) => p.shortName.toLowerCase() === projectKey.toLowerCase(),
    );
    if (!match) {
      throw new ServiceHttpError(
        400,
        `YouTrack project '${projectKey}' not found`,
      );
    }

    const createRes = await this.fetchFn(
      `${base}/api/issues?fields=idReadable,summary,customFields(name,value(name))`,
      {
        method: 'POST',
        headers: this.authHeaders(config),
        body: JSON.stringify({
          project: { id: match.id },
          summary: draft.title,
          description: draft.description,
        }),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!createRes.ok) {
      throw new ServiceHttpError(
        502,
        `YouTrack createIssue failed with HTTP ${createRes.status}`,
      );
    }

    const created = (await createRes.json()) as YouTrackIssuePayload;
    const idReadable = created.idReadable ?? '';
    return {
      key: idReadable,
      url: `${base}/issue/${encodeURIComponent(idReadable)}`,
      title: created.summary ?? draft.title,
      status: extractYouTrackStatus(created.customFields),
    };
  }
}
