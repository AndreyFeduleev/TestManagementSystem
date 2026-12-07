import type {
  CreateIssueInput,
  ExternalIssueSummary,
  IssueTrackerAdapter,
  RemoteTrackerFieldMeta,
  TrackerConfig,
  TrackerCustomFieldInput,
  TrackerCustomFieldType,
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

interface YouTrackRawBundleValue {
  name?: string;
  login?: string;
  fullName?: string;
  users?: Array<{ login?: string; fullName?: string }>;
}

interface YouTrackRawProjectCustomField {
  canBeEmpty?: boolean;
  defaultValues?: Array<{ name?: string; login?: string }>;
  field?: { name?: string; fieldType?: { id?: string; valueType?: string } };
  bundle?: { values?: YouTrackRawBundleValue[] };
}

interface YouTrackRawIssueCustomField {
  $type?: string;
  name?: string;
  projectCustomField?: YouTrackRawProjectCustomField;
}

function inferYouTrackRawType(valType: string, typeId: string): string {
  const isMulti = /\*/.test(typeId) || /multi/i.test(typeId);
  switch (valType) {
    case 'state':
      return 'StateIssueCustomField';
    case 'ownedField':
      return isMulti ? 'MultiOwnedIssueCustomField' : 'SingleOwnedIssueCustomField';
    case 'user':
      return isMulti ? 'MultiUserIssueCustomField' : 'SingleUserIssueCustomField';
    case 'version':
      return isMulti ? 'MultiVersionIssueCustomField' : 'SingleVersionIssueCustomField';
    case 'build':
      return isMulti ? 'MultiBuildIssueCustomField' : 'SingleBuildIssueCustomField';
    case 'text':
      return 'TextIssueCustomField';
    case 'string':
    case 'integer':
    case 'float':
    case 'date':
    case 'period':
      return 'SimpleIssueCustomField';
    case 'enum':
    default:
      return isMulti ? 'MultiEnumIssueCustomField' : 'SingleEnumIssueCustomField';
  }
}

function mapRawTypeToTrackerType(rawType: string, valType: string, typeId: string): TrackerCustomFieldType {
  if (/MultiEnum/i.test(rawType)) return 'multi_enum';
  if (/MultiOwned/i.test(rawType)) return 'multi_owned';
  if (/SingleOwned/i.test(rawType) || valType === 'ownedField') return 'owned';
  if (/State/i.test(rawType) || valType === 'state') return 'state';
  if (/MultiUser/i.test(rawType)) return 'multi_user';
  if (/SingleUser/i.test(rawType) || valType === 'user') return 'user';
  if (/MultiVersion/i.test(rawType)) return 'multi_version';
  if (/SingleVersion/i.test(rawType) || valType === 'version') return 'version';
  if (/Build/i.test(rawType) || valType === 'build') return 'build';
  if (/Text|Simple/i.test(rawType)) return 'text';
  if (valType === 'enum' && (/\*/.test(typeId) || /multi/i.test(typeId))) return 'multi_enum';
  if (valType === 'string' || valType === 'text' || valType === 'integer' || valType === 'float') return 'text';
  if (valType === 'date') return 'date';
  if (valType === 'period') return 'period';
  return 'enum';
}

function mapYouTrackCustomFields(
  fields?: TrackerCustomFieldInput[],
  metaByName?: Map<string, RemoteTrackerFieldMeta>,
) {
  if (!fields || fields.length === 0) return undefined;
  return fields.map((f) => {
    const meta = metaByName?.get(f.name.toLowerCase());
    const rawType = f.rawType || meta?.rawType;
    const splitValues = () =>
      f.value
        .split(',')
        .map((v) => v.trim())
        .filter((v) => v.length > 0);

    if (rawType) {
      if (/^MultiUser/i.test(rawType)) {
        return {
          $type: rawType,
          name: f.name,
          value: splitValues().map((login) => ({ login })),
        };
      }
      if (/^Multi/i.test(rawType)) {
        return {
          $type: rawType,
          name: f.name,
          value: splitValues().map((name) => ({ name })),
        };
      }
      if (/^SingleUser/i.test(rawType)) {
        return {
          $type: rawType,
          name: f.name,
          value: { login: f.value },
        };
      }
      if (/^TextIssue/i.test(rawType)) {
        return {
          $type: rawType,
          name: f.name,
          value: { text: f.value },
        };
      }
      if (/^Simple/i.test(rawType)) {
        return {
          $type: rawType,
          name: f.name,
          value: f.value,
        };
      }
      return {
        $type: rawType,
        name: f.name,
        value: { name: f.value },
      };
    }

    switch (f.type) {
      case 'multi_enum':
      case 'multi_owned':
      case 'multi_version':
        return {
          $type: f.type === 'multi_owned' ? 'MultiOwnedIssueCustomField' : f.type === 'multi_version' ? 'MultiVersionIssueCustomField' : 'MultiEnumIssueCustomField',
          name: f.name,
          value: splitValues().map((name) => ({ name })),
        };
      case 'multi_user':
        return {
          $type: 'MultiUserIssueCustomField',
          name: f.name,
          value: splitValues().map((login) => ({ login })),
        };
      case 'user':
        return {
          $type: 'SingleUserIssueCustomField',
          name: f.name,
          value: { login: f.value },
        };
      case 'owned':
        return {
          $type: 'SingleOwnedIssueCustomField',
          name: f.name,
          value: { name: f.value },
        };
      case 'state':
        return {
          $type: 'StateIssueCustomField',
          name: f.name,
          value: { name: f.value },
        };
      case 'version':
        return {
          $type: 'SingleVersionIssueCustomField',
          name: f.name,
          value: { name: f.value },
        };
      case 'build':
        return {
          $type: 'SingleBuildIssueCustomField',
          name: f.name,
          value: { name: f.value },
        };
      case 'text':
        return {
          $type: 'SimpleIssueCustomField',
          name: f.name,
          value: f.value,
        };
      case 'enum':
      default:
        return {
          $type: 'SingleEnumIssueCustomField',
          name: f.name,
          value: { name: f.value },
        };
    }
  });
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
    let metaByName: Map<string, RemoteTrackerFieldMeta> | undefined;
    if (draft.customFields?.some((f) => !f.rawType)) {
      const fieldsMeta = await this.getRequiredFields(config, projectKey);
      metaByName = new Map(fieldsMeta.map((m) => [m.name.toLowerCase(), m]));
    }
    const customFieldsPayload = mapYouTrackCustomFields(draft.customFields, metaByName);

    const createRes = await this.fetchFn(
      `${base}/api/issues?fields=idReadable,summary,description,customFields(name,value(name))`,
      {
        method: 'POST',
        headers: this.authHeaders(config),
        body: JSON.stringify({
          project: { id: projectId },
          summary: draft.title,
          description: draft.description,
          ...(customFieldsPayload ? { customFields: customFieldsPayload } : {}),
        }),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!createRes.ok) {
      const rawText = (await createRes.text()).trim();
      if (createRes.status === 400 && rawText) {
        try {
          const parsed = JSON.parse(rawText) as {
            error?: string;
            error_description?: string;
            error_field?: string;
          };
          if (parsed.error_field) {
            throw new ServiceHttpError(
              400,
              `YouTrack requires field "${parsed.error_field}": ${parsed.error_description || parsed.error || 'Field required'}`,
              { missingField: parsed.error_field },
            );
          }
        } catch (err) {
          if (err instanceof ServiceHttpError) throw err;
        }
      }
      const snippet = rawText ? `: ${rawText.replace(/\s+/g, ' ').slice(0, 220)}` : '';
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

  private normalizeFieldRows(
    rows: Array<{
      rawType?: string;
      name?: string;
      pcf?: YouTrackRawProjectCustomField;
    }>,
  ): RemoteTrackerFieldMeta[] {
    const seen = new Set<string>();
    const result: RemoteTrackerFieldMeta[] = [];

    for (const row of rows) {
      const name = (row.name || row.pcf?.field?.name || '').trim();
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());

      const valType = row.pcf?.field?.fieldType?.valueType ?? '';
      const typeId = row.pcf?.field?.fieldType?.id ?? '';
      const rawType = row.rawType || inferYouTrackRawType(valType, typeId);
      const mappedType = mapRawTypeToTrackerType(rawType, valType, typeId);

      const isUserField = mappedType === 'user' || mappedType === 'multi_user';
      const optSet = new Set<string>();
      for (const v of row.pcf?.bundle?.values ?? []) {
        if (isUserField) {
          if (v.login?.trim()) optSet.add(v.login.trim());
          for (const u of v.users ?? []) {
            if (u.login?.trim()) optSet.add(u.login.trim());
          }
        } else {
          const label = (v.name || v.login || '').trim();
          if (label) optSet.add(label);
        }
      }

      const firstDef = row.pcf?.defaultValues?.[0];
      const defaultValue = firstDef
        ? (isUserField ? (firstDef.login || '').trim() : (firstDef.name || firstDef.login || '').trim()) || undefined
        : undefined;

      result.push({
        name,
        required: row.pcf?.canBeEmpty === false,
        type: mappedType,
        rawType,
        ...(defaultValue ? { defaultValue } : {}),
        options: Array.from(optSet),
      });
    }

    return result.sort((a, b) => {
      if (a.required !== b.required) return Number(b.required) - Number(a.required);
      return a.name.localeCompare(b.name);
    });
  }

  async getRequiredFields(
    config: TrackerConfig,
    projectKey?: string,
  ): Promise<RemoteTrackerFieldMeta[]> {
    const base = normalizeYouTrackBaseUrl(config.baseUrl);
    const key = (projectKey || config.defaultProjectKey || '').trim();
    if (!key) return [];

    try {
      const projectId = await this.resolveProjectId(base, config, key);

      // 1. Admin endpoint (works when token has Project Admin rights)
      const adminRes = await this.fetchFn(
        `${base}/api/admin/projects/${encodeURIComponent(projectId)}/customFields?fields=canBeEmpty,defaultValues(name,login),field(name,fieldType(id,valueType)),bundle(values(name,login,fullName,users(login)))&$top=100`,
        { method: 'GET', headers: this.authHeaders(config), signal: AbortSignal.timeout(8000) },
      );
      if (adminRes.ok) {
        const rows = (await adminRes.json()) as YouTrackRawProjectCustomField[];
        if (Array.isArray(rows) && rows.length > 0) {
          return this.normalizeFieldRows(rows.map((pcf) => ({ name: pcf.field?.name, pcf })));
        }
      }

      // 2. Fallback for standard QA tokens: inspect customFields on recent project issues
      const cfFields =
        'customFields($type,name,projectCustomField(canBeEmpty,defaultValues(name,login),field(name,fieldType(id,valueType)),bundle(values(name,login,fullName,users(login)))))';
      const issuesRes = await this.fetchFn(
        `${base}/api/issues?query=${encodeURIComponent(`project: {${key}}`)}&$top=3&fields=${encodeURIComponent(cfFields)}`,
        { method: 'GET', headers: this.authHeaders(config), signal: AbortSignal.timeout(8000) },
      );
      if (issuesRes.ok) {
        const issues = (await issuesRes.json()) as Array<{ customFields?: YouTrackRawIssueCustomField[] }>;
        const firstWithFields = issues.find((i) => Array.isArray(i.customFields) && i.customFields.length > 0);
        if (firstWithFields?.customFields) {
          return this.normalizeFieldRows(
            firstWithFields.customFields.map((cf) => ({
              rawType: cf.$type,
              name: cf.name,
              pcf: cf.projectCustomField,
            })),
          );
        }
      }

      // 3. Fallback when project has 0 issues yet: create & immediately delete a temporary draft
      const draftRes = await this.fetchFn(
        `${base}/api/users/me/drafts?fields=${encodeURIComponent(`id,${cfFields}`)}`,
        {
          method: 'POST',
          headers: this.authHeaders(config),
          body: JSON.stringify({ project: { id: projectId } }),
          signal: AbortSignal.timeout(8000),
        },
      );
      if (draftRes.ok) {
        const draft = (await draftRes.json()) as {
          id?: string;
          customFields?: YouTrackRawIssueCustomField[];
        };
        if (draft.id) {
          await this.fetchFn(`${base}/api/users/me/drafts/${encodeURIComponent(draft.id)}`, {
            method: 'DELETE',
            headers: this.authHeaders(config),
            signal: AbortSignal.timeout(5000),
          }).catch(() => undefined);
        }
        if (Array.isArray(draft.customFields) && draft.customFields.length > 0) {
          return this.normalizeFieldRows(
            draft.customFields.map((cf) => ({
              rawType: cf.$type,
              name: cf.name,
              pcf: cf.projectCustomField,
            })),
          );
        }
      }

      return [];
    } catch {
      return [];
    }
  }
}
