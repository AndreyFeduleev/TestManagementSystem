import type {
  AutomationResultStatus,
  NormalizedAutomationResultInput,
} from '@testfed/shared';

function decodeXmlEntities(text: string): string {
  return text
    .replaceAll('<![CDATA[', '')
    .replaceAll(']]>', '')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&#39;', "'")
    .replaceAll('&#10;', '\n')
    .replaceAll('&#13;', '\r')
    .replaceAll('&amp;', '&');
}

function parseXmlAttributes(attrStr: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(attrStr)) !== null) {
    const key = m[1];
    const val = m[2] ?? m[3] ?? '';
    if (key) attrs[key] = decodeXmlEntities(val);
  }
  return attrs;
}

export function parseJunitXmlReport(xml: string): {
  results: NormalizedAutomationResultInput[];
  durationMs: number | null;
} {
  const results: NormalizedAutomationResultInput[] = [];
  let totalMs = 0;

  // Match both self-closing <testcase .../> and <testcase ...>...</testcase>
  const tcRegex = /<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/gi;
  let match: RegExpExecArray | null;

  while ((match = tcRegex.exec(xml)) !== null) {
    const attrs = parseXmlAttributes(match[1] ?? '');
    const inner = match[2] ?? '';

    const rawName = (attrs.name ?? '').trim();
    if (!rawName) continue;
    const className = (attrs.classname ?? attrs.class ?? '').trim();
    const filePath = (attrs.file ?? '').trim() || null;

    const timeSec = Number(attrs.time ?? '0');
    const durationMs =
      Number.isFinite(timeSec) && timeSec >= 0 ? Math.round(timeSec * 1000) : 0;
    totalMs += durationMs;

    let status: AutomationResultStatus = 'passed';
    let errorMessage: string | null = null;
    let stackTrace: string | null = null;

    const failureMatch =
      /<(?:failure|error)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:failure|error)>)/i.exec(inner);
    const skippedMatch = /<skipped\b([^>]*?)(?:\/>|>([\s\S]*?)<\/skipped>)/i.exec(inner);

    if (failureMatch) {
      status = 'failed';
      const fAttrs = parseXmlAttributes(failureMatch[1] ?? '');
      const fBody = decodeXmlEntities((failureMatch[2] ?? '').trim());
      errorMessage = (fAttrs.message ?? fAttrs.type ?? '').trim() || fBody.split('\n')[0] || 'Test failed';
      stackTrace = fBody || null;
    } else if (skippedMatch) {
      status = 'skipped';
      const sAttrs = parseXmlAttributes(skippedMatch[1] ?? '');
      const sMsg = (sAttrs.message ?? '').trim();
      if (sMsg) errorMessage = sMsg;
    }

    const fullTitle = className ? `${className} › ${rawName}` : rawName;

    results.push({
      title: rawName.slice(0, 500),
      fullTitle: fullTitle.slice(0, 1000),
      filePath: filePath ? filePath.slice(0, 500) : null,
      status,
      durationMs,
      retryCount: 0,
      errorMessage: errorMessage ? errorMessage.slice(0, 10_000) : null,
      stackTrace: stackTrace ? stackTrace.slice(0, 50_000) : null,
    });
  }

  return {
    results,
    durationMs: results.length > 0 ? totalMs : null,
  };
}

export function parseAllureResults(items: readonly Record<string, unknown>[]): {
  results: NormalizedAutomationResultInput[];
  durationMs: number | null;
} {
  const results: NormalizedAutomationResultInput[] = [];
  let totalMs = 0;

  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!name) continue;

    const fullName =
      typeof raw.fullName === 'string' && raw.fullName.trim() ? raw.fullName.trim() : name;
    const rawStatus = typeof raw.status === 'string' ? raw.status.toLowerCase() : 'passed';

    let status: AutomationResultStatus = 'passed';
    if (rawStatus === 'passed') status = 'passed';
    else if (rawStatus === 'skipped' || rawStatus === 'unknown') status = 'skipped';
    else status = 'failed'; // failed | broken

    const start = typeof raw.start === 'number' ? raw.start : 0;
    const stop = typeof raw.stop === 'number' ? raw.stop : 0;
    const durationMs = stop >= start && start > 0 ? Math.round(stop - start) : 0;
    totalMs += durationMs;

    const details =
      raw.statusDetails && typeof raw.statusDetails === 'object'
        ? (raw.statusDetails as Record<string, unknown>)
        : null;
    const errorMessage =
      typeof details?.message === 'string' && details.message.trim()
        ? details.message.trim().slice(0, 10_000)
        : null;
    const stackTrace =
      typeof details?.trace === 'string' && details.trace.trim()
        ? details.trace.trim().slice(0, 50_000)
        : null;

    const tags: string[] = [];
    let matchedCode: string | null = null;
    if (Array.isArray(raw.labels)) {
      for (const lbl of raw.labels) {
        if (!lbl || typeof lbl !== 'object') continue;
        const lObj = lbl as Record<string, unknown>;
        const lName = typeof lObj.name === 'string' ? lObj.name.toLowerCase() : '';
        const lVal = typeof lObj.value === 'string' ? lObj.value.trim() : '';
        if (!lVal) continue;
        if (lName === 'tag') tags.push(lVal.slice(0, 100));
        if ((lName === 'tms' || lName === 'testid' || lName === 'as_id') && !matchedCode) {
          matchedCode = lVal.slice(0, 60);
        }
      }
    }

    results.push({
      title: name.slice(0, 500),
      fullTitle: fullName.slice(0, 1000),
      status,
      durationMs,
      retryCount: 0,
      ...(tags.length > 0 ? { tags: tags.slice(0, 30) } : {}),
      ...(matchedCode ? { matchedCode } : {}),
      errorMessage,
      stackTrace,
    });
  }

  return {
    results,
    durationMs: results.length > 0 ? totalMs : null,
  };
}
