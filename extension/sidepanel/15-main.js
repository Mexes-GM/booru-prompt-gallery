// sidepanel/15-main.js — Startup. Runs last: picks the iframe host only once every handler above exists.

if (DEV_MODE) {
  if (configBar) configBar.hidden = false;
  setEnvironment(localStorage.getItem(LOCAL_STORAGE_KEY) || DEV_URL);

  btnLocal?.addEventListener("click", () => {
    const url = btnLocal.getAttribute("data-url");
    localStorage.setItem(LOCAL_STORAGE_KEY, url);
    setEnvironment(url);
  });

  btnProd?.addEventListener("click", () => {
    const url = btnProd.getAttribute("data-url");
    localStorage.setItem(LOCAL_STORAGE_KEY, url);
    setEnvironment(url);
  });
} else {
  setEnvironment(pickProdUrl());
}

loadSiteProfiles();
startLedgerWatchdog();

restoreLedger().then(() => restoreQueue()).then(() => {
  updateQueueUI();
  if (promptQueue.length > 0) {
    dlog(`[Queue] Starting processing for ${promptQueue.length} restored prompts.`);
    processNext();
  }
});
