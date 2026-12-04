#!/usr/bin/env node
/**
 * Standalone Playwright JSON report uploader for Testfed CI pipelines.
 * Zero external dependencies (requires Node.js 18+).
 *
 * Required env vars:
 *   TESTFED_URL        Base URL of your Testfed instance (e.g. https://tms.example.com)
 *   TESTFED_PROJECT_ID Project UUID in Testfed
 *   TESTFED_API_TOKEN  Project API token (tf_...)
 *
 * Optional env vars:
 *   TESTFED_REPORT_PATH       Path to Playwright JSON report (default: ./playwright-report.json)
 *   TESTFED_RUN_ID            Optional Testfed manual test run UUID to sync results into
 *   TESTFED_OVERWRITE_MANUAL  "1" or "true" to overwrite manual QA verdicts in linked run
 *   TESTFED_AUTO_MARK         "1" or "true" to mark matched items as automated
 *   TESTFED_ENVIRONMENT       Override environment label
 *   TESTFED_FAIL_ON_ERROR     "1" or "true" to exit with code 1 if upload fails (default: false)
 */

import fs from 'node:fs/promises';
import path from 'node:path';

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_TOTAL_BYTES = 18 * 1024 * 1024;
const UPLOAD_TIMEOUT_MS = 15_000;

function detectCiMetadata() {
  const env = process.env;
  if (env.GITHUB_ACTIONS === 'true') {
    const serverUrl = (env.GITHUB_SERVER_URL || 'https://github.com').replace(/\/+$/, '');
    const repo = env.GITHUB_REPOSITORY || '';
    const runId = env.GITHUB_RUN_ID || '';
    return {
      ciProvider: 'github',
      branch: env.GITHUB_HEAD_REF || env.GITHUB_REF_NAME || null,
      commitSha: env.GITHUB_SHA || null,
      buildNumber: env.GITHUB_RUN_NUMBER || null,
      buildUrl: repo && runId ? `${serverUrl}/${repo}/actions/runs/${runId}` : null,
    };
  }
  if (env.GITLAB_CI === 'true') {
    return {
      ciProvider: 'gitlab',
      branch: env.CI_COMMIT_REF_NAME || null,
      commitSha: env.CI_COMMIT_SHA || null,
      buildNumber: env.CI_PIPELINE_IID || env.CI_PIPELINE_ID || null,
      buildUrl: env.CI_PIPELINE_URL || null,
    };
  }
  if (env.JENKINS_URL || env.BUILD_URL) {
    return {
      ciProvider: 'jenkins',
      branch: env.GIT_BRANCH || env.BRANCH_NAME || null,
      commitSha: env.GIT_COMMIT || null,
      buildNumber: env.BUILD_NUMBER || null,
      buildUrl: env.BUILD_URL || null,
    };
  }
  return {
    ciProvider: 'generic',
    branch: env.TESTFED_BRANCH || null,
    commitSha: env.TESTFED_COMMIT_SHA || null,
    buildNumber: env.TESTFED_BUILD_NUMBER || null,
    buildUrl: env.TESTFED_BUILD_URL || null,
  };
}

async function embedFailedScreenshots(report, reportDir) {
  let totalBytes = 0;

  async function processResult(testStatus, res) {
    if (!res || !Array.isArray(res.attachments)) return;
    const isFailed =
      testStatus === 'unexpected' ||
      res.status === 'failed' ||
      res.status === 'timedOut' ||
      res.status === 'interrupted';

    const kept = [];
    for (const att of res.attachments) {
      const mime = typeof att?.contentType === 'string' ? att.contentType.toLowerCase().trim() : '';
      if (!ALLOWED_IMAGE_MIMES.has(mime)) {
        // Strip large non-image inline bodies (e.g. traces/videos)
        continue;
      }
      if (!isFailed) continue;

      if (typeof att.body === 'string' && att.body.length > 0) {
        const approxBytes = Math.ceil((att.body.length * 3) / 4);
        if (approxBytes <= MAX_FILE_BYTES && totalBytes + approxBytes <= MAX_TOTAL_BYTES) {
          totalBytes += approxBytes;
          kept.push({ name: att.name || 'screenshot.png', contentType: mime, body: att.body });
        }
        continue;
      }

      if (typeof att.path === 'string' && att.path.trim()) {
        const resolvedPath = path.isAbsolute(att.path)
          ? att.path
          : path.resolve(reportDir, att.path);
        try {
          const buf = await fs.readFile(resolvedPath);
          if (buf.length > 0 && buf.length <= MAX_FILE_BYTES && totalBytes + buf.length <= MAX_TOTAL_BYTES) {
            totalBytes += buf.length;
            kept.push({
              name: att.name || path.basename(resolvedPath),
              contentType: mime,
              body: buf.toString('base64'),
            });
          }
        } catch {
          // Ignore missing local attachment files
        }
      }
    }
    res.attachments = kept;
  }

  async function walkSuite(suite) {
    if (!suite || typeof suite !== 'object') return;
    if (Array.isArray(suite.specs)) {
      for (const spec of suite.specs) {
        if (!Array.isArray(spec?.tests)) continue;
        for (const test of spec.tests) {
          if (!Array.isArray(test?.results)) continue;
          for (const res of test.results) {
            await processResult(test.status, res);
          }
        }
      }
    }
    if (Array.isArray(suite.suites)) {
      for (const child of suite.suites) {
        await walkSuite(child);
      }
    }
  }

  if (Array.isArray(report?.suites)) {
    for (const s of report.suites) {
      await walkSuite(s);
    }
  }
}

