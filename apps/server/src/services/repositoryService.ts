import crypto from 'node:crypto';
import type { Kysely, Transaction } from 'kysely';
import type { CopySuiteInput, CopyTestItemInput } from '@testfed/shared';
import type {
  ChecklistItemsTable,
  Database,
  IssueLinksTable,
  SuitesTable,
  TestItemsTable,
  TestStepsTable,
} from '../db/types.js';
import { parseCustomFieldsJson, parseSharedStepsJson } from './libraryService.js';

type DbLike = Kysely<Database> | Transaction<Database>;

export class ServiceHttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export interface TestItemDetail {
  id: string;
  projectId: string;
  suiteId: string | null;
  code: string;
  kind: TestItemsTable['kind'];
  title: string;
  description: string | null;
  preconditions: string | null;
  priority: TestItemsTable['priority'];
  status: TestItemsTable['status'];
  automationStatus: TestItemsTable['automation_status'];
  position: number;
  deletedAt: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  tags: string[];
  customFields: Record<string, string | boolean>;
  steps: {
    id: string;
    position: number;
    action: string;
    expectedResult: string;
    sharedStepId: string | null;
    sharedStepTitle: string | null;
    sharedStepSteps?: { action: string; expectedResult: string }[];
  }[];
  checklistItems: {
    id: string;
    section: string | null;
    position: number;
    title: string;
    expectedHint: string | null;
  }[];
  issueLinks: {
    id: string;
    provider: IssueLinksTable['provider'];
    externalKey: string;
    externalUrl: string | null;
    cachedTitle: string | null;
    cachedStatus: string | null;
  }[];
  attachments: {
    id: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    createdAt: string;
    url: string;
  }[];
}

export async function allocateProjectCodes(
  trx: Transaction<Database>,
  projectId: string,
  count: number,
): Promise<string[]> {
  if (count <= 0) return [];

  const project = await trx
    .selectFrom('projects')
    .select(['id', 'key', 'next_item_seq'])
    .where('id', '=', projectId)
    .executeTakeFirst();

  if (!project) {
    throw new ServiceHttpError(404, 'Project not found');
  }

  const startSeq = project.next_item_seq;
  await trx
    .updateTable('projects')
    .set({
      next_item_seq: startSeq + count,
      updated_at: new Date().toISOString(),
    })
    .where('id', '=', projectId)
    .execute();

  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    codes.push(`${project.key}-${startSeq + i}`);
  }
  return codes;
}

export async function syncItemTags(
  trx: Transaction<Database>,
  projectId: string,
  itemId: string,
  rawTags: string[],
): Promise<void> {
  const normalized = Array.from(
    new Set(
      rawTags
        .map((t) => t.trim().toLowerCase())
        .filter((t) => t.length > 0),
    ),
  );

  await trx.deleteFrom('test_item_tags').where('test_item_id', '=', itemId).execute();

  if (normalized.length === 0) {
    return;
  }

  const existingTags = await trx
    .selectFrom('tags')
    .select(['id', 'name'])
    .where('project_id', '=', projectId)
    .where('name', 'in', normalized)
    .execute();

  const tagMap = new Map(existingTags.map((t) => [t.name, t.id]));

  for (const name of normalized) {
    let tagId = tagMap.get(name);
    if (!tagId) {
      tagId = crypto.randomUUID();
      await trx
        .insertInto('tags')
        .values({ id: tagId, project_id: projectId, name })
        .execute();
      tagMap.set(name, tagId);
    }

    await trx
      .insertInto('test_item_tags')
      .values({ test_item_id: itemId, tag_id: tagId })
      .execute();
  }
}

