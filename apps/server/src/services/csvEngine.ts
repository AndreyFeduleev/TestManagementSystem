import type {
  AutomationStatus,
  CsvDelimiter,
  CsvFieldName,
  ImportRowMode,
  Priority,
  TestItemKind,
  TestItemStatus,
} from '@testfed/shared';

export const UTF8_BOM = '\uFEFF';

export const CANONICAL_CSV_HEADERS: readonly CsvFieldName[] = [
  'code',
  'kind',
  'suite_path',
  'title',
  'description',
  'preconditions',
  'priority',
  'status',
  'automation_status',
  'tags',
  'step_section',
  'step_action',
  'step_expected',
];

export interface ParsedCsvTestItem {
  code: string | null;
  kind: TestItemKind;
  suitePath: string | null;
  title: string;
  description: string | null;
  preconditions: string | null;
  priority: Priority;
  status: TestItemStatus;
  automationStatus: AutomationStatus;
  tags: string[];
  steps: { action: string; expectedResult: string }[];
  checklistItems: { section: string | null; title: string; expectedHint: string | null }[];
  customFields?: Record<string, string | boolean | null>;
}

export interface ExportableTestItem {
  code: string;
  kind: TestItemKind;
  suitePath: string | null;
  title: string;
  description: string | null;
  preconditions: string | null;
  priority: Priority;
  status: TestItemStatus;
  automationStatus: AutomationStatus;
  tags: string[];
  steps: { action: string; expectedResult: string }[];
  checklistItems: { section: string | null; title: string; expectedHint: string | null }[];
  customFields?: Record<string, string | boolean>;
}

function stripBom(text: string): string {
  return text.startsWith(UTF8_BOM) ? text.slice(1) : text;
}

export function detectDelimiter(csvText: string): CsvDelimiter {
  const clean = stripBom(csvText);
  let inQuotes = false;
  let commaCount = 0;
  let semicolonCount = 0;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!;
    if (ch === '"') {
      if (inQuotes && clean[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (!inQuotes) {
      if (ch === '\n' || ch === '\r') {
        break;
      }
      if (ch === ',') commaCount++;
      if (ch === ';') semicolonCount++;
    }
  }

  return semicolonCount > commaCount ? ';' : ',';
}

function splitChecklistTitleAndHint(
  rawTitle: string,
  rawHint: string | null,
): { title: string; expectedHint: string | null } {
  if (!rawHint) {
    const m = rawTitle.match(/^(.+?)\s+(?:->|→)\s+(.+)$/);
    if (m) {
      return { title: m[1]!.trim(), expectedHint: m[2]!.trim() };
    }
  }
  return { title: rawTitle, expectedHint: rawHint };
}

export function parseCsvRows(
  csvText: string,
  explicitDelimiter?: CsvDelimiter,
): { delimiter: CsvDelimiter; rows: string[][] } {
  const clean = stripBom(csvText);
  const delimiter = explicitDelimiter ?? detectDelimiter(clean);
  const rows: string[][] = [];

  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!;

    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') {
        i++;
      }
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    if (currentRow.some((cell) => cell.length > 0)) {
      rows.push(currentRow);
    }
  }

  return { delimiter, rows };
}

const FORMULA_PREFIXES = new Set(['=', '+', '-', '@', '\t', '\r']);

export function sanitizeCsvCell(value: string): string {
  if (value.length > 0 && FORMULA_PREFIXES.has(value[0]!)) {
    return `'${value}`;
  }
  return value;
}

function escapeCsvField(value: string, delimiter: CsvDelimiter): string {
  const needsQuotes =
    value.includes(delimiter) ||
    value.includes('"') ||
    value.includes('\n') ||
    value.includes('\r');

  if (!needsQuotes) {
    return value;
  }
  return `"${value.replace(/"/g, '""')}"`;
}

export function stringifyCsv(
  headers: readonly string[],
  rows: string[][],
  delimiter: CsvDelimiter = ',',
): string {
  const headerLine = headers.map((h) => escapeCsvField(h, delimiter)).join(delimiter);
  const dataLines = rows.map((row) =>
    row.map((cell) => escapeCsvField(sanitizeCsvCell(cell), delimiter)).join(delimiter),
  );
  return UTF8_BOM + [headerLine, ...dataLines].join('\r\n');
}

