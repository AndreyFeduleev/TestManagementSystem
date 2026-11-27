import {
  APP_VERSION,
  type JsonExportBundle,
  type JsonImportInput,
} from '@testfed/shared';
import type { Kysely } from 'kysely';
import type { Database } from '../db/types.js';
import {
  loadExportableProjectItems,
  persistImportedTestItems,
  type ImportableTestItem,
} from './csvService.js';

export interface ExportFilters {
  suiteId?: string;
  kind?: string;
  priority?: string;
  status?: string;
  tag?: string;
  q?: string;
}

export async function exportProjectJson(
  db: Kysely<Database>,
  projectId: string,
  filters: ExportFilters,
): Promise<{ projectKey: string; bundle: JsonExportBundle }> {
  const { project, items } = await loadExportableProjectItems(db, projectId, filters);

  const bundle: JsonExportBundle = {
    format: 'testfed-json',
    version: 1,
    exportedAt: new Date().toISOString(),
    project: {
      key: project.key,
      name: project.name,
    },
    items: items.map((item) => ({
      code: item.code,
      kind: item.kind,
      title: item.title,
      suitePath: item.suitePath,
      description: item.description,
      preconditions: item.preconditions,
      priority: item.priority,
      status: item.status,
      automationStatus: item.automationStatus,
      tags: item.tags,
      steps: item.steps,
      checklistItems: item.checklistItems,
    })),
  };

  return { projectKey: project.key, bundle };
}

export async function importProjectJson(
  db: Kysely<Database>,
  projectId: string,
  actorUserId: string | null,
  input: JsonImportInput,
) {
  const mapped: ImportableTestItem[] = input.bundle.items.map((item) => ({
    code: item.code ?? null,
    kind: item.kind,
    suitePath: item.suitePath && item.suitePath.trim().length > 0 ? item.suitePath.trim() : null,
    title: item.title,
    description: item.description && item.description.length > 0 ? item.description : null,
    preconditions: item.preconditions && item.preconditions.length > 0 ? item.preconditions : null,
    priority: item.priority,
    status: item.status,
    automationStatus: item.automationStatus,
    tags: item.tags ?? [],
    steps: (item.steps ?? []).map((s) => ({
      action: s.action,
      expectedResult: s.expectedResult ?? '',
    })),
    checklistItems: (item.checklistItems ?? []).map((c) => ({
      section: c.section ?? null,
      title: c.title,
      expectedHint: c.expectedHint ?? null,
    })),
  }));

  return persistImportedTestItems(db, projectId, actorUserId, input.mode, mapped, []);
}

export async function exportProjectMarkdown(
  db: Kysely<Database>,
  projectId: string,
  filters: ExportFilters,
): Promise<{ projectKey: string; markdownText: string }> {
  const { project, items } = await loadExportableProjectItems(db, projectId, filters);

  const lines: string[] = [
    `# ${project.name} (${project.key})`,
    '',
    `> Exported by Testfed v${APP_VERSION} on ${new Date().toISOString()}`,
    '',
  ];

  if (items.length === 0) {
    lines.push('_No test items matched the selected filters._', '');
    return { projectKey: project.key, markdownText: lines.join('\n') };
  }

  const bySuite = new Map<string, typeof items>();
  for (const item of items) {
    const suiteName = item.suitePath?.trim() || 'Root';
    const group = bySuite.get(suiteName) ?? [];
    group.push(item);
    bySuite.set(suiteName, group);
  }

  for (const [suiteName, suiteItems] of bySuite.entries()) {
    lines.push(`## ${suiteName}`, '');
    for (const item of suiteItems) {
      const kindBadge = item.kind === 'checklist' ? 'Checklist' : 'Case';
      lines.push(`### [${item.code}] ${item.title}`);
      lines.push(
        `- **Type:** ${kindBadge} | **Priority:** ${item.priority} | **Status:** ${item.status} | **Automation:** ${item.automationStatus}`,
      );
      if (item.tags.length > 0) {
        lines.push(`- **Tags:** ${item.tags.map((t) => `\`${t}\``).join(', ')}`);
      }
      if (item.description) {
        lines.push('', item.description);
      }
      if (item.preconditions) {
        lines.push('', `**Preconditions:** ${item.preconditions}`);
      }
      if (item.kind === 'case' && item.steps.length > 0) {
        lines.push('', '**Steps:**');
        item.steps.forEach((step, idx) => {
          const expected = step.expectedResult ? ` -> _Expected:_ ${step.expectedResult}` : '';
          lines.push(`${idx + 1}. ${step.action}${expected}`);
        });
      }
      if (item.kind === 'checklist' && item.checklistItems.length > 0) {
        lines.push('', '**Checklist:**');
        for (const chk of item.checklistItems) {
          const section = chk.section ? `[${chk.section}] ` : '';
          const hint = chk.expectedHint ? ` — _${chk.expectedHint}_` : '';
          lines.push(`- [ ] ${section}${chk.title}${hint}`);
        }
      }
      lines.push('');
    }
  }

  return {
    projectKey: project.key,
    markdownText: lines.join('\n'),
  };
}