async function main() {
  const baseUrl = (process.env.TESTFED_URL || '').trim().replace(/\/+$/, '');
  const projectId = (process.env.TESTFED_PROJECT_ID || '').trim();
  const apiToken = (process.env.TESTFED_API_TOKEN || '').trim();
  const reportPath = (process.env.TESTFED_REPORT_PATH || './playwright-report.json').trim();
  const autoMark = ['1', 'true', 'yes'].includes(
    (process.env.TESTFED_AUTO_MARK || '').toLowerCase(),
  );
  const overwriteManual = ['1', 'true', 'yes'].includes(
    (process.env.TESTFED_OVERWRITE_MANUAL || '').toLowerCase(),
  );
  const linkedRunId = (process.env.TESTFED_RUN_ID || '').trim() || null;
  const failOnError = ['1', 'true', 'yes'].includes(
    (process.env.TESTFED_FAIL_ON_ERROR || '').toLowerCase(),
  );

  if (!baseUrl || !projectId || !apiToken) {
    console.warn(
      '[testfed-upload] Missing TESTFED_URL, TESTFED_PROJECT_ID, or TESTFED_API_TOKEN. Skipping upload.',
    );
    process.exit(failOnError ? 1 : 0);
  }

  let reportRaw;
  try {
    reportRaw = await fs.readFile(reportPath, 'utf8');
  } catch (err) {
    console.warn(`[testfed-upload] Cannot read Playwright report at "${reportPath}": ${err.message}`);
    process.exit(failOnError ? 1 : 0);
  }

  let playwrightReport;
  try {
    playwrightReport = JSON.parse(reportRaw);
  } catch (err) {
    console.warn(`[testfed-upload] Invalid JSON in "${reportPath}": ${err.message}`);
    process.exit(failOnError ? 1 : 0);
  }

  await embedFailedScreenshots(playwrightReport, path.dirname(path.resolve(reportPath)));

  const ci = detectCiMetadata();
  const payload = {
    ...ci,
    environment: process.env.TESTFED_ENVIRONMENT?.trim() || null,
    linkedRunId,
    overwriteManual,
    autoMarkAutomated: autoMark,
    playwrightReport,
  };

  const endpoint = `${baseUrl}/api/v1/projects/${encodeURIComponent(projectId)}/automation/ingest`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiToken}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    });

    const text = await res.text();
    if (!res.ok) {
      console.warn(`[testfed-upload] Upload failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
      process.exit(failOnError ? 1 : 0);
    }

    const data = JSON.parse(text);
    const run = data.run || {};
    const syncInfo = data.linkedRunSync
      ? `, linkedRun=${data.linkedRunSync.linkedRunId} (updated=${data.linkedRunSync.updatedCount}, skippedManual=${data.linkedRunSync.skippedManualCount}, closed=${data.linkedRunSync.skippedClosedRun})`
      : '';
    console.log(
      `[testfed-upload] Uploaded run ${run.id || ''} (${run.status || 'unknown'}): ` +
        `total=${run.totalCount ?? 0}, passed=${run.passedCount ?? 0}, failed=${run.failedCount ?? 0}, ` +
        `matched=${run.matchedCount ?? 0}${syncInfo}`,
    );
  } catch (err) {
    console.warn(`[testfed-upload] Network error uploading to Testfed: ${err.message}`);
    process.exit(failOnError ? 1 : 0);
  }
}

main();
