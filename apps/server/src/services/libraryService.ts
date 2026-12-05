import crypto from 'node:crypto';
import type { Kysely } from 'kysely';
import type {
  CreateCustomFieldInput,
  CreateSharedStepInput,
  ProjectCustomField,
  SharedStepEntry,
  SharedStepSummary,
  UpdateCustomFieldInput,
  UpdateSharedStepInput,
} from '@testfed/shared';
import type {
  Database,
  ProjectCustomFieldsTable,
  SharedStepsTable,
} from '../db/types.js';
import { ServiceHttpError } from './repositoryService.js';

export function parseCustomFieldsJson(
  raw: string | null | undefined,
): Record<string, string | boolean> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string | boolean> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string' || typeof v === 'boolean') {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function serializeCustomFieldsJson(
  values: Record<string, string | boolean | null> | undefined,
): string | null {
  if (!values) return null;
  const cleaned: Record<string, string | boolean> = {};
  for (const [k, v] of Object.entries(values)) {
    if (v === null || v === undefined) continue;
    if (typeof v === 'string') {
      const trimmed = v.trim();
      if (trimmed.length > 0) cleaned[k] = trimmed;
    } else if (typeof v === 'boolean') {
      cleaned[k] = v;
    }
  }
  return Object.keys(cleaned).length > 0 ? JSON.stringify(cleaned) : null;
}

export function parseSharedStepsJson(raw: string): SharedStepEntry[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
      .map((s) => ({
        action: typeof s.action === 'string' ? s.action : '',
        expectedResult: typeof s.expectedResult === 'string' ? s.expectedResult : '',
      }))
      .filter((s) => s.action.trim().length > 0);
  } catch {
    return [];
  }
}