const HEADER_ALIASES: Record<string, CsvFieldName> = {
  // Canonical Testfed headers & English QA synonyms
  code: 'code',
  id: 'code',
  key: 'code',
  'case id': 'code',
  'test id': 'code',
  kind: 'kind',
  type: 'kind',
  suite_path: 'suite_path',
  suite: 'suite_path',
  section: 'suite_path',
  'section hierarchy': 'suite_path',
  folder: 'suite_path',
  module: 'suite_path',
  feature: 'suite_path',
  category: 'suite_path',
  component: 'suite_path',
  title: 'title',
  name: 'title',
  summary: 'title',
  scenario: 'title',
  'test case': 'title',
  'case name': 'title',
  description: 'description',
  desc: 'description',
  notes: 'description',
  comment: 'description',
  preconditions: 'preconditions',
  precondition: 'preconditions',
  prerequisites: 'preconditions',
  priority: 'priority',
  severity: 'priority',
  importance: 'priority',
  status: 'status',
  state: 'status',
  automation_status: 'automation_status',
  automation: 'automation_status',
  automated: 'automation_status',
  tags: 'tags',
  tag: 'tags',
  labels: 'tags',
  step_section: 'step_section',
  block: 'step_section',
  group: 'step_section',
  step_action: 'step_action',
  steps: 'step_action',
  step: 'step_action',
  action: 'step_action',
  steps_actions: 'step_action',
  'step description': 'step_action',
  step_expected: 'step_expected',
  'expected result': 'step_expected',
  steps_result: 'step_expected',
  expected: 'step_expected',
  // Russian QA synonyms
  код: 'code',
  номер: 'code',
  'id теста': 'code',
  тип: 'kind',
  вид: 'kind',
  раздел: 'suite_path',
  папка: 'suite_path',
  модуль: 'suite_path',
  фича: 'suite_path',
  экран: 'suite_path',
  компонент: 'suite_path',
  название: 'title',
  наименование: 'title',
  заголовок: 'title',
  тест: 'title',
  кейс: 'title',
  проверка: 'title',
  сценарий: 'title',
  'название теста': 'title',
  'тест-кейс': 'title',
  описание: 'description',
  примечание: 'description',
  комментарий: 'description',
  предусловия: 'preconditions',
  предусловие: 'preconditions',
  приоритет: 'priority',
  важность: 'priority',
  критичность: 'priority',
  статус: 'status',
  состояние: 'status',
  автоматизация: 'automation_status',
  автотест: 'automation_status',
  теги: 'tags',
  метки: 'tags',
  блок: 'step_section',
  группа: 'step_section',
  шаги: 'step_action',
  шаг: 'step_action',
  действие: 'step_action',
  действия: 'step_action',
  пункт: 'step_action',
  'что проверить': 'step_action',
  'что сделать': 'step_action',
  'шаги воспроизведения': 'step_action',
  'ожидаемый результат': 'step_expected',
  ор: 'step_expected',
  ожидание: 'step_expected',
};

export function suggestColumnMapping(
  headers: string[],
): Partial<Record<CsvFieldName, string>> {
  const mapping: Partial<Record<CsvFieldName, string>> = {};
  for (const rawHeader of headers) {
    const normalized = rawHeader.trim().toLowerCase();
    const field = HEADER_ALIASES[normalized];
    if (field && !mapping[field]) {
      mapping[field] = rawHeader;
    }
  }
  return mapping;
}

function normalizeKind(raw: string, defaultKind: TestItemKind = 'case'): TestItemKind {
  const v = raw.trim().toLowerCase();
  if (!v) return defaultKind;
  if (v === 'checklist' || v === 'чек-лист' || v === 'чеклист' || v === 'список') {
    return 'checklist';
  }
  if (v === 'case' || v === 'кейс' || v === 'тест-кейс' || v === 'тест кейс') {
    return 'case';
  }
  return defaultKind;
}

function normalizePriority(
  raw: string,
  defaultPriority: Priority = 'medium',
): { value: Priority; unknown?: string } {
  const v = raw.trim().toLowerCase();
  if (!v) return { value: defaultPriority };
  if (v === 'critical' || v === 'критический' || v === 'критичный' || v === 'крит' || v === 'blocker' || v === 'p0' || v === 'p1') {
    return { value: 'critical' };
  }
  if (v === 'high' || v === 'высокий' || v === 'p2') {
    return { value: 'high' };
  }
  if (v === 'medium' || v === 'средний' || v === 'normal' || v === 'p3') {
    return { value: 'medium' };
  }
  if (v === 'low' || v === 'низкий' || v === 'minor' || v === 'p4') {
    return { value: 'low' };
  }
  return { value: defaultPriority, unknown: raw.trim() };
}