export async function getTestItemDetail(
  db: DbLike,
  itemId: string,
): Promise<TestItemDetail | null> {
  const row = await db
    .selectFrom('test_items')
    .selectAll()
    .where('id', '=', itemId)
    .executeTakeFirst();

  if (!row) {
    return null;
  }

  const [steps, checklistItems, tagRows, issueRows, attachmentRows] = await Promise.all([
    db
      .selectFrom('test_steps')
      .selectAll()
      .where('test_item_id', '=', itemId)
      .orderBy('position', 'asc')
      .execute(),
    db
      .selectFrom('checklist_items')
      .selectAll()
      .where('test_item_id', '=', itemId)
      .orderBy('position', 'asc')
      .execute(),
    db
      .selectFrom('test_item_tags')
      .innerJoin('tags', 'tags.id', 'test_item_tags.tag_id')
      .select('tags.name as name')
      .where('test_item_tags.test_item_id', '=', itemId)
      .orderBy('tags.name', 'asc')
      .execute(),
    db
      .selectFrom('issue_links')
      .selectAll()
      .where('test_item_id', '=', itemId)
      .orderBy('created_at', 'asc')
      .execute(),
    db
      .selectFrom('attachments')
      .selectAll()
      .where('test_item_id', '=', itemId)
      .orderBy('created_at', 'asc')
      .execute(),
  ]);

  const sharedStepIds = Array.from(
    new Set(
      steps.map((s) => s.shared_step_id).filter((id): id is string => Boolean(id)),
    ),
  );
  const sharedStepsMap = new Map<
    string,
    { title: string; steps: { action: string; expectedResult: string }[] }
  >();
  if (sharedStepIds.length > 0) {
    const sharedRows = await db
      .selectFrom('shared_steps')
      .select(['id', 'title', 'steps_json'])
      .where('id', 'in', sharedStepIds)
      .execute();
    for (const sr of sharedRows) {
      sharedStepsMap.set(sr.id, {
        title: sr.title,
        steps: parseSharedStepsJson(sr.steps_json),
      });
    }
  }

  return {
    id: row.id,
    projectId: row.project_id,
    suiteId: row.suite_id,
    code: row.code,
    kind: row.kind,
    title: row.title,
    description: row.description,
    preconditions: row.preconditions,
    priority: row.priority,
    status: row.status,
    automationStatus: row.automation_status,
    position: row.position,
    deletedAt: row.deleted_at,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    tags: tagRows.map((t) => t.name),
    customFields: parseCustomFieldsJson(row.custom_fields_json),
    steps: steps.map((s) => {
      const shared = s.shared_step_id ? sharedStepsMap.get(s.shared_step_id) : undefined;
      return {
        id: s.id,
        position: s.position,
        action: shared ? shared.title : s.action,
        expectedResult: s.expected_result,
        sharedStepId: s.shared_step_id ?? null,
        sharedStepTitle: shared?.title ?? null,
        ...(shared ? { sharedStepSteps: shared.steps } : {}),
      };
    }),
    checklistItems: checklistItems.map((c) => ({
      id: c.id,
      section: c.section,
      position: c.position,
      title: c.title,
      expectedHint: c.expected_hint,
    })),
    issueLinks: issueRows.map((l) => ({
      id: l.id,
      provider: l.provider,
      externalKey: l.external_key,
      externalUrl: l.external_url,
      cachedTitle: l.cached_title,
      cachedStatus: l.cached_status,
    })),
    attachments: attachmentRows.map((a) => ({
      id: a.id,
      fileName: a.file_name,
      mimeType: a.mime_type,
      sizeBytes: a.size_bytes,
      createdAt: a.created_at,
      url: `/api/v1/attachments/${a.id}/content`,
    })),
  };
}

export async function wouldCreateSuiteCycle(
  db: DbLike,
  projectId: string,
  suiteId: string,
  newParentId: string | null,
): Promise<boolean> {
  if (!newParentId) return false;
  if (newParentId === suiteId) return true;

  const suites = await db
    .selectFrom('suites')
    .select(['id', 'parent_id'])
    .where('project_id', '=', projectId)
    .execute();

  const parentById = new Map(suites.map((s) => [s.id, s.parent_id]));
  let cursor: string | null | undefined = newParentId;
  const visited = new Set<string>();

  while (cursor) {
    if (cursor === suiteId) return true;
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    cursor = parentById.get(cursor);
  }

  return false;
}

