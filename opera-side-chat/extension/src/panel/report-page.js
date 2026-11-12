// The wide-table view of one research result, opened from "Show full table".

import * as db from '../store/db.js';
import { renderMarkdown, reportToMarkdown } from './render.js';

const content = document.getElementById('content');
const id = new URLSearchParams(location.search).get('message');

await db.openDb();
const message = id ? await db.getMessage(id) : null;
if (message?.report) {
  document.getElementById('heading').textContent = `Research result, ${new Date(message.createdAt).toLocaleDateString('en-CA')}`;
  content.innerHTML = renderMarkdown(reportToMarkdown(message.report, message.unverified || []));
} else {
  content.textContent = 'This research result could not be found. It may have been deleted.';
}
