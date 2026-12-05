import crypto from 'node:crypto';
import type { Kysely, Transaction } from 'kysely';
import { sql } from 'kysely';
import {
  PrioritySchema,
  TestItemKindSchema,
  TestItemStatusSchema,
  type CsvImportInput,
} from '@testfed/shared';
import type {
  ChecklistItemsTable,
  Database,
  SuitesTable,
  TestStepsTable,
} from '../db/types.js';
import {
  exportTestItemsToCsv,
  parseTestItemsFromCsv,
  type ExportableTestItem,
} from './csvEngine.js';
import {
  allocateProjectCodes,
  ServiceHttpError,
  syncItemTags,
} from './repositoryService.js';
import {
  parseCustomFieldsJson,
  serializeCustomFieldsJson,
} from './libraryService.js';

export function buildSuitePathMap(suites: SuitesTable[]): Map<string, string> {
  const byId = new Map(suites.map((s) => [s.id, s]));
  const cache = new Map<string, string>();

  const getPath = (id: string): string => {
    const cached = cache.get(id);
    if (cached !== undefined) return cached;

    const suite = byId.get(id);
    if (!suite) return '';

    const fullPath = suite.parent_id
      ? `${getPath(suite.parent_id)} / ${suite.title}`
      : suite.title;
    cache.set(id, fullPath);
    return fullPath;
  };

  for (const s of suites) {
    getPath(s.id);
  }
  return cache;
}

export function collectDescendantSuiteIds(
  suites: SuitesTable[],
  rootSuiteId: string,
): string[] {
  const childrenByParent = new Map<string, string[]>();
  for (const s of suites) {
    if (s.parent_id) {
      const list = childrenByParent.get(s.parent_id) ?? [];
      list.push(s.id);
      childrenByParent.set(s.parent_id, list);
    }
  }

  const result: string[] = [rootSuiteId];
  const queue: string[] = [rootSuiteId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const childId of childrenByParent.get(cur) ?? []) {
      result.push(childId);
      queue.push(childId);
    }
  }
  return result;
}

