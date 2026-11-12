// The service worker only opens the panel. All model work lives in the panel page,
// so closing the panel stops everything.
if (chrome.sidePanel?.setPanelBehavior) {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
}
