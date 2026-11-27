import type {
  AutomationStatus,
  CsvDelimiter,
  CsvFieldName,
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
  // Canonical Testfed headers
  code: 'code',
  id: 'code',
  key: 'code',
  kind: 'kind',
  type: 'kind',
  suite_path: 'suite_path',
  suite: 'suite_path',
  section: 'suite_path',
  'section hierarchy': 'suite_path',
  title: 'title',
  name: 'title',
  description: 'description',
  preconditions: 'preconditions',
  priority: 'priority',
  status: 'status',
  automation_status: 'automation_status',
  automation: 'automation_status',
  tags: 'tags',
  step_section: 'step_section',
  step_action: 'step_action',
  steps: 'step_action',
  steps_actions: 'step_action',
  'step description': 'step_action',
  step_expected: 'step_expected',
  'expected result': 'step_expected',
  steps_result: 'step_expected',
  expected: 'step_expected',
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

function normalizeKind(raw: string): TestItemKind {
  const v = raw.trim().toLowerCase();
  if (v === 'checklist' || v === 'чек-лист' || v === 'чеклист') return 'checklist';
  return 'case';
}

function normalizePriority(raw: string): Priority {
  const v = raw.trim().toLowerCase();
  if (v === 'critical' || v === 'high' || v === 'medium' || v === 'low') {
    return v;
  }
  return 'medium';
}

function normalizeStatus(raw: string): TestItemStatus {
  const v = raw.trim().toLowerCase();
  if (v === 'draft' || v === 'active' || v === 'deprecated') {
    return v;
  }
  return 'active';
}

function normalizeAutomation(raw: string): AutomationStatus {
  const v = raw.trim().toLowerCase();
  if (v === 'automated' || v === 'auto') return 'automated';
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

export function parseTestItemsFromRows(
  rows: string[][],
  options?: {
    columnMap?: Partial<Record<CsvFieldName, string>>;
  },
): {
  headers: string[];
  suggestedMapping: Partial<Record<CsvFieldName, string>>;
  totalRows: number;
  items: ParsedCsvTestItem[];
  warnings: string[];
  errors: string[];
} {
  if (rows.length === 0) {
    return {
      headers: [],
      suggestedMapping: {},
      totalRows: 0,
      items: [],
      warnings: [],
      errors: ['CSV file is empty'],
    };
  }

  const headers = rows[0]!.map((h) => h.trim());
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

  if (indexFor('title') === undefined) {
    errors.push('Missing required "title" column mapping');
    return {
      headers,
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

  let current: ParsedCsvTestItem | null = null;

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
        if (current.kind === 'checklist') {
          current.checklistItems.push({
            section: stepSection || null,
            title: stepAction || stepExpected,
            expectedHint: stepAction && stepExpected ? stepExpected : null,
          });
        } else {
          current.steps.push({
            action: stepAction || stepExpected,
            expectedResult: stepExpected,
          });
        }
      }
      continue;
    }

    const rawKind = getCell(row, 'kind');
    const kind = normalizeKind(rawKind);
    const suitePath = getCell(row, 'suite_path') || null;
    const description = getCell(row, 'description') || null;
    const preconditions = getCell(row, 'preconditions') || null;
    const priority = normalizePriority(getCell(row, 'priority'));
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
      priority,
      status,
      automationStatus,
      tags,
      steps: [],
      checklistItems: [],
    };

    if (stepAction.length > 0 || stepExpected.length > 0) {
      if (kind === 'checklist') {
        current.checklistItems.push({
          section: stepSection || null,
          title: stepAction || stepExpected,
          expectedHint: stepAction && stepExpected ? stepExpected : null,
        });
      } else {
        current.steps.push({
          action: stepAction || stepExpected,
          expectedResult: stepExpected,
        });
      }
    }

    items.push(current);
  }

  return {
    headers,
    suggestedMapping,
    totalRows: rows.length - 1,
    items,
    warnings,
    errors,
  };
}

export function parseTestItemsFromCsv(
  csvText: string,
  options?: {
    delimiter?: CsvDelimiter;
    columnMap?: Partial<Record<CsvFieldName, string>>;
  },
): {
  detectedDelimiter: CsvDelimiter;
  headers: string[];
  suggestedMapping: Partial<Record<CsvFieldName, string>>;
  totalRows: number;
  items: ParsedCsvTestItem[];
  warnings: string[];
  errors: string[];
} {
  const { delimiter, rows } = parseCsvRows(csvText, options?.delimiter);
  const parsed = parseTestItemsFromRows(rows, { columnMap: options?.columnMap });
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
