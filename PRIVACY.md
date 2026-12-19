# TabPool privacy policy

TabPool uses Chrome’s tabs permission to compare tab URLs with your list, open replacements, swap preloaded tabs into place when matched, activate shortcuts and request protection against automatic discarding. The tabGroups permission manages, optionally positions, and moves the dedicated preload tab group across normal windows when evacuating an emptied window or following focus. The webNavigation permission observes top-level HTTP(S) navigation URLs and transition types locally to replace matching address bar, new tab, or bookmark navigations with preloaded tabs while skipping reloads, redirects, and (by default) back/forward history and form submissions. Alarms trigger a periodic repair check.

The extension stores your URL list, tab group preferences (name, color, and position), options page theme, learned same-host redirect landing URLs, and performance/multi-window preferences (`poolSize`, `directRedirect`, `fastIntercept`, `delayedRefill`, `followWindow`) in local extension storage. Session storage tracks managed tab IDs, active tab slot state, the preload group ID, title and window ID, previous discard settings, and recent creation times by URL. No analytics, advertising, remote code or developer-operated server is used. TabPool does not read page contents or send browsing data to its developer.

Preloading makes normal browser requests to the websites you choose, including normal browser cookies and redirects. Those sites apply their own privacy policies. Chrome may also record visits in its history. Avoid private tokens in URLs.

Clear the list and save to stop preloading. Removing the extension clears its storage. Browser history and site data are managed separately by Chrome.

For questions, open a GitHub issue without including private URLs.