function normalizeStatus(raw: string): TestItemStatus {
  const v = raw.trim().toLowerCase();
  if (v === 'draft' || v === 'черновик') return 'draft';
  if (v === 'deprecated' || v === 'устарел' || v === 'архив') return 'deprecated';
  if (v === 'active' || v === 'активен' || v === 'ready') return 'active';
  return 'active';
}

function normalizeAutomation(raw: string): AutomationStatus {
  const v = raw.trim().toLowerCase();
  if (
    v === 'automated' ||
    v === 'auto' ||
    v === 'авто' ||
    v === 'автотест' ||
    v === 'да' ||
    v === 'yes' ||
    v === 'true'
  ) {
    return 'automated';
  }
  return 'manual';
}

function parseTags(raw: string): string[] {
  if (!raw.trim()) return [];
  return Array.from(
    new Set(
      raw
        .split(/[;,]/)
        .map((t) => t.trim().toLowerCase())
        .filter((t) => t.length > 0),
    ),
  );
}

export interface TabularParseOptions {
  columnMap?: Partial<Record<CsvFieldName, string>>;
  defaultKind?: TestItemKind;
  defaultSuitePath?: string | null;
  defaultPriority?: Priority;
  rowMode?: ImportRowMode;
  defaultChecklistTitle?: string;
  mergeToDescription?: string[];
  splitMultilineSteps?: boolean;
}

function buildExtraDescription(
  row: string[],
  headers: string[],
  headerIndexByName: Map<string, number>,
  mergeColumns: string[] | undefined,
): string | null {
  if (!mergeColumns || mergeColumns.length === 0) return null;
  const parts: string[] = [];
  for (const col of mergeColumns) {
    const idx = headerIndexByName.get(col.trim());
    if (idx === undefined) continue;
    const val = (row[idx] ?? '').trim();
    if (val) {
      parts.push(`${headers[idx] ?? col}: ${val}`);
    }
  }
  return parts.length > 0 ? parts.join('\n') : null;
}

function splitStepLines(
  actionRaw: string,
  expectedRaw: string,
  splitMultiline: boolean,
): { action: string; expectedResult: string }[] {
  if (!splitMultiline) {
    return [{ action: actionRaw || expectedRaw, expectedResult: expectedRaw }];
  }
  const actions = actionRaw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const expecteds = expectedRaw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (actions.length <= 1 && expecteds.length <= 1) {
    return [{ action: actionRaw || expectedRaw, expectedResult: expectedRaw }];
  }

  const count = Math.max(actions.length, expecteds.length);
  const out: { action: string; expectedResult: string }[] = [];
  for (let i = 0; i < count; i++) {
    const act = actions[i] ?? '';
    const exp = expecteds[i] ?? (i === count - 1 && expecteds.length === 1 ? expecteds[0]! : '');
    if (act || exp) {
      out.push({ action: act || exp, expectedResult: exp });
    }
  }
  return out;
}

