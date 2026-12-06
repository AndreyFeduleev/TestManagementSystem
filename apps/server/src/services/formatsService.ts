import {
  APP_VERSION,
  type AutomationStatus,
  type JsonExportBundle,
  type JsonImportInput,
  type MarkdownImportInput,
  type Priority,
  type TestItemKind,
  type TestItemStatus,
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
      ...(item.customFields && Object.keys(item.customFields).length > 0
        ? { customFields: item.customFields }
        : {}),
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
    ...(item.customFields ? { customFields: item.customFields } : {}),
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

function normalizePriority(raw?: string): Priority {
  const v = (raw ?? '').trim().toLowerCase();
  if (v === 'critical' || v === 'high' || v === 'medium' || v === 'low') return v;
  return 'medium';
}

function normalizeStatus(raw?: string): TestItemStatus {
  const v = (raw ?? '').trim().toLowerCase();
  if (v === 'draft' || v === 'active' || v === 'deprecated') return v;
  return 'active';
}

function normalizeAutomation(raw?: string): AutomationStatus {
  const v = (raw ?? '').trim().toLowerCase();
  if (v === 'automated' || v === 'manual') return v;
  return 'manual';
}

/**
 * Parses Testfed-exported Markdown (`## Suite`, `### [CODE] Title`, steps, checklists)
 * as well as generic Markdown files (`- [ ]` checklists or numbered steps).
 */
export function parseMarkdownToImportItems(markdownText: string): {
  items: ImportableTestItem[];
  warnings: string[];
} {
  const lines = markdownText.replace(/\r\n/g, '\n').split('\n');
  const items: ImportableTestItem[] = [];
  const warnings: string[] = [];

  let currentSuite: string | null = null;
  let current: ImportableTestItem | null = null;
  let sectionMode: 'desc' | 'steps' | 'checklist' = 'desc';
  let descLines: string[] = [];

  const flushCurrent = () => {
    if (!current) return;
    const desc = descLines.join('\n').trim();
    current.description = desc.length > 0 ? desc : null;
    if (current.checklistItems.length > 0 && current.steps.length === 0) {
      current.kind = 'checklist';
    }
    items.push(current);
    current = null;
    descLines = [];
    sectionMode = 'desc';
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const trimmed = line.trim();

    // Top-level project heading `# Project (KEY)` or metadata quote `> Exported by...`
    if (/^#\s+/.test(trimmed) && !/^##/.test(trimmed)) {
      continue;
    }
    if (/^>\s*Exported by Testfed/i.test(trimmed)) {
      continue;
    }

    // Suite heading: `## Suite Name`
    const h2 = trimmed.match(/^##\s+(.+)$/);
    if (h2) {
      flushCurrent();
      const suiteLabel = h2[1]!.trim();
      currentSuite = /^root$/i.test(suiteLabel) ? null : suiteLabel;
      continue;
    }

    // Test item heading: `### [CODE] Title` or `### Title`
    const h3 = trimmed.match(/^###\s+(.+)$/);
    if (h3) {
      flushCurrent();
      const rawHeading = h3[1]!.trim();
      const codeMatch = rawHeading.match(/^\[([A-Za-z0-9_-]+)\]\s+(.+)$/);
      current = {
        code: codeMatch ? codeMatch[1]! : null,
        kind: 'case',
        suitePath: currentSuite,
        title: codeMatch ? codeMatch[2]!.trim() : rawHeading,
        description: null,
        preconditions: null,
        priority: 'medium',
        status: 'active',
        automationStatus: 'manual',
        tags: [],
        steps: [],
        checklistItems: [],
      };
      continue;
    }

    // Generic standalone markdown checklist without `###`: start an implicit checklist item
    if (!current && /^[-*]\s+\[[ xX]\]\s+/.test(trimmed)) {
      current = {
        code: null,
        kind: 'checklist',
        suitePath: currentSuite,
        title: currentSuite || 'Imported Markdown Checklist',
        description: null,
        preconditions: null,
        priority: 'medium',
        status: 'active',
        automationStatus: 'manual',
        tags: [],
        steps: [],
        checklistItems: [],
      };
      sectionMode = 'checklist';
    }

    if (!current) continue;

    // Metadata line: `- **Type:** Case | **Priority:** high | **Status:** active | **Automation:** manual`
    if (/^-\s+\*\*Type:\*\*/i.test(trimmed)) {
      const typeMatch = trimmed.match(/\*\*Type:\*\*\s*([^|]+)/i);
      const prioMatch = trimmed.match(/\*\*Priority:\*\*\s*([^|]+)/i);
      const statusMatch = trimmed.match(/\*\*Status:\*\*\s*([^|]+)/i);
      const autoMatch = trimmed.match(/\*\*Automation:\*\*\s*([^|]+)/i);
      if (typeMatch) {
        const k = typeMatch[1]!.trim().toLowerCase();
        current.kind = (k === 'checklist' ? 'checklist' : 'case') as TestItemKind;
      }
      if (prioMatch) current.priority = normalizePriority(prioMatch[1]);
      if (statusMatch) current.status = normalizeStatus(statusMatch[1]);
      if (autoMatch) current.automationStatus = normalizeAutomation(autoMatch[1]);
      continue;
    }

    // Tags line: `- **Tags:** \`auth\`, \`smoke\``
    if (/^-\s+\*\*Tags:\*\*/i.test(trimmed)) {
      const rawTags = trimmed.replace(/^-\s+\*\*Tags:\*\*\s*/i, '');
      current.tags = rawTags
        .split(',')
        .map((t) => t.replace(/`/g, '').trim())
        .filter((t) => t.length > 0);
      continue;
    }

    // Preconditions line
    if (/^\*\*Preconditions:\*\*/i.test(trimmed)) {
      current.preconditions = trimmed.replace(/^\*\*Preconditions:\*\*\s*/i, '').trim() || null;
      continue;
    }

    if (/^\*\*Steps:\*\*$/i.test(trimmed)) {
      sectionMode = 'steps';
      continue;
    }

    if (/^\*\*Checklist:\*\*$/i.test(trimmed)) {
      sectionMode = 'checklist';
      current.kind = 'checklist';
      continue;
    }

    // Numbered step: `1. Action -> _Expected:_ Result` or `1. Action -> Result`
    const stepMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (stepMatch && (sectionMode === 'steps' || sectionMode === 'desc')) {
      sectionMode = 'steps';
      const body = stepMatch[1]!;
      const expMatch = body.match(/^(.+?)\s+(?:->|→)\s+(?:_Expected:_\s*)?(.+)$/i);
      current.steps.push({
        action: expMatch ? expMatch[1]!.trim() : body.trim(),
        expectedResult: expMatch ? expMatch[2]!.trim() : '',
      });
      continue;
    }

    // Checklist item: `- [ ] [Section] Title — _Hint_` or `- [ ] [Section] Title -> Hint`
    const chkMatch = trimmed.match(/^[-*]\s+\[[ xX]\]\s+(.+)$/);
    if (chkMatch) {
      sectionMode = 'checklist';
      current.kind = 'checklist';
      let rest = chkMatch[1]!.trim();
      let section: string | null = null;
      const secMatch = rest.match(/^\[([^\]]+)\]\s+(.+)$/);
      if (secMatch) {
        section = secMatch[1]!.trim();
        rest = secMatch[2]!.trim();
      }
      let expectedHint: string | null = null;
      const emDashMatch = rest.match(/^(.+?)\s+—\s+_(.+)_$/);
      const arrowMatch = !emDashMatch ? rest.match(/^(.+?)\s+(?:->|→)\s+(.+)$/) : null;
      if (emDashMatch) {
        rest = emDashMatch[1]!.trim();
        expectedHint = emDashMatch[2]!.trim();
      } else if (arrowMatch) {
        rest = arrowMatch[1]!.trim();
        expectedHint = arrowMatch[2]!.trim();
      }
      current.checklistItems.push({
        section,
        title: rest,
        expectedHint,
      });
      continue;
    }

    if (sectionMode === 'desc') {
      descLines.push(line);
    }
  }

  flushCurrent();

  if (items.length === 0) {
    warnings.push('No test cases or checklist items found in Markdown.');
  }

  return { items, warnings };
}

export function previewProjectMarkdown(markdownText: string) {
  const { items, warnings } = parseMarkdownToImportItems(markdownText);
  return {
    items: items.map((item) => ({
      code: item.code ?? undefined,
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
    totalParsedCount: items.length,
    warnings,
  };
}

export async function importProjectMarkdown(
  db: Kysely<Database>,
  projectId: string,
  actorUserId: string | null,
  input: MarkdownImportInput,
) {
  let mapped: ImportableTestItem[] = [];
  let warnings: string[] = [];

  if (input.items && input.items.length > 0) {
    mapped = input.items.map((item) => ({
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
  } else if (input.markdownText && input.markdownText.trim().length > 0) {
    const parsed = parseMarkdownToImportItems(input.markdownText);
    mapped = parsed.items;
    warnings = parsed.warnings;
  }

  return persistImportedTestItems(db, projectId, actorUserId, input.mode, mapped, warnings);
}
