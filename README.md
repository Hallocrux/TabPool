# TabPool

Keep one preloaded Chrome tab per URL in a group named **cached**. Drag a tab out to use it, or start a conversation that changes the URL. TabPool leaves your work open and loads a replacement in the background.

## Install

1. [Download the source ZIP](https://github.com/Hallocrux/TabPool/archive/refs/heads/main.zip) and extract it.
2. Open `chrome://extensions`, enable Developer mode and click **Load unpacked**. Select the **extension** subfolder.
3. In Options, enter one stable HTTP(S) URL per line or click **填入 ChatGPT 和 Gemini**. Click **保存并应用**. The list starts empty.

## 使用

右键扩展图标打开「选项」。保存列表后，TabPool 会在一个普通窗口中维护名为 **cached** 的专用组。请勿与其他同名组混用。拖走、关闭或进入具体对话后，扩展会在后台补页。清空列表并保存可暂停补页，原页面会保留。

- `Alt+Shift+C` 打开已配置的 ChatGPT 首页，`Alt+Shift+G` 打开 Gemini 首页。可在 `chrome://extensions/shortcuts` 调整。
- 只为常驻页请求禁止自动回收。手动拖出后恢复原设置。Chrome 仍可能冻结后台页。
- 网址包含查询参数和锚点。Gemini 默认地址也匹配带账户编号的应用首页。若输入内容后网址不变，请手动拖出。
- 地址重定向可能触发重复补页，每个地址每分钟最多新建五次。请使用登录后稳定的网址，避免一次性链接、支付、退出登录等会触发操作的地址。
- 后台打开页面会占用内存和流量。关闭整个组也会触发重建。

## Development

No build step or dependencies. Run `node test.cjs` with Node 20+ for mocked Chrome API tests. For a manual check, drag a ready tab to another window, verify a single replacement appears, then inspect Auto Discardable in `chrome://discards`. Test with an empty list before uninstalling to release managed tabs.

Package from the repository root with `(cd extension && zip -r ../TabPool.zip .)`.

[Privacy](PRIVACY.md) · [MIT license](LICENSE)