export function parseTestItemsFromRows(
  rows: string[][],
  options?: TabularParseOptions,
): {
  headers: string[];
  sampleRows: string[][];
  suggestedMapping: Partial<Record<CsvFieldName, string>>;
  totalRows: number;
  items: ParsedCsvTestItem[];
  warnings: string[];
  errors: string[];
} {
  if (rows.length === 0) {
    return {
      headers: [],
      sampleRows: [],
      suggestedMapping: {},
      totalRows: 0,
      items: [],
      warnings: [],
      errors: ['CSV file is empty'],
    };
  }

  const headers = rows[0]!.map((h) => h.trim());
  const sampleRows = rows
    .slice(1, 6)
    .map((r) => headers.map((_, idx) => (r[idx] ?? '').trim()));
  const suggestedMapping = suggestColumnMapping(headers);
  const activeMapping = options?.columnMap
    ? { ...suggestedMapping, ...options.columnMap }
    : suggestedMapping;

  const headerIndexByName = new Map<string, number>();
  headers.forEach((h, idx) => {
    if (!headerIndexByName.has(h)) {
      headerIndexByName.set(h, idx);
    }
  });

  const indexFor = (field: CsvFieldName): number | undefined => {
    const colName = activeMapping[field];
    if (!colName) return undefined;
    return headerIndexByName.get(colName.trim());
  };

  const errors: string[] = [];
  const warnings: string[] = [];
  const items: ParsedCsvTestItem[] = [];
  const rowMode = options?.rowMode ?? 'items';
  const defaultKind = options?.defaultKind ?? 'case';
  const defaultPriority = options?.defaultPriority ?? 'medium';
  const defaultSuitePath = options?.defaultSuitePath?.trim() || null;

  if (rowMode === 'single_checklist') {
    if (indexFor('title') === undefined && indexFor('step_action') === undefined) {
      errors.push('Map at least "title" or "step_action" column for checklist items');
      return {
        headers,
        sampleRows,
        suggestedMapping,
        totalRows: rows.length - 1,
        items: [],
        warnings,
        errors,
      };
    }
  } else if (indexFor('title') === undefined) {
    errors.push('Missing required "title" column mapping');
    return {
      headers,
      sampleRows,
      suggestedMapping,
      totalRows: rows.length - 1,
      items: [],
      warnings,
      errors,
    };
  }

  const getCell = (row: string[], field: CsvFieldName): string => {
    const idx = indexFor(field);
    if (idx === undefined) return '';
    return (row[idx] ?? '').trim();
  };

  if (rowMode === 'single_checklist') {
    const checklistItems: ParsedCsvTestItem['checklistItems'] = [];
    for (let rowIdx = 1; rowIdx < rows.length; rowIdx++) {
      const row = rows[rowIdx]!;
      const itemTitle = getCell(row, 'title') || getCell(row, 'step_action');
      if (!itemTitle) continue;
      const section = getCell(row, 'step_section') || getCell(row, 'suite_path') || null;
      const rawHint = getCell(row, 'step_expected') || getCell(row, 'description') || null;
      const { title, expectedHint } = splitChecklistTitleAndHint(itemTitle, rawHint);
      checklistItems.push({ section, title, expectedHint });
    }

    if (checklistItems.length === 0) {
      errors.push('No checklist rows found');
    } else {
      items.push({
        code: null,
        kind: 'checklist',
        suitePath: defaultSuitePath,
        title: options?.defaultChecklistTitle?.trim() || 'Imported Checklist',
        description: null,
        preconditions: null,
        priority: defaultPriority,
        status: 'active',
        automationStatus: 'manual',
        tags: [],
        steps: [],
        checklistItems,
      });
    }

    return {
      headers,
      sampleRows,
      suggestedMapping,
      totalRows: rows.length - 1,
      items,
      warnings,
      errors,
    };
  }

  let current: ParsedCsvTestItem | null = null;
  let unknownPriorityWarned = false;

  for (let rowIdx = 1; rowIdx < rows.length; rowIdx++) {
    const row = rows[rowIdx]!;
    const code = getCell(row, 'code');
    const title = getCell(row, 'title');
    const stepSection = getCell(row, 'step_section');
    const stepAction = getCell(row, 'step_action');
    const stepExpected = getCell(row, 'step_expected');

    const isContinuation =
      title.length === 0 ||
      (current !== null &&
        code.length > 0 &&
        current.code !== null &&
        code.toUpperCase() === current.code.toUpperCase());

    if (isContinuation) {
      if (!current) {
        errors.push(`Row ${rowIdx + 1}: continuation row has no parent test item`);
        continue;
      }
      if (stepAction.length > 0 || stepExpected.length > 0) {
        const splitSteps = splitStepLines(
          stepAction,
          stepExpected,
          Boolean(options?.splitMultilineSteps),
        );
        for (const s of splitSteps) {
          if (current.kind === 'checklist') {
            const { title: itemTitle, expectedHint } = splitChecklistTitleAndHint(
              s.action,
              s.expectedResult || null,
            );
            current.checklistItems.push({
              section: stepSection || null,
              title: itemTitle,
              expectedHint,
            });
          } else {
            current.steps.push(s);
          }
        }
      }
      continue;
    }

    const rawKind = getCell(row, 'kind');
    const kind = normalizeKind(rawKind, defaultKind);
    const suitePath = getCell(row, 'suite_path') || defaultSuitePath;
    const baseDesc = getCell(row, 'description');
    const mergedExtra = buildExtraDescription(
      row,
      headers,
      headerIndexByName,
      options?.mergeToDescription,
    );
    const description =
      [baseDesc, mergedExtra].filter((p) => Boolean(p && p.trim().length > 0)).join('\n\n') ||
      null;
    const preconditions = getCell(row, 'preconditions') || null;
    const priorityNorm = normalizePriority(getCell(row, 'priority'), defaultPriority);
    if (priorityNorm.unknown && !unknownPriorityWarned) {
      unknownPriorityWarned = true;
      warnings.push(
        `Unrecognized priority "${priorityNorm.unknown}" fell back to "${defaultPriority}"`,
      );
    }
    const status = normalizeStatus(getCell(row, 'status'));
    const automationStatus = normalizeAutomation(getCell(row, 'automation_status'));
    const tags = parseTags(getCell(row, 'tags'));

    current = {
      code: code || null,
      kind,
      suitePath,
      title,
      description,
      preconditions,
      priority: priorityNorm.value,
      status,
      automationStatus,
      tags,
      steps: [],
      checklistItems: [],
    };

    if (stepAction.length > 0 || stepExpected.length > 0) {
      const splitSteps = splitStepLines(
        stepAction,
        stepExpected,
        Boolean(options?.splitMultilineSteps),
      );
      for (const s of splitSteps) {
        if (kind === 'checklist') {
          const { title: itemTitle, expectedHint } = splitChecklistTitleAndHint(
            s.action,
            s.expectedResult || null,
          );
          current.checklistItems.push({
            section: stepSection || null,
            title: itemTitle,
            expectedHint,
          });
        } else {
          current.steps.push(s);
        }
      }
    }

    items.push(current);
  }

  return {
    headers,
    sampleRows,
    suggestedMapping,
    totalRows: rows.length - 1,
    items,
    warnings,
    errors,
  };
}

