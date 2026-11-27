import { ServiceHttpError } from './repositoryService.js';

export function validateTrackerBaseUrl(
  rawUrl: string,
  allowedHostsCsv: string,
): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new ServiceHttpError(400, 'Invalid tracker base URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ServiceHttpError(400, 'Tracker URL must use http or https');
  }

  const allowlist = allowedHostsCsv
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);

  if (allowlist.length > 0) {
    const hostname = parsed.hostname.toLowerCase();
    const hostPort = parsed.host.toLowerCase();
    if (!allowlist.includes(hostname) && !allowlist.includes(hostPort)) {
      throw new ServiceHttpError(
        400,
        `Tracker host '${parsed.hostname}' is not in INTEGRATION_ALLOWED_HOSTS`,
      );
    }
  }

  return rawUrl.trim().replace(/\/+$/, '');
}
