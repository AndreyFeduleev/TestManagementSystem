import ExcelJS from 'exceljs';
import type { XlsxImportInput, XlsxPreviewInput } from '@testfed/shared';
import type { Kysely } from 'kysely';
import type { Database } from '../db/types.js';
import {
  buildExportTabularRows,
  CANONICAL_CSV_HEADERS,
  parseTestItemsFromRows,
  sanitizeCsvCell,
} from './csvEngine.js';
import {
  loadExportableProjectItems,
  persistImportedTestItems,
} from './csvService.js';
import type { ExportFilters } from './formatsService.js';
import { ServiceHttpError } from './repositoryService.js';

const MAX_XLSX_ROWS = 50_000;

export function cellValueToString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (Array.isArray(obj.richText)) {
      return obj.richText
        .map((part) => (part && typeof part === 'object' ? String((part as { text?: unknown }).text ?? '') : ''))
        .join('');
    }
    if (typeof obj.text === 'string') {
      return obj.text;
    }
    if ('result' in obj) {
      return cellValueToString(obj.result);
    }
  }
  return String(val);
}

export async function exportProjectXlsx(
  db: Kysely<Database>,
  projectId: string,
  filters: ExportFilters,
): Promise<{ projectKey: string; buffer: Buffer }> {
  const { project, items } = await loadExportableProjectItems(db, projectId, filters);
  const rows = buildExportTabularRows(items);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Testfed';
  const sheet = workbook.addWorksheet('Testfed', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  const headerRow = sheet.addRow([...CANONICAL_CSV_HEADERS]);
  headerRow.font = { bold: true };

  const widths = [12, 12, 26, 36, 36, 30, 12, 12, 16, 20, 18, 36, 36];
  sheet.columns = CANONICAL_CSV_HEADERS.map((_, idx) => ({
    width: widths[idx] ?? 20,
  }));

  for (const row of rows) {
    sheet.addRow(row.map((cell) => sanitizeCsvCell(cell)));
  }

  const out = await workbook.xlsx.writeBuffer();
  return {
    projectKey: project.key,
    buffer: Buffer.from(out),
  };
}

async function readXlsxWorkbookRows(
  dataBase64: string,
  maxBytes: number,
  requestedSheetName?: string,
): Promise<{ sheetNames: string[]; selectedSheet: string; rows: string[][] }> {
  const cleanBase64 = dataBase64.includes(',') ? dataBase64.split(',')[1]! : dataBase64;
  const buffer = Buffer.from(cleanBase64, 'base64');

  if (buffer.length === 0) {
    throw new ServiceHttpError(400, 'XLSX file is empty');
  }
  if (buffer.length > maxBytes) {
    throw new ServiceHttpError(413, 'XLSX file exceeds maximum allowed size');
  }
  if (
    buffer.length < 4 ||
    buffer[0] !== 0x50 ||
    buffer[1] !== 0x4b ||
    buffer[2] !== 0x03 ||
    buffer[3] !== 0x04
  ) {
    throw new ServiceHttpError(400, 'Invalid XLSX file');
  }

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw new ServiceHttpError(400, 'Invalid or corrupted XLSX workbook');
  }

  const sheetNames = workbook.worksheets.map((ws) => ws.name);
  if (sheetNames.length === 0) {
    throw new ServiceHttpError(400, 'XLSX workbook has no worksheets');
  }

  const sheet = requestedSheetName
    ? workbook.worksheets.find((ws) => ws.name === requestedSheetName)
    : workbook.worksheets[0];

  if (!sheet) {
    throw new ServiceHttpError(400, `Worksheet "${requestedSheetName}" not found`);
  }
  if (sheet.rowCount === 0) {
    throw new ServiceHttpError(400, 'XLSX workbook has no rows');
  }
  if (sheet.rowCount > MAX_XLSX_ROWS) {
    throw new ServiceHttpError(400, `XLSX workbook exceeds maximum of ${MAX_XLSX_ROWS} rows`);
  }

  const colCount = Math.max(sheet.columnCount, 1);
  const rows: string[][] = [];
  for (let r = 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const cells: string[] = [];
    for (let c = 1; c <= colCount; c++) {
      cells.push(cellValueToString(row.getCell(c).value));
    }
    if (cells.some((cell) => cell.trim().length > 0)) {
      rows.push(cells);
    }
  }

  return {
    sheetNames,
    selectedSheet: sheet.name,
    rows,
  };
}

export async function previewProjectXlsx(input: XlsxPreviewInput, maxBytes: number) {
  const { sheetNames, selectedSheet, rows } = await readXlsxWorkbookRows(
    input.dataBase64,
    maxBytes,
    input.sheetName,
  );

  const parsed = parseTestItemsFromRows(rows, {
    columnMap: input.columnMap,
    defaultKind: input.defaultKind,
    defaultSuitePath: input.defaultSuitePath,
    defaultPriority: input.defaultPriority,
    rowMode: input.rowMode,
    defaultChecklistTitle: input.defaultChecklistTitle,
    mergeToDescription: input.mergeToDescription,
    splitMultilineSteps: input.splitMultilineSteps,
  });

  const caseCount = parsed.items.filter((i) => i.kind === 'case').length;
  const checklistCount = parsed.items.filter((i) => i.kind === 'checklist').length;
  const maxPreview = input.maxPreviewItems ?? 100;

  return {
    sheetNames,
    selectedSheet,
    headers: parsed.headers,
    sampleRows: parsed.sampleRows,
    suggestedMapping: parsed.suggestedMapping,
    totalRows: parsed.totalRows,
    parsedItemsCount: parsed.items.length,
    caseCount,
    checklistCount,
    previewItems: parsed.items.slice(0, maxPreview),
    warnings: parsed.warnings,
    errors: parsed.errors,
  };
}

export async function importProjectXlsx(
  db: Kysely<Database>,
  projectId: string,
  actorUserId: string | null,
  input: XlsxImportInput,
  maxBytes: number,
) {
  const { rows } = await readXlsxWorkbookRows(input.dataBase64, maxBytes, input.sheetName);

  const parsed = parseTestItemsFromRows(rows, {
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

  return persistImportedTestItems(
    db,
    projectId,
    actorUserId,
    input.mode,
    parsed.items,
    parsed.warnings,
  );
}
