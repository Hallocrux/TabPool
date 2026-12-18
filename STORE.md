# Chrome Web Store listing

**TabPool** · Productivity · Simplified Chinese

为常用网页提前打开一个标签。你把它拖出预加载组、关闭它、进入新的对话，或从地址栏、新标签页、书签访问同一网址时，TabPool 会将就绪标签原位替换并移出组，同时在后台准备下一页。每个网址保留一个待用标签。

预加载标签保存在无标题的蓝色折叠标签组中（点击蓝点可展开），可在选项页设置固定在标签栏最左侧或最右侧。在选项中每行填写一个网址，或使用 ChatGPT 和 Gemini 示例。保存后开始预加载，清空并保存即可暂停。后台页面会消耗内存和网络流量。请使用不会反复跳转的稳定网址。

## Review notes

Single purpose: maintain a group of ready tabs for user-selected URLs.

- tabs: compare URLs, create, move, remove and activate tabs, manage autoDiscardable.
- tabGroups: identify, collapse, style and optionally position the dedicated group.
- webNavigation: observe top-level navigation URLs and transition qualifiers locally to swap matching navigations to preloaded tabs while skipping reloads, back/forward history, form submissions and redirects.
- storage: keep local options (URL list and group position) and session-only tab state and rate limits.
- alarms: recover missed events with a one-minute reconciliation.
- Remote code: none.

Privacy policy: https://github.com/Hallocrux/TabPool/blob/main/PRIVACY.md

Test without an account by saving https://example.org/ in Options. Expand the untitled blue group, drag the tab out and verify the original remains open and one new tab appears in the group. Clear the list and save to stop.
