# Chrome Web Store listing

**TabPool** · Productivity · Simplified Chinese

为常用网页提前打开一个标签。你把它拖出 cached 组、关闭它或进入新的对话后，TabPool 会在后台准备下一页。每个网址保留一个待用标签。

在选项中每行填写一个网址，或使用 ChatGPT 和 Gemini 示例。保存后开始预加载，清空并保存即可暂停。后台页面会消耗内存和网络流量。请使用不会反复跳转的稳定网址。

## Review notes

Single purpose: maintain a group of ready tabs for user-selected URLs.

- tabs: compare URLs, create and activate tabs, manage autoDiscardable.
- tabGroups: identify and label the dedicated group.
- storage: keep local options and session-only tab state and rate limits.
- alarms: recover missed events with a one-minute reconciliation.
- Remote code: none.

Privacy policy: https://github.com/Hallocrux/TabPool/blob/main/PRIVACY.md

Test without an account by saving https://example.org/ in Options. Drag the tab out of cached and verify the original remains open and one new tab appears in the group. Clear the list and save to stop.
