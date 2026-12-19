# Chrome Web Store listing

**TabPool** · Productivity · Simplified Chinese

为常用网页提前打开待用标签。你把它拖出预加载组、关闭它、进入新的对话，或从地址栏、新标签页、书签访问同一网址时，TabPool 会将就绪标签原位替换并移出组，同时在后台准备下一页。每个网址可按需保留 1～3 个待用标签。

预加载标签保存在折叠标签组中（默认无标题蓝色圆点，点击即可展开），可在选项页自定义标签组名称、9 种标签组颜色、固定位置（最左侧或最右侧）、选项页浅色/深色主题，以及每址预加载数量、直达已知重定向落地页、已有标签页极速截获、切页错峰延迟补页和池组跟随焦点窗口等高级选项。关闭或拖走预加载组所在窗口的最后一个普通标签页时，若还有其他普通窗口，分组会自动无刷新迁移过去。在选项中每行填写一个网址，或使用 ChatGPT 和 Gemini 示例；后台自动跳转的子路径会被自动识别并保留在组内。保存后开始预加载，清空并保存即可暂停。后台页面会消耗内存和网络流量。

## Review notes

Single purpose: maintain a group of ready tabs for user-selected URLs.

- tabs: compare URLs, create, move, remove and activate tabs, manage autoDiscardable.
- tabGroups: identify, collapse, style, optionally position, and migrate the dedicated group across normal windows.
- webNavigation: observe top-level HTTP(S) navigation URLs and transition qualifiers locally to swap matching navigations to preloaded tabs while skipping reloads, redirects, and (by default) back/forward history and form submissions.
- storage: keep local options (URL list, group name/color/position, options page theme, learned same-host redirect targets, and performance/multi-window preferences) and session-only tab state and rate limits.
- alarms: recover missed events with a one-minute reconciliation.
- Remote code: none.

Privacy policy: https://github.com/Hallocrux/TabPool/blob/main/PRIVACY.md

Test without an account by saving https://example.org/ in Options. Expand the preload group, drag the tab out and verify the original remains open and one new tab appears in the group. Clear the list and save to stop.