export function parseTestItemsFromCsv(
  csvText: string,
  options?: TabularParseOptions & {
    delimiter?: CsvDelimiter;
  },
): {
  detectedDelimiter: CsvDelimiter;
  headers: string[];
  sampleRows: string[][];
  suggestedMapping: Partial<Record<CsvFieldName, string>>;
  totalRows: number;
  items: ParsedCsvTestItem[];
  warnings: string[];
  errors: string[];
} {
  const { delimiter, rows } = parseCsvRows(csvText, options?.delimiter);
  const parsed = parseTestItemsFromRows(rows, options);
  return {
    detectedDelimiter: delimiter,
    ...parsed,
  };
}

export function buildExportTabularRows(items: ExportableTestItem[]): string[][] {
  const rows: string[][] = [];

  for (const item of items) {
    const baseMetadata = [
      item.code,
      item.kind,
      item.suitePath ?? '',
      item.title,
      item.description ?? '',
      item.preconditions ?? '',
      item.priority,
      item.status,
      item.automationStatus,
      item.tags.join(';'),
    ];

    if (item.kind === 'case') {
      if (item.steps.length === 0) {
        rows.push([...baseMetadata, '', '', '']);
      } else {
        item.steps.forEach((step, idx) => {
          if (idx === 0) {
            rows.push([...baseMetadata, '', step.action, step.expectedResult]);
          } else {
            rows.push([
              item.code,
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              step.action,
              step.expectedResult,
            ]);
          }
        });
      }
    } else {
      if (item.checklistItems.length === 0) {
        rows.push([...baseMetadata, '', '', '']);
      } else {
        item.checklistItems.forEach((ci, idx) => {
          if (idx === 0) {
            rows.push([
              ...baseMetadata,
              ci.section ?? '',
              ci.title,
              ci.expectedHint ?? '',
            ]);
          } else {
            rows.push([
              item.code,
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              ci.section ?? '',
              ci.title,
              ci.expectedHint ?? '',
            ]);
          }
        });
      }
    }
  }

  return rows;
}

export function exportTestItemsToCsv(
  items: ExportableTestItem[],
  delimiter: CsvDelimiter = ',',
): string {
  return stringifyCsv(CANONICAL_CSV_HEADERS, buildExportTabularRows(items), delimiter);
}