export async function ensureSuitePath(
  trx: Transaction<Database>,
  projectId: string,
  rawPath: string | null,
  suiteKeyCache: Map<string, string>,
): Promise<{ suiteId: string | null; createdCount: number }> {
  if (!rawPath || !rawPath.trim()) {
    return { suiteId: null, createdCount: 0 };
  }

  const segments = rawPath
    .split(/[/>]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  if (segments.length === 0) {
    return { suiteId: null, createdCount: 0 };
  }

  let parentId: string | null = null;
  let createdCount = 0;

  for (const title of segments) {
    const cacheKey = `${parentId ?? 'ROOT'}::${title.toLowerCase()}`;
    const existingId = suiteKeyCache.get(cacheKey);
    if (existingId) {
      parentId = existingId;
      continue;
    }

    const newId = crypto.randomUUID();
    const now = new Date().toISOString();
    await trx
      .insertInto('suites')
      .values({
        id: newId,
        project_id: projectId,
        parent_id: parentId,
        title,
        description: null,
        position: 0,
        created_at: now,
        updated_at: now,
      })
      .execute();

    suiteKeyCache.set(cacheKey, newId);
    parentId = newId;
    createdCount++;
  }

  return { suiteId: parentId, createdCount };
}

export async function loadExportableProjectItems(
  db: Kysely<Database>,
  projectId: string,
  filters: {
    suiteId?: string;
    kind?: string;
    priority?: string;
    status?: string;
    tag?: string;
    q?: string;
  },
): Promise<{
  project: { id: string; key: string; name: string };
  items: ExportableTestItem[];
}> {
  const project = await db
    .selectFrom('projects')
    .select(['id', 'key', 'name'])
    .where('id', '=', projectId)
    .executeTakeFirst();

  if (!project) {
    throw new ServiceHttpError(404, 'Project not found');
  }

  const suites = await db
    .selectFrom('suites')
    .selectAll()
    .where('project_id', '=', projectId)
    .execute();

  const suitePathMap = buildSuitePathMap(suites);

  let query = db
    .selectFrom('test_items')
    .selectAll()
    .where('project_id', '=', projectId)
    .where('deleted_at', 'is', null);

  if (filters.suiteId === 'root') {
    query = query.where('suite_id', 'is', null);
  } else if (filters.suiteId) {
    const suiteIds = collectDescendantSuiteIds(suites, filters.suiteId);
    query = query.where('suite_id', 'in', suiteIds);
  }

  if (filters.kind) {
    query = query.where('kind', '=', TestItemKindSchema.parse(filters.kind));
  }
  if (filters.priority) {
    query = query.where('priority', '=', PrioritySchema.parse(filters.priority));
  }
  if (filters.status) {
    query = query.where('status', '=', TestItemStatusSchema.parse(filters.status));
  }

  if (filters.tag && filters.tag.trim().length > 0) {
    const normalizedTag = filters.tag.trim().toLowerCase();
    query = query.where((eb) =>
      eb.exists(
        eb
          .selectFrom('test_item_tags')
          .innerJoin('tags', 'tags.id', 'test_item_tags.tag_id')
          .select('test_item_tags.test_item_id')
          .whereRef('test_item_tags.test_item_id', '=', 'test_items.id')
          .where('tags.project_id', '=', projectId)
          .where('tags.name', '=', normalizedTag),
      ),
    );
  }

  if (filters.q && filters.q.trim().length > 0) {
    const pattern = `%${filters.q.trim().toLowerCase()}%`;
    query = query.where((eb) =>
      eb.or([
        eb(sql`LOWER(test_items.title)`, 'like', pattern),
        eb(sql`LOWER(test_items.code)`, 'like', pattern),
      ]),
    );
  }

  const items = await query
    .orderBy('position', 'asc')
    .orderBy('created_at', 'asc')
    .execute();

  if (items.length === 0) {
    return { project, items: [] };
  }

  const itemIds = items.map((i) => i.id);
  const [steps, checklistItems, tagLinks] = await Promise.all([
    db
      .selectFrom('test_steps')
      .selectAll()
      .where('test_item_id', 'in', itemIds)
      .orderBy('position', 'asc')
      .execute(),
    db
      .selectFrom('checklist_items')
      .selectAll()
      .where('test_item_id', 'in', itemIds)
      .orderBy('position', 'asc')
      .execute(),
    db
      .selectFrom('test_item_tags')
      .innerJoin('tags', 'tags.id', 'test_item_tags.tag_id')
      .select(['test_item_tags.test_item_id as itemId', 'tags.name as name'])
      .where('test_item_tags.test_item_id', 'in', itemIds)
      .orderBy('tags.name', 'asc')
      .execute(),
  ]);

  const stepsByItem = new Map<string, TestStepsTable[]>();
  for (const s of steps) {
    const list = stepsByItem.get(s.test_item_id) ?? [];
    list.push(s);
    stepsByItem.set(s.test_item_id, list);
  }

  const checklistByItem = new Map<string, ChecklistItemsTable[]>();
  for (const c of checklistItems) {
    const list = checklistByItem.get(c.test_item_id) ?? [];
    list.push(c);
    checklistByItem.set(c.test_item_id, list);
  }

  const tagsByItem = new Map<string, string[]>();
  for (const tl of tagLinks) {
    const list = tagsByItem.get(tl.itemId) ?? [];
    list.push(tl.name);
    tagsByItem.set(tl.itemId, list);
  }

  const exportables: ExportableTestItem[] = items.map((item) => ({
    code: item.code,
    kind: item.kind,
    suitePath: item.suite_id ? (suitePathMap.get(item.suite_id) ?? null) : null,
    title: item.title,
    description: item.description,
    preconditions: item.preconditions,
    priority: item.priority,
    status: item.status,
    automationStatus: item.automation_status,
    tags: tagsByItem.get(item.id) ?? [],
    steps: (stepsByItem.get(item.id) ?? []).map((s) => ({
      action: s.action,
      expectedResult: s.expected_result,
    })),
    checklistItems: (checklistByItem.get(item.id) ?? []).map((c) => ({
      section: c.section,
      title: c.title,
      expectedHint: c.expected_hint,
    })),
    customFields: parseCustomFieldsJson(item.custom_fields_json),
  }));

  return { project, items: exportables };
}

export async function exportProjectCsv(
  db: Kysely<Database>,
  projectId: string,
  filters: {
    suiteId?: string;
    kind?: string;
    priority?: string;
    status?: string;
    tag?: string;
    q?: string;
  },
): Promise<{ projectKey: string; csvText: string }> {
  const { project, items } = await loadExportableProjectItems(db, projectId, filters);
  return {
    projectKey: project.key,
    csvText: exportTestItemsToCsv(items),
  };
}

export type ImportableTestItem = {
  code?: string | null;
  kind: 'case' | 'checklist';
  suitePath: string | null;
  title: string;
  description: string | null;
  preconditions: string | null;
  priority: 'critical' | 'high' | 'medium' | 'low';
  status: 'draft' | 'active' | 'deprecated';
  automationStatus: 'manual' | 'automated';
  tags: string[];
  steps: { action: string; expectedResult: string }[];
  checklistItems: { section: string | null; title: string; expectedHint: string | null }[];
  customFields?: Record<string, string | boolean | null>;
};

export async function importProjectCsv(
  db: Kysely<Database>,
  projectId: string,
  actorUserId: string | null,
  input: CsvImportInput,
): Promise<{
  createdCases: number;
  createdChecklists: number;
  updatedItems: number;
  createdSuites: number;
  warnings: string[];
}> {
  const parsed = parseTestItemsFromCsv(input.csvText, {
    delimiter: input.delimiter,
    columnMap: input.columnMap,
    defaultKind: input.defaultKind,
    defaultSuitePath: input.defaultSuitePath,
    defaultPriority: input.defaultPriority,
    rowMode: input.rowMode,
    defaultChecklistTitle: input.defaultChecklistTitle,
    mergeToDescription: input.mergeToDescription,
    splitMultilineSteps: input.splitMultilineSteps,
  });

  if (parsed.errors.length > 0) {
    throw new ServiceHttpError(400, parsed.errors.join('; '));
  }

  return persistImportedTestItems(db, projectId, actorUserId, input.mode, parsed.items, parsed.warnings);
}

export async function persistImportedTestItems(
  db: Kysely<Database>,
  projectId: string,
  actorUserId: string | null,
  mode: 'create' | 'upsert',
  items: ImportableTestItem[],
  warnings: string[] = [],
): Promise<{
  createdCases: number;
  createdChecklists: number;
  updatedItems: number;
  createdSuites: number;
  warnings: string[];
}> {
  const project = await db
    .selectFrom('projects')
    .select('id')
    .where('id', '=', projectId)
    .executeTakeFirst();

  if (!project) {
    throw new ServiceHttpError(404, 'Project not found');
  }

  return db.transaction().execute(async (trx) => {
    const existingSuites = await trx
      .selectFrom('suites')
      .selectAll()
      .where('project_id', '=', projectId)
      .execute();

    const suiteKeyCache = new Map<string, string>();
    for (const s of existingSuites) {
      suiteKeyCache.set(`${s.parent_id ?? 'ROOT'}::${s.title.toLowerCase()}`, s.id);
    }

    const existingItemsByCode = new Map<string, { id: string; kind: string }>();
    if (mode === 'upsert') {
      const existingItems = await trx
        .selectFrom('test_items')
        .select(['id', 'code', 'kind'])
        .where('project_id', '=', projectId)
        .where('deleted_at', 'is', null)
        .execute();

      for (const item of existingItems) {
        existingItemsByCode.set(item.code.toUpperCase(), { id: item.id, kind: item.kind });
      }
    }

    const toCreate: ImportableTestItem[] = [];
    const toUpdate: { existingId: string; item: ImportableTestItem }[] = [];

    for (const item of items) {
      const match =
        mode === 'upsert' && item.code
          ? existingItemsByCode.get(item.code.toUpperCase())
          : undefined;
      if (match && match.kind === item.kind) {
        toUpdate.push({ existingId: match.id, item });
      } else {
        toCreate.push(item);
      }
    }

    let createdSuites = 0;
    let createdCases = 0;
    let createdChecklists = 0;
    let updatedItems = 0;
    const now = new Date().toISOString();

    for (const entry of toUpdate) {
      const { existingId, item } = entry;
      const suiteRes = await ensureSuitePath(trx, projectId, item.suitePath, suiteKeyCache);
      createdSuites += suiteRes.createdCount;

      const updates: {
        suite_id?: string | null;
        title: string;
        description: string | null;
        preconditions: string | null;
        priority: typeof item.priority;
        status: typeof item.status;
        automation_status: typeof item.automationStatus;
        custom_fields_json?: string | null;
        updated_by: string | null;
        updated_at: string;
      } = {
        title: item.title,
        description: item.description,
        preconditions: item.preconditions,
        priority: item.priority,
        status: item.status,
        automation_status: item.automationStatus,
        ...(item.customFields !== undefined
          ? { custom_fields_json: serializeCustomFieldsJson(item.customFields) }
          : {}),
        updated_by: actorUserId,
        updated_at: now,
      };
      if (item.suitePath !== null) {
        updates.suite_id = suiteRes.suiteId;
      }

      await trx.updateTable('test_items').set(updates).where('id', '=', existingId).execute();

      if (item.kind === 'case') {
        await trx.deleteFrom('test_steps').where('test_item_id', '=', existingId).execute();
        if (item.steps.length > 0) {
          await trx
            .insertInto('test_steps')
            .values(
              item.steps.map((s, idx) => ({
                id: crypto.randomUUID(),
                test_item_id: existingId,
                position: idx,
                action: s.action,
                expected_result: s.expectedResult,
              })),
            )
            .execute();
        }
      } else {
        await trx.deleteFrom('checklist_items').where('test_item_id', '=', existingId).execute();
        if (item.checklistItems.length > 0) {
          await trx
            .insertInto('checklist_items')
            .values(
              item.checklistItems.map((c, idx) => ({
                id: crypto.randomUUID(),
                test_item_id: existingId,
                section: c.section,
                position: idx,
                title: c.title,
                expected_hint: c.expectedHint,
              })),
            )
            .execute();
        }
      }

      await syncItemTags(trx, projectId, existingId, item.tags);
      updatedItems++;
    }

    const codes = await allocateProjectCodes(trx, projectId, toCreate.length);

    for (let idx = 0; idx < toCreate.length; idx++) {
      const item = toCreate[idx]!;
      const suiteRes = await ensureSuitePath(trx, projectId, item.suitePath, suiteKeyCache);
      createdSuites += suiteRes.createdCount;

      const newId = crypto.randomUUID();
      await trx
        .insertInto('test_items')
        .values({
          id: newId,
          project_id: projectId,
          suite_id: suiteRes.suiteId,
          code: codes[idx]!,
          kind: item.kind,
          title: item.title,
          description: item.description,
          preconditions: item.preconditions,
          priority: item.priority,
          status: item.status,
          automation_status: item.automationStatus,
          position: idx,
          custom_fields_json: serializeCustomFieldsJson(item.customFields),
          deleted_at: null,
          created_by: actorUserId,
          updated_by: actorUserId,
          created_at: now,
          updated_at: now,
        })
        .execute();

      if (item.kind === 'case' && item.steps.length > 0) {
        await trx
          .insertInto('test_steps')
          .values(
            item.steps.map((s, sIdx) => ({
              id: crypto.randomUUID(),
              test_item_id: newId,
              position: sIdx,
              action: s.action,
              expected_result: s.expectedResult,
            })),
          )
          .execute();
      }

      if (item.kind === 'checklist' && item.checklistItems.length > 0) {
        await trx
          .insertInto('checklist_items')
          .values(
            item.checklistItems.map((c, cIdx) => ({
              id: crypto.randomUUID(),
              test_item_id: newId,
              section: c.section,
              position: cIdx,
              title: c.title,
              expected_hint: c.expectedHint,
            })),
          )
          .execute();
      }

      await syncItemTags(trx, projectId, newId, item.tags);

      if (item.kind === 'case') createdCases++;
      else createdChecklists++;
    }

    return {
      createdCases,
      createdChecklists,
      updatedItems,
      createdSuites,
      warnings,
    };
  });
}
