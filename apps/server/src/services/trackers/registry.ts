import type { IssueProvider } from '@testfed/shared';
import { ServiceHttpError } from '../repositoryService.js';
import { JiraAdapter } from './jiraAdapter.js';
import { YouTrackAdapter } from './youtrackAdapter.js';

export function getTrackerAdapter(
  provider: IssueProvider,
  fetchFn: typeof fetch = fetch,
) {
  if (provider === 'youtrack') {
    return new YouTrackAdapter(fetchFn);
  }
  if (provider === 'jira') {
    return new JiraAdapter(fetchFn);
  }
  throw new ServiceHttpError(
    400,
    `Live integration for '${provider}' is not enabled in this version; use YouTrack or Jira`,
  );
}
