# TabPool

Keep preloaded Chrome tabs per URL in a compact collapsible tab group (with customizable name, color, position, pool size, and multi-window migration). Drag a tab out to use it, navigate from the address bar, new tab, or bookmarks to swap it in place, or start a conversation that changes the URL. TabPool leaves your work open and prepares replacements in the background.

## Install

1. [Download the source ZIP](https://github.com/Hallocrux/TabPool/archive/refs/heads/main.zip) and extract it.
2. Open `chrome://extensions`, enable Developer mode and click **Load unpacked**. Select the **extension** subfolder.
3. In Options, enter one HTTP(S) URL per line or click **填入 ChatGPT 和 Gemini**, optionally customize the tab group appearance, position, theme, and performance/multi-window options, then click **保存并应用**. The list starts empty.

## 使用

右键扩展图标打开「选项」。保存列表后，TabPool 会在一个普通窗口中维护一个**折叠标签组**（默认无标题蓝色圆点，可在选项页自定义标签组名称和颜色；旧版本遗留的 `cached` 组会自动迁移），请勿将该组用于存放其他网页。拖走、关闭或在激活后进入具体对话时，扩展会在后台补页。清空列表并保存可暂停补页，原页面会保留。

- 在选项页可自定义：
  - **标签组名称**：留空时仅显示彩色圆点，也可输入任意自定义名称。
  - **标签组颜色**：支持 Chrome 标签组的全部 9 种配色（灰、蓝、红、黄、绿、粉、紫、青、橙），默认蓝色。
  - **标签组位置**：默认**不固定**；也可设为**固定在最左侧（固定标签页之后）**或**固定在最右侧**，移动、新开或取消固定标签页后会自动回到指定位置。
  - **页面主题**：支持选项页**跟随系统**、**浅色**或**深色（黑暗模式）**。
  - **每址预加载数**：支持每个网址预加载 **1 / 2 / 3 页**（默认 1 页），连续多次打开同一网址时可实现连续秒开，并优先切出已完成加载的标签。
  - **补页直达已知重定向落地页**（默认开启）：后台补页时直接加载已学习到的同站点落地页（如 `https://antigravity.google.com/remote`），跳过跳转等待。
  - **已有标签页极速截获**（默认关闭）：开启后，非空白标签页在 `onBeforeNavigate` 阶段（收到服务器响应前）即直接秒切，省去 DNS/TLS/TTFB 等待，仍不拦截 `F5` 刷新；注意：后退/前进或跨站表单提交到列表页时也会被替换并丢失该页后退历史。
  - **切页后错峰延迟补页（0.8 秒）**（默认关闭）：切出页面后延后 0.8 秒再创建新后台页，减少与刚切出的重型网页抢占 CPU 与网络带宽。
  - **池组跟随当前焦点窗口**（默认关闭）：切换普通窗口时，自动将折叠且未激活的预加载组无刷新迁入当前焦点窗口，减少跨窗移动并避免关闭后台窗口时误杀预加载页。
- **多窗口空窗自动撤离**（默认生效）：当关闭或拖走预加载组所在窗口的最后一个普通标签页，且还存在其他普通窗口时，TabPool 会将整个预加载标签组**原封不动、无刷新地迁移**到另一个普通窗口并保持折叠，原窗口随之自然关闭，避免预加载页被关闭后重建。（注：若在窗口仍有其他普通标签页时直接点击窗口关闭按钮 `×` / `Alt+F4` / `Cmd+Shift+W`，受 Chrome 扩展 API 限制无法拦截销毁，扩展会在剩余窗口并发快速重建。）
- 在地址栏（`Ctrl+L` / `Cmd+L`）、空白新标签页、中键书签或扩展打开链接（如 Surfingkeys 的 `t` / `o` / `b` 等）访问列表中的网址（或已学习到的同站点重定向落地页）时，若预加载组中已有就绪页，会将其移至当前标签位置并移出组（保留原非预加载分组），关闭触发跳转的标签页并在后台补下一页。
- 默认模式不会拦截刷新（`F5`）、前进/后退、表单提交、站内链接跳转重定向、固定标签页、无痕/弹窗窗口，以及子框架或预渲染导航；单页应用站内点击跳转也不拦截。
- `Alt+Shift+C` 打开已配置的 ChatGPT 首页，`Alt+Shift+G` 打开 Gemini 首页（直达快路径，不等待其他缺页创建）。可在 `chrome://extensions/shortcuts` 调整。
- 只为常驻页请求禁止自动回收。手动拖出或替换后恢复原设置。Chrome 仍可能冻结后台页。
- 网址包含查询参数和锚点。Gemini 默认地址也匹配带账户编号的应用首页；导航截获同时支持 `http://` 与尾部斜杠差异。后台未激活预加载页发生自动重定向（例如 `https://antigravity.google.com/` 跳转到 `https://antigravity.google.com/remote`）时，扩展会自动保留该标签并记录同站点落地地址，避免被移出组和反复重建；激活使用后再跳转到其他子页面才会移出组并补页。若输入内容后网址不变，请手动拖出。
- 每个地址每分钟最多新建 5 次（多页预加载按份数等比放宽），防止异常情况循环开页。避免填入一次性链接、支付、退出登录等会触发操作的地址。
- 预加载标签组在组内无激活标签页时会自动保持折叠，并在发现多个预加载组时自动合并清理。若 Chrome 书签栏自动固定了标签页组，可右键书签栏上的该分组选择「从书签栏上取消固定分组」（不影响其他分组），或到 Chrome `chrome://settings/appearance` 中关闭「自动将新创建的标签页组固定到书签栏」；同时建议开启 Chrome「启动时：继续浏览上次打开的网页」以减少重启生成副本，书签栏残留副本可右键「删除标签页组」清理。
- 后台打开页面会占用内存和流量。关闭整个组也会触发重建。

## Development

No build step or dependencies. Run `node test.cjs` with Node 20+ for mocked Chrome API tests. For a manual check, drag a ready tab to another window, verify a single replacement appears, then inspect Auto Discardable in `chrome://discards`. Test with an empty list before uninstalling to release managed tabs.

Package from the repository root with `(cd extension && zip -r ../TabPool.zip .)`.

[Privacy](PRIVACY.md) · [MIT license](LICENSE)
