chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((error) => console.error("SidePanel behavior error:", error));

chrome.runtime.onInstalled.addListener(() => {
  console.log("ThreadCraft AI v2.0.0 installed.");
});