export async function copyTestItem(
  db: Kysely<Database>,
  sourceItemId: string,
  actorUserId: string | null,
  options: CopyTestItemInput,
): Promise<TestItemDetail> {
  const newItemId = await db.transaction().execute(async (trx) => {
    const source = await trx
      .selectFrom('test_items')
      .selectAll()
      .where('id', '=', sourceItemId)
      .where('deleted_at', 'is', null)
      .executeTakeFirst();

    if (!source) {
      throw new ServiceHttpError(404, 'Test item not found');
    }

    const targetProjectId = options.targetProjectId ?? source.project_id;
    const targetSuiteId =
      options.targetSuiteId !== undefined ? options.targetSuiteId : source.suite_id;

    if (targetSuiteId) {
      const targetSuite = await trx
        .selectFrom('suites')
        .select('id')
        .where('id', '=', targetSuiteId)
        .where('project_id', '=', targetProjectId)
        .executeTakeFirst();
      if (!targetSuite) {
        throw new ServiceHttpError(400, 'Target suite does not belong to target project');
      }
    }

    const [code] = await allocateProjectCodes(trx, targetProjectId, 1);
    if (!code) {
      throw new ServiceHttpError(500, 'Failed to allocate test item code');
    }

    const sameLocation =
      targetProjectId === source.project_id && targetSuiteId === source.suite_id;
    const title = options.title ?? (sameLocation ? `${source.title} (Copy)` : source.title);

    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    await trx
      .insertInto('test_items')
      .values({
        id,
        project_id: targetProjectId,
        suite_id: targetSuiteId,
        code,
        kind: source.kind,
        title,
        description: source.description,
        preconditions: source.preconditions,
        priority: source.priority,
        status: source.status,
        automation_status: source.automation_status,
        position: source.position + 1,
        deleted_at: null,
        created_by: actorUserId,
        updated_by: actorUserId,
        created_at: now,
        updated_at: now,
      })
      .execute();

    if (source.kind === 'case') {
      const steps = await trx
        .selectFrom('test_steps')
        .selectAll()
        .where('test_item_id', '=', source.id)
        .orderBy('position', 'asc')
        .execute();

      if (steps.length > 0) {
        await trx
          .insertInto('test_steps')
          .values(
            steps.map((s) => ({
              id: crypto.randomUUID(),
              test_item_id: id,
              position: s.position,
              action: s.action,
              expected_result: s.expected_result,
            })),
          )
          .execute();
      }
    } else {
      const items = await trx
        .selectFrom('checklist_items')
        .selectAll()
        .where('test_item_id', '=', source.id)
        .orderBy('position', 'asc')
        .execute();

      if (items.length > 0) {
        await trx
          .insertInto('checklist_items')
          .values(
            items.map((c) => ({
              id: crypto.randomUUID(),
              test_item_id: id,
              section: c.section,
              position: c.position,
              title: c.title,
              expected_hint: c.expected_hint,
            })),
          )
          .execute();
      }
    }

    const sourceTags = await trx
      .selectFrom('test_item_tags')
      .innerJoin('tags', 'tags.id', 'test_item_tags.tag_id')
      .select('tags.name as name')
      .where('test_item_tags.test_item_id', '=', source.id)
      .execute();

    await syncItemTags(
      trx,
      targetProjectId,
      id,
      sourceTags.map((t) => t.name),
    );

    return id;
  });

  const detail = await getTestItemDetail(db, newItemId);
  if (!detail) {
    throw new ServiceHttpError(500, 'Copied item could not be loaded');
  }
  return detail;
}

