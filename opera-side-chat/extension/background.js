// The service worker opens the panel and runs the model work (src/background/turns.js), so a
// search keeps going after the side panel closes. The panel connects with a port named "panel"
// to send requests and show progress.

import * as db from './src/store/db.js';
import { LmUnavailableError } from './src/lm/client.js';
import { runTurn, RESEARCH_SKILL } from './src/panel/session.js';
import { createTurnService } from './src/background/turns.js';

if (chrome.sidePanel?.setPanelBehavior) {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
}

const ports = new Set();
const post = (port, msg) => {
  try {
    port.postMessage(msg);
  } catch {
    ports.delete(port); // the panel just closed
  }
};

// The browser stops an idle service worker after about 30 seconds, and an open port only keeps it
// alive while the panel is open. During a job, an extension call every 20 seconds keeps it running.
let keepAlive = null;
const service = createTurnService({
  runTurn,
  db,
  researchSkill: RESEARCH_SKILL,
  isLmDown: (e) => e instanceof LmUnavailableError,
  notify(msg) {
    if (msg.type === 'busy') {
      clearInterval(keepAlive);
      keepAlive = msg.busy ? setInterval(() => chrome.runtime.getPlatformInfo().catch(() => {}), 20_000) : null;
    }
    for (const port of ports) post(port, msg);
  },
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'panel') return;
  ports.add(port);
  service.panelOpened();
  port.onDisconnect.addListener(() => {
    ports.delete(port);
    if (!ports.size) service.panelClosed();
  });
  port.onMessage.addListener((msg) => {
    switch (msg?.type) {
      case 'viewing': service.viewing(msg.conversationId); break;
      case 'status': post(port, { type: 'status', ...service.status() }); break;
      case 'send': service.send(msg); break;
      case 'retry': service.retry(msg); break;
      case 'stop': service.stop(); break;
      case 'approve-answer': service.answerApproval(msg.id, msg.ok); break;
      default: break;
    }
  });
});