function serializeSharedStep(row: SharedStepsTable): SharedStepSummary {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    steps: parseSharedStepsJson(row.steps_json),
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listSharedSteps(
  db: Kysely<Database>,
  projectId: string,
): Promise<SharedStepSummary[]> {
  const rows = await db
    .selectFrom('shared_steps')
    .selectAll()
    .where('project_id', '=', projectId)
    .orderBy('title', 'asc')
    .execute();
  return rows.map(serializeSharedStep);
}

export async function createSharedStep(
  db: Kysely<Database>,
  projectId: string,
  userId: string | null,
  input: CreateSharedStepInput,
): Promise<SharedStepSummary> {
  const project = await db
    .selectFrom('projects')
    .select('id')
    .where('id', '=', projectId)
    .executeTakeFirst();
  if (!project) {
    throw new ServiceHttpError(404, 'Project not found');
  }

  const now = new Date().toISOString();
  const row: SharedStepsTable = {
    id: crypto.randomUUID(),
    project_id: projectId,
    title: input.title,
    steps_json: JSON.stringify(input.steps),
    created_by: userId,
    created_at: now,
    updated_at: now,
  };
  await db.insertInto('shared_steps').values(row).execute();
  return serializeSharedStep(row);
}

export async function updateSharedStep(
  db: Kysely<Database>,
  stepId: string,
  input: UpdateSharedStepInput,
): Promise<SharedStepSummary> {
  const existing = await db
    .selectFrom('shared_steps')
    .selectAll()
    .where('id', '=', stepId)
    .executeTakeFirst();
  if (!existing) {
    throw new ServiceHttpError(404, 'Shared step not found');
  }

  const now = new Date().toISOString();
  const nextTitle = input.title ?? existing.title;
  const nextStepsJson = input.steps ? JSON.stringify(input.steps) : existing.steps_json;

  await db
    .updateTable('shared_steps')
    .set({
      title: nextTitle,
      steps_json: nextStepsJson,
      updated_at: now,
    })
    .where('id', '=', stepId)
    .execute();

  return serializeSharedStep({
    ...existing,
    title: nextTitle,
    steps_json: nextStepsJson,
    updated_at: now,
  });
}

export async function deleteSharedStep(
  db: Kysely<Database>,
  stepId: string,
): Promise<{ projectId: string }> {
  const existing = await db
    .selectFrom('shared_steps')
    .select(['id', 'project_id'])
    .where('id', '=', stepId)
    .executeTakeFirst();
  if (!existing) {
    throw new ServiceHttpError(404, 'Shared step not found');
  }
  await db.deleteFrom('shared_steps').where('id', '=', stepId).execute();
  return { projectId: existing.project_id };
}

function slugifyFieldKey(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  if (!base) return `field_${crypto.randomBytes(3).toString('hex')}`;
  return /^[a-z]/.test(base) ? base : `f_${base}`;
}

function serializeCustomField(row: ProjectCustomFieldsTable): ProjectCustomField {
  let options: string[] = [];
  try {
    const parsed = JSON.parse(row.options_json) as unknown;
    if (Array.isArray(parsed)) {
      options = parsed.filter((o): o is string => typeof o === 'string');
    }
  } catch {
    options = [];
  }
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    fieldKey: row.field_key,
    fieldType: row.field_type,
    options,
    isRequired: row.is_required === 1,
    position: row.position,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listProjectCustomFields(
  db: Kysely<Database>,
  projectId: string,
): Promise<ProjectCustomField[]> {
  const rows = await db
    .selectFrom('project_custom_fields')
    .selectAll()
    .where('project_id', '=', projectId)
    .orderBy('position', 'asc')
    .orderBy('created_at', 'asc')
    .execute();
  return rows.map(serializeCustomField);
}

export async function createProjectCustomField(
  db: Kysely<Database>,
  projectId: string,
  input: CreateCustomFieldInput,
): Promise<ProjectCustomField> {
  const project = await db
    .selectFrom('projects')
    .select('id')
    .where('id', '=', projectId)
    .executeTakeFirst();
  if (!project) {
    throw new ServiceHttpError(404, 'Project not found');
  }

  const fieldKey = input.fieldKey || slugifyFieldKey(input.name);
  const dup = await db
    .selectFrom('project_custom_fields')
    .select('id')
    .where('project_id', '=', projectId)
    .where('field_key', '=', fieldKey)
    .executeTakeFirst();
  if (dup) {
    throw new ServiceHttpError(409, `Custom field key "${fieldKey}" already exists`);
  }

  const countRow = await db
    .selectFrom('project_custom_fields')
    .select(({ fn }) => fn.countAll<number>().as('count'))
    .where('project_id', '=', projectId)
    .executeTakeFirst();

  const now = new Date().toISOString();
  const row: ProjectCustomFieldsTable = {
    id: crypto.randomUUID(),
    project_id: projectId,
    name: input.name,
    field_key: fieldKey,
    field_type: input.fieldType,
    options_json: JSON.stringify(input.options ?? []),
    is_required: input.isRequired ? 1 : 0,
    position: Number(countRow?.count ?? 0),
    created_at: now,
    updated_at: now,
  };

  await db.insertInto('project_custom_fields').values(row).execute();
  return serializeCustomField(row);
}

export async function updateProjectCustomField(
  db: Kysely<Database>,
  fieldId: string,
  input: UpdateCustomFieldInput,
): Promise<ProjectCustomField> {
  const existing = await db
    .selectFrom('project_custom_fields')
    .selectAll()
    .where('id', '=', fieldId)
    .executeTakeFirst();
  if (!existing) {
    throw new ServiceHttpError(404, 'Custom field not found');
  }

  const now = new Date().toISOString();
  const next: ProjectCustomFieldsTable = {
    ...existing,
    name: input.name ?? existing.name,
    field_type: input.fieldType ?? existing.field_type,
    options_json: input.options ? JSON.stringify(input.options) : existing.options_json,
    is_required:
      input.isRequired !== undefined ? (input.isRequired ? 1 : 0) : existing.is_required,
    position: input.position ?? existing.position,
    updated_at: now,
  };

  await db
    .updateTable('project_custom_fields')
    .set({
      name: next.name,
      field_type: next.field_type,
      options_json: next.options_json,
      is_required: next.is_required,
      position: next.position,
      updated_at: next.updated_at,
    })
    .where('id', '=', fieldId)
    .execute();

  return serializeCustomField(next);
}

export async function deleteProjectCustomField(
  db: Kysely<Database>,
  fieldId: string,
): Promise<{ projectId: string }> {
  const existing = await db
    .selectFrom('project_custom_fields')
    .select(['id', 'project_id'])
    .where('id', '=', fieldId)
    .executeTakeFirst();
  if (!existing) {
    throw new ServiceHttpError(404, 'Custom field not found');
  }
  await db.deleteFrom('project_custom_fields').where('id', '=', fieldId).execute();
  return { projectId: existing.project_id };
}