export async function copySuiteTree(
  db: Kysely<Database>,
  sourceSuiteId: string,
  actorUserId: string | null,
  options: CopySuiteInput,
): Promise<{ rootSuite: SuitesTable; copiedSuiteCount: number; copiedItemCount: number }> {
  return db.transaction().execute(async (trx) => {
    const rootSource = await trx
      .selectFrom('suites')
      .selectAll()
      .where('id', '=', sourceSuiteId)
      .executeTakeFirst();

    if (!rootSource) {
      throw new ServiceHttpError(404, 'Suite not found');
    }

    const targetProjectId = options.targetProjectId ?? rootSource.project_id;
    const targetParentId =
      options.targetParentId !== undefined ? options.targetParentId : rootSource.parent_id;

    if (targetParentId) {
      const targetParent = await trx
        .selectFrom('suites')
        .select('id')
        .where('id', '=', targetParentId)
        .where('project_id', '=', targetProjectId)
        .executeTakeFirst();

      if (!targetParent) {
        throw new ServiceHttpError(400, 'Target parent suite does not belong to target project');
      }
    }

    const allSourceSuites = await trx
      .selectFrom('suites')
      .selectAll()
      .where('project_id', '=', rootSource.project_id)
      .orderBy('position', 'asc')
      .orderBy('created_at', 'asc')
      .execute();

    // BFS topological traversal from rootSource
    const subtree: SuitesTable[] = [rootSource];
    const queue: string[] = [rootSource.id];
    const childrenByParent = new Map<string, SuitesTable[]>();

    for (const s of allSourceSuites) {
      if (s.parent_id) {
        const list = childrenByParent.get(s.parent_id) ?? [];
        list.push(s);
        childrenByParent.set(s.parent_id, list);
      }
    }

    while (queue.length > 0) {
      const currentId = queue.shift()!;
      const children = childrenByParent.get(currentId) ?? [];
      for (const child of children) {
        subtree.push(child);
        queue.push(child.id);
      }
    }

    const now = new Date().toISOString();
    const suiteIdMap = new Map<string, string>();
    for (const s of subtree) {
      suiteIdMap.set(s.id, crypto.randomUUID());
    }

    const sameParent =
      targetProjectId === rootSource.project_id && targetParentId === rootSource.parent_id;

    let copiedRootSuite: SuitesTable | null = null;

    for (const s of subtree) {
      const newId = suiteIdMap.get(s.id)!;
      const isRoot = s.id === rootSource.id;
      const newParentId = isRoot ? targetParentId : suiteIdMap.get(s.parent_id!) ?? null;
      const newTitle = isRoot
        ? options.title ?? (sameParent ? `${s.title} (Copy)` : s.title)
        : s.title;

      const row: SuitesTable = {
        id: newId,
        project_id: targetProjectId,
        parent_id: newParentId,
        title: newTitle,
        description: s.description,
        position: isRoot ? s.position + 1 : s.position,
        created_at: now,
        updated_at: now,
      };
      await trx.insertInto('suites').values(row).execute();
      if (isRoot) {
        copiedRootSuite = row;
      }
    }

    const sourceSuiteIds = subtree.map((s) => s.id);
    const sourceItems = await trx
      .selectFrom('test_items')
      .selectAll()
      .where('suite_id', 'in', sourceSuiteIds)
      .where('deleted_at', 'is', null)
      .orderBy('position', 'asc')
      .orderBy('created_at', 'asc')
      .execute();

    const codes = await allocateProjectCodes(trx, targetProjectId, sourceItems.length);

    if (sourceItems.length > 0) {
      const sourceItemIds = sourceItems.map((i) => i.id);
      const [allSteps, allChecklistItems, allTagLinks] = await Promise.all([
        trx
          .selectFrom('test_steps')
          .selectAll()
          .where('test_item_id', 'in', sourceItemIds)
          .orderBy('position', 'asc')
          .execute(),
        trx
          .selectFrom('checklist_items')
          .selectAll()
          .where('test_item_id', 'in', sourceItemIds)
          .orderBy('position', 'asc')
          .execute(),
        trx
          .selectFrom('test_item_tags')
          .innerJoin('tags', 'tags.id', 'test_item_tags.tag_id')
          .select(['test_item_tags.test_item_id as itemId', 'tags.name as name'])
          .where('test_item_tags.test_item_id', 'in', sourceItemIds)
          .execute(),
      ]);

      const stepsByItem = new Map<string, TestStepsTable[]>();
      for (const st of allSteps) {
        const list = stepsByItem.get(st.test_item_id) ?? [];
        list.push(st);
        stepsByItem.set(st.test_item_id, list);
      }

      const checklistByItem = new Map<string, ChecklistItemsTable[]>();
      for (const ci of allChecklistItems) {
        const list = checklistByItem.get(ci.test_item_id) ?? [];
        list.push(ci);
        checklistByItem.set(ci.test_item_id, list);
      }

      const tagsByItem = new Map<string, string[]>();
      for (const tl of allTagLinks) {
        const list = tagsByItem.get(tl.itemId) ?? [];
        list.push(tl.name);
        tagsByItem.set(tl.itemId, list);
      }

      for (let idx = 0; idx < sourceItems.length; idx++) {
        const src = sourceItems[idx]!;
        const newItemId = crypto.randomUUID();
        const code = codes[idx]!;
        const mappedSuiteId = src.suite_id ? suiteIdMap.get(src.suite_id) ?? null : null;

        await trx
          .insertInto('test_items')
          .values({
            id: newItemId,
            project_id: targetProjectId,
            suite_id: mappedSuiteId,
            code,
            kind: src.kind,
            title: src.title,
            description: src.description,
            preconditions: src.preconditions,
            priority: src.priority,
            status: src.status,
            automation_status: src.automation_status,
            position: src.position,
            deleted_at: null,
            created_by: actorUserId,
            updated_by: actorUserId,
            created_at: now,
            updated_at: now,
          })
          .execute();

        const steps = stepsByItem.get(src.id) ?? [];
        if (steps.length > 0) {
          await trx
            .insertInto('test_steps')
            .values(
              steps.map((st) => ({
                id: crypto.randomUUID(),
                test_item_id: newItemId,
                position: st.position,
                action: st.action,
                expected_result: st.expected_result,
              })),
            )
            .execute();
        }

        const cItems = checklistByItem.get(src.id) ?? [];
        if (cItems.length > 0) {
          await trx
            .insertInto('checklist_items')
            .values(
              cItems.map((ci) => ({
                id: crypto.randomUUID(),
                test_item_id: newItemId,
                section: ci.section,
                position: ci.position,
                title: ci.title,
                expected_hint: ci.expected_hint,
              })),
            )
            .execute();
        }

        const itemTags = tagsByItem.get(src.id) ?? [];
        if (itemTags.length > 0) {
          await syncItemTags(trx, targetProjectId, newItemId, itemTags);
        }
      }
    }

    return {
      rootSuite: copiedRootSuite!,
      copiedSuiteCount: subtree.length,
      copiedItemCount: sourceItems.length,
    };
  });
}
