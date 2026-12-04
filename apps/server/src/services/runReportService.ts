import { APP_VERSION } from '@testfed/shared';
import type { Kysely } from 'kysely';
import type { Database } from '../db/types.js';
import { getRunDetail } from './runsService.js';
import { ServiceHttpError } from './repositoryService.js';

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const STATUS_LABEL: Record<string, string> = {
  passed: 'Passed',
  failed: 'Failed',
  blocked: 'Blocked',
  skipped: 'Skipped',
  retest: 'Retest',
  untested: 'Untested',
};

export async function generateRunHtmlReport(
  db: Kysely<Database>,
  runId: string,
  options?: { scriptNonce?: string },
): Promise<{ fileName: string; html: string }> {
  const detail = await getRunDetail(db, runId);
  if (!detail) {
    throw new ServiceHttpError(404, 'Test run not found');
  }
  const project = await db
    .selectFrom('projects')
    .select(['key', 'name'])
    .where('id', '=', detail.run.projectId)
    .executeTakeFirst();

  const { run, items } = detail;
  const { stats } = run;
  const completed = stats.total - stats.untested;
  const progressPct = stats.total > 0 ? Math.round((completed / stats.total) * 100) : 0;
  const passRatePct =
    completed > 0 ? Math.round((stats.passed / completed) * 100) : 0;

  const projectLabel = project ? `${project.name} (${project.key})` : run.projectId;
  const safeTitle = escapeHtml(run.title);
  const safeProject = escapeHtml(projectLabel);
  const safeEnv = escapeHtml(run.environment ?? '—');
  const safeStatus = escapeHtml(run.status.toUpperCase());

  const itemsHtml = items
    .map((item) => {
      const snap = item.snapshot;
      const statusClass = `badge-${escapeHtml(item.status)}`;
      const statusText = STATUS_LABEL[item.status] ?? escapeHtml(item.status);
      const stepsHtml =
        snap.kind === 'case' && snap.steps.length > 0
          ? `<div class="subblock">
              <div class="subblock-title">Steps</div>
              <ol class="steps-list">
                ${snap.steps
                  .map(
                    (s) =>
                      `<li><span class="step-action">${escapeHtml(s.action)}</span>${
                        s.expectedResult
                          ? `<div class="step-expected">Expected: ${escapeHtml(s.expectedResult)}</div>`
                          : ''
                      }</li>`,
                  )
                  .join('')}
              </ol>
            </div>`
          : '';

      const resultByChecklistId = new Map(
        (item.itemResults ?? []).map((r) => [r.itemId, r.status]),
      );
      const checklistHtml =
        snap.kind === 'checklist' && snap.checklistItems.length > 0
          ? `<div class="subblock">
              <div class="subblock-title">Checklist</div>
              <ul class="checklist">
                ${snap.checklistItems
                  .map((c) => {
                    const state = resultByChecklistId.get(c.id) ?? 'untested';
                    const stateBadge = STATUS_LABEL[state] ?? escapeHtml(state);
                    const section = c.section ? `[${escapeHtml(c.section)}] ` : '';
                    return `<li><span class="badge badge-${escapeHtml(state)}">${stateBadge}</span> ${section}${escapeHtml(c.title)}</li>`;
                  })
                  .join('')}
              </ul>
            </div>`
          : '';

      const notesHtml =
        item.actualResult || item.comment
          ? `<div class="notes">
              ${item.actualResult ? `<div><strong>Actual result:</strong> ${escapeHtml(item.actualResult)}</div>` : ''}
              ${item.comment ? `<div><strong>Comment:</strong> ${escapeHtml(item.comment)}</div>` : ''}
            </div>`
          : '';

      const issuesHtml =
        item.issueLinks.length > 0
          ? `<div class="issues">
              <strong>Linked issues:</strong>
              ${item.issueLinks
                .map(
                  (l) =>
                    `<span class="issue-chip">${escapeHtml(l.externalKey)} (${escapeHtml(l.provider)})</span>`,
                )
                .join(' ')}
            </div>`
          : '';

      const attachmentsHtml =
        item.attachments.length > 0
          ? `<div class="issues">
              <strong>Attachments:</strong>
              ${item.attachments
                .map((a) => `<span class="issue-chip">${escapeHtml(a.fileName)}</span>`)
                .join(' ')}
            </div>`
          : '';

      const sourceBadge =
        item.resultSource === 'automation'
          ? '<span class="badge badge-neutral">Auto</span>'
          : item.resultSource === 'manual'
            ? '<span class="badge badge-neutral">Manual</span>'
            : '';

      return `<article class="item-card">
        <div class="item-head">
          <div class="item-title-row">
            <span class="item-code">${escapeHtml(snap.code)}</span>
            <span class="item-title">${escapeHtml(snap.title)}</span>
          </div>
          <div class="item-meta">
            ${sourceBadge}
            <span class="badge badge-neutral">${escapeHtml(snap.priority)}</span>
            <span class="badge ${statusClass}">${statusText}</span>
          </div>
        </div>
        ${snap.tags.length > 0 ? `<div class="suite-path">${snap.tags.map((t) => escapeHtml(t)).join(', ')}</div>` : ''}
        ${stepsHtml}
        ${checklistHtml}
        ${notesHtml}
        ${issuesHtml}
        ${attachmentsHtml}
      </article>`;
    })
    .join('\n');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle} — Testfed Report</title>
  <style>
    :root {
      color-scheme: light;
      --bg: #f8fafc;
      --card: #ffffff;
      --border: #e2e8f0;
      --text: #0f172a;
      --muted: #64748b;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
    }
    .container { max-width: 1024px; margin: 0 auto; }
    .header {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 20px 24px;
      margin-bottom: 16px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
    }
    h1 { margin: 0 0 6px; font-size: 22px; }
    .meta { font-size: 13px; color: var(--muted); }
    .print-btn {
      background: #4f46e5;
      color: #fff;
      border: 0;
      border-radius: 8px;
      padding: 8px 14px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
      gap: 10px;
      margin-bottom: 16px;
    }
    .kpi {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 12px 14px;
    }
    .kpi-label { font-size: 12px; color: var(--muted); }
    .kpi-value { font-size: 20px; font-weight: 700; margin-top: 2px; }
    .item-card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 14px 18px;
      margin-bottom: 10px;
      break-inside: avoid;
    }
    .item-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    .item-title-row { display: flex; align-items: center; gap: 8px; }
    .item-code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      background: #f1f5f9;
      padding: 2px 6px;
      border-radius: 6px;
      color: #334155;
    }
    .item-title { font-weight: 600; font-size: 15px; }
    .item-meta { display: flex; gap: 6px; align-items: center; }
    .suite-path { font-size: 12px; color: var(--muted); margin-top: 4px; }
    .badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
    }
    .badge-neutral { background: #f1f5f9; color: #475569; }
    .badge-passed { background: #dcfce7; color: #166534; }
    .badge-failed { background: #fee2e2; color: #991b1b; }
    .badge-blocked { background: #fef3c7; color: #92400e; }
    .badge-skipped { background: #e2e8f0; color: #334155; }
    .badge-retest { background: #ede9fe; color: #5b21b6; }
    .badge-untested { background: #f1f5f9; color: #64748b; }
    .subblock { margin-top: 10px; font-size: 13px; }
    .subblock-title { font-weight: 600; color: #334155; margin-bottom: 4px; }
    .steps-list, .checklist { margin: 0; padding-left: 18px; }
    .checklist { list-style: none; padding-left: 0; }
    .checklist li { margin-bottom: 4px; }
    .step-expected { color: var(--muted); font-size: 12px; }
    .notes, .issues {
      margin-top: 8px;
      padding-top: 8px;
      border-top: 1px dashed var(--border);
      font-size: 13px;
    }
    .issue-chip {
      display: inline-block;
      background: #eef2ff;
      color: #3730a3;
      padding: 1px 6px;
      border-radius: 4px;
      font-size: 12px;
      margin-right: 4px;
    }
    .footer {
      margin-top: 20px;
      text-align: center;
      font-size: 12px;
      color: var(--muted);
    }
    @media print {
      body { background: #fff; padding: 0; }
      .print-btn { display: none; }
      .header, .kpi, .item-card { border-color: #cbd5e1; }
    }
  </style>
</head>
<body>
  <div class="container">
    <header class="header">
      <div>
        <h1>${safeTitle}</h1>
        <div class="meta">
          Project: <strong>${safeProject}</strong> &middot;
          Environment: <strong>${safeEnv}</strong> &middot;
          Status: <strong>${safeStatus}</strong> &middot;
          Generated: ${escapeHtml(new Date().toISOString())}
        </div>
      </div>
      <button type="button" id="print-btn" class="print-btn">Print / Save PDF</button>
    </header>

    <section class="kpi-grid">
      <div class="kpi"><div class="kpi-label">Progress</div><div class="kpi-value">${progressPct}% (${completed}/${stats.total})</div></div>
      <div class="kpi"><div class="kpi-label">Pass Rate</div><div class="kpi-value">${passRatePct}%</div></div>
      <div class="kpi"><div class="kpi-label">Passed</div><div class="kpi-value">${stats.passed}</div></div>
      <div class="kpi"><div class="kpi-label">Failed</div><div class="kpi-value">${stats.failed}</div></div>
      <div class="kpi"><div class="kpi-label">Blocked</div><div class="kpi-value">${stats.blocked}</div></div>
      <div class="kpi"><div class="kpi-label">Untested</div><div class="kpi-value">${stats.untested}</div></div>
    </section>

    <main>
      ${itemsHtml || '<div class="item-card">No items in this test run.</div>'}
    </main>

    <footer class="footer">
      Generated by Testfed v${escapeHtml(APP_VERSION)}
    </footer>
  </div>
  <script${options?.scriptNonce ? ` nonce="${escapeHtml(options.scriptNonce)}"` : ''}>document.getElementById('print-btn')?.addEventListener('click',function(){window.print();});</script>
</body>
</html>`;

  const slug = run.title
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '') || 'run-report';

  return {
    fileName: `${slug}-report.html`,
    html,
  };
}
