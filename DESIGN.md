# 小妆匣 · 设计理念与制作约定

微风岛主题小妆匣（App id：`island-atelier`）的皮肤层怎么做、为什么这么做。
新开窗口或继续做这个项目时，先读这一份，别再从零踩坑。

## 一、素材来源：生图优先，SVG 只做几何

- 花、叶子、铃铛、木牌、藤条、花环这类**插画元素，一律用生图工具**（`media_generate-image`）生成，不手搓 SVG。
- 理由：手搓的 SVG 花瓣和叶子一眼就是程序味。作者的原话是"实在有点丑"。生图出的手绘质感、笔触、配色层次才对得上微风岛。
- SVG 只在两种情况下用：纯几何元素（分隔线、进度条、简单箭头图标），或者生图之前的临时占位预览。
- 生图提示词要点：
  - 配色固定这套：奶油 `#FFFBF0`、草绿 `#5E9E5C`、浅叶 `#A8C98F`、樱粉 `#F3B9CB`、木色 `#C9B291`、铃黄 `#E7B14B`
  - 风格词：`flat pastel`、`soft clean brown outlines`、`cozy storybook style`、`isolated on a fully transparent background`
  - 头像框要写明 `large empty circular hole in the center`（中心镂空），不然盖不住头像
  - 横条素材（藤条、花环）用 `21:9`，小徽章用 `1:1`，分辨率 `2K`
- 生图完必查透明底：角落和中心都要是透明，中心不透明就抠（`tools/prep-asset.mjs` 会从四边漫水填，白色雏菊这种被描边包着的不会被误伤）。

## 二、两套面孔：聊天页花哨，Code 页克制

## 二之二、v3 架构（2026-11-08 重做，照酒馆那套系统级做法）

以前是「逐元素贴素材」——改一个点看一眼再改下一个，越改越碎。
现在按五层写，每层职责单一，**改配色只改配色层，不碰装饰**。

0. **配色层**：`assets/skin/island-frame.css` 顶部的 `--island-*` token 表（纸/木/墨/植物/圆角/阴影）。
   同时把宿主的主题变量也一次定全（`--paper-texture-surface`、`--row-bg`、`--card-border-color`、
   `--radius-chat-card`、`--studio-banner-*`、`--chalkboard-titlebar-*`、`--casual-agent-bg` 等）。
   宿主在 ChatTranscript / CardShell / browser-viewer 三个 chunk 里暴露了 200+ 个变量，
   只改一部分就会出现「一半新一半旧」。
1. **表面层**：一块表面一种材质，同类表面长一样。
   侧栏=信纸（生图纸纹）、聊天区=壁纸、输入框=奶油纸卡+木边、右栏/面板=奶油玻璃、工具块=米色纸+左木线。
2. **焦点层**：少数几个大装饰——头像花环、输入框上沿花环藤、发送/停止徽章、面板标题木牌、Code 页樱花枝。
3. **动态层已移除**（2026-12-03）：原来有一层飘落樱花瓣，DOM 由 `ensurePetals()` 注入、
   动画在 CSS 的 `@keyframes island-petal-fall`，用 `--island-petals-count` 调节。
   作者一直开着卡，从没用过，整层连同开关、变量、`themes/petal.png` 引用一起拆掉，
   不再提供「关掉花瓣」这种选项（删了就没了，不是改 count 改 0）。
4. **细节层**：滚动条（只能用标准属性，见血泪版第3条）、圆角、阴影。

**素材引用一律走 JS 注入的变量**（`--island-frame-hana` 等，JS 用 `new URL('themes/x.png', location.href)` 取绝对地址），
不要在 CSS 里直接写相对 `url()` —— 样式表被 `<link>` 加载时基准是样式表目录，被 JS 注入时基准是页面，两个基准不一样。

- **聊天页**（热闹）：顶部藤条 + 中间带铃铛的花环 + 左右上角樱花角饰 + 木纹描边 + 工具钮木牌圆底 + 发送按钮生图徽章 + 头像花环 + 思考折叠块木牌。
- **Code 页**（素）：方角、像素纸皮、透明边，不要藤条、不要花环、不要角饰、不要木纹，只在左上角留一枚小叶枝，工具钮不套底色。
- 原因：Code 页本身是工作台，界面元素密度高，装饰要往后退一步；聊天页才是能撒欢的地方。

## 三、装饰的位置纪律

- **材质要分开**：木、纸、叶子、铃铛各有各的位置。同一栏里如果全是木牌，看着就像「贴了一墙木头」——把选中态换成纸标签、框换成细木条，层次立刻出来。
- **「厚」是缩放后才出现的**：素材图上看着纤细的边，缩到 28px 高时可能还有 4px。判断厚不厚要按**最终像素**算，不是按原图。嫌厚就重生图（提示词里写 slim / hairline / delicate / narrow / not chunky），不要硬拉。

- **角饰只贴上边两角**。下边两角会压到工具钮和发送钮，作者管那叫"不明所以的小圆圈"。
- **装饰画在卡片外沿**（伪元素 `position:absolute; top:-9px`），不占卡内空间，所以绝不压字。
- **尺寸按最终显示尺寸设计**：头像框 48px 是上限，再小花纹就糊成一团；角饰 18px；叶枝 26px。

## 四、技术约定（皮肤层怎么注入）

- 注入分两件：`themes/island-frame.css`（样式表）+ `modules/island-frame.js`（运行时，负责设 CSS 变量和拉取更新）。
- **类名是 CSS Module 哈希**（`_input-wrapper_6dd2d`），每版都变，但前缀稳定 → 一律用 `[class*="_前缀_"]` 匹配。
  - **类名必须从运行时拿，不许从 bundle 里按关键词挑。** 挑出来的十有八九是别的组件的（挑过 `_sessionFilesPanel_` / `_categoryTab_` / `_sessionFilesSearch_`，三个全错）。
  - 拿真名的办法：皮肤脚本里放一个 **DOM 探针**（每 15 秒把页面上真实的类名、坐标、文字发回本机接口），见 `assets/skin/island-frame.js` 的 `collectDom()`。
  - 已知真名对照：
    - `_tbTitle_` 面板标题（「后台任务」「文件」共用一个类名）
    - `_sessionFilesPanel_` 文件面板；`_workspaceCardSurface_` 包裹它；`_tab_`/`_tabs_` 它的标签页；`_input_` 它里面的搜索框
    - `_agentActivityHeader_`/`_agentActivityRow_` 后台任务的分组头
    - `_cwdPanel_`/`_cwdBtn_`/`_selectorTrigger_` 仓库与工作树那排控件
    - `_sessionItem_`/`_sessionItemActive_` 左栏会话条目；`_sessionSectionTitle_` 分组标题；`_sessionSearchBox_` 搜索框
    - `_fpSidebarHost_` 侧栏；`_fpPrimaryAgentWordmarkButton_` 字标；`_chalkboardPageDotPill_` 页面切换选中态；`_fpUserBar_` 底部用户条
    - `_codeWelcomeTitle_` 中央大标题；`_input-wrapper_` 聊天输入框；`_send-btn_`/`_input-actions_` 发送钮与工具钮
  - 聊天页与 Code 页的区分标志是 **`[data-card-instance-id="card:code-chat"]`**（Code 页的聊天装在这张卡片实例里，宿主只对它把圆角归零）。
    - `data-paper-pixel` 两个页面都有，不能拿它当区分标志（踩过）。
    - `_workspaceCardTabPanel_`、`_workspacePickerRow_` 都不是输入框的可靠祖先（踩过）。
- **热更新：主窗口自己拉，不要靠小妆匣页面。**
  - 小妆匣是整页应用，一打开就没法跟作者说话（Code 页的聊天在那儿），所以「开着小妆匣当遥控器」这条路跟使用方式打架，作废。
  - 现在是主窗口里的皮肤脚本每 4 秒 `fetch('/api/apps/island-atelier/routes/api/css')` 自己拉。
  - 认证的借法：主窗口是 `file://` 页面，直接请求会被 403。做法是**在应用代码之前包一层 `fetch`/`XMLHttpRequest`**，把应用自己请求时用的地址和认证头截下来，原样拿去问小妆匣接口（`assets/skin/island-frame.js` 顶部的 `noteAuth`）。
  - 同一个通道顺带跑 DOM 探针。
- **宿主没有热重载**：桌面端只有移动端有 `location.reload`，`<link>` 只在启动时加载。所以新 CSS 进 renderer 后要**重开 Hana**才生效。
- Hana 升级会整个换掉 renderer 目录，自愈执行器（`assets/exec/island-install.mjs`）负责把皮肤装回去；它按 `desktop-target.json` 找当前 renderer，不写死路径。
- 那个执行器在 Windows 上要注意 junction：`C:\Users\<user>\.hanako` 常是指向 `D:\HanaHome\.hanako` 的联接，Node 权限模型按真实路径算，命令行要同时给原路径和真实路径。

## 四之二、Hana 这个宿主会咬人的地方（血泪版）

这几条每一条都让我白折腾过好几轮，写在这儿是为了让下一个人别再踩：

1. **页面自己读本地文件会被 CSP 拦**。renderer 的 `connect-src` 只有 `'self'` 和 `http://127.0.0.1:*`，**没有 `file:`** → 页面里的 `fetch('themes/xxx.css')`、`XHR` 读同目录文件全被浏览器直接拒掉。
   - 我一开始误判成「Chromium 缓存旧文件」，白查了好几轮缓存与时间戳。真相是 CSP。
   - 同理，`<style>` 里的相对 `url()` 是相对**文档**解析的，`<link>` 里的相对 `url()` 是相对**样式表**解析的 → 两种写法要都写上（`url("themes/x.png"), url("x.png")`）。
2. **token 每次重启/重载 app 都会重新生成**，烤进文件的地址必然过期。要么运行时拿，要么借用应用自己的请求头。
3. **`::-webkit-scrollbar` 在 Hana 里完全无效**。渲染进程启动参数有 `--enable-features=...,OverlayScrollbar,ScrollbarAnimations` → 覆盖式滚动条模式下，Chromium 根本不认这个伪元素。
   - 只能改用标准属性 `scrollbar-color` / `scrollbar-width`，**代价是只能纯色、不能上图片**（所以做不成木纹滚动条，只能木色）。
4. **标准属性一旦被设过，伪元素就永久失效**。宿主有个全局重置 `*,*:before,*:after{scrollbar-width:thin;scrollbar-color:...}`，给每个元素都设了 → 伪元素全废。
   - 要恢复得写 `scrollbar-color: auto`（**不能写 transparent**，那也算“用了这个属性”）。
5. **Chromium 的 `::-webkit-scrollbar` 不认祖先前缀**：`html[data-theme="x"] ::-webkit-scrollbar-thumb` 匹配不到，必须用通配 `*::-webkit-scrollbar-thumb`。主题限制改用**自定义属性**传递（自定义属性能继承进伪元素，实测有效）。
6. **别用半透明米色块冒充装饰**。1px 描边、40% 透明度的木纹，人眼和截图都看不出来，等于没做。要么上生图素材，要么做得很实。
7. **素材不能随便拉伸**。给搜索框用的木框原图 4:1、框子实际 9:1，拉过去框角的花直接压扁、木边宽窄不一。正确做法是**按目标比例生成**，或者用 sharp 裁/压到位。
8. **本地实验比在 Hana 里试快得多**。用 Edge 无头模式跑同一段 CSS 截图，几秒钟就能定位「是 CSS 写错了还是宿主环境特殊」：
   `msedge --headless=new --enable-features=OverlayScrollbar --screenshot=out.png --window-size=900,700 http://127.0.0.1:8791/test.html`
   （拿个 `node -e` 起个静态服务器即可；`file://` 不给，浏览器工具也不收 file://。）

## 四之三、主题色怎么流到 App 页面（2026-11-14 查实）

主界面和 App 页面吃的是**两份不同的主题文件**，少装一份，App 页面就一片白。

| 作用域 | 谁在用 | 装在哪 |
| --- | --- | --- |
| renderer 那份 | 聊天页、侧栏、Code 页、窗口本身 | `<renderer>/themes/dongsen.css`，由 index.html 的 `<link id="themeSheet">` 加载 |
| server 那份 | 所有 App 的页面（iframe） | `<server>/desktop/src/themes/` 或 `<server>/desktop/dist-renderer/themes/` |

- App 页面拿主题的路径：宿主在 iframe 地址上带 `hana-theme=<id>` 与 `hana-css=/api/apps/theme.css?theme=<id>`，
  **页面自己挂这个 link**，宿主不会代劳。
- 那个接口在服务端按 `<server>/desktop/...` 找文件，找不到就 **HTTP 200 + `/* theme not found */`**（21 字节）。
  不报错、不 404，从页面上看极像「这个 App 没做主题适配」，其实是没人给它颜色。
  2026-11-14 就是栽在这儿：安装器只往 renderer 拷，服务端那份从来没装过，
  于是所有做过主题适配的 App（DSHana、表情包、拾光记、鲜花酿）在微风岛主题下全落回默认配色。
- 所以主题 CSS 必须装两处。`island-install.mjs` 的 `serverThemeDirs()` 负责同步服务端那份，
  `status()` 的 `serverThemeOk` 缺了会让自愈重装。
- 接口返回时会先把 `[data-theme="dongsen"]` 改写成 `:root` 再发给 App，
  所以 App 页面不用自己设 data-theme 也能吃到变量。
- 排查一句话：请求 `/api/apps/theme.css?theme=dongsen` 看长度。21 字节就是没装
  （warm-paper 47604 字节，dongsen 438425 字节）。
- 返回头带 `Cache-Control: public, max-age=300`。补装之后，已经开着的 App 页面最长要等 5 分钟，重开最稳。
- 配套的另一半：**App 自己的页面也别把颜色写死**。写法是内部变量加前缀（`--iv-*`），
  值写成 `var(--bg, 兜底色)` 这种双层 fallback；直接写 `--bg: var(--bg, …)` 是自引用，CSS 会整条失效。
  小妆匣的设置页 2026-11-14 就踩了这个（`ui/index.html` 的 `:root` 写死奶油绿），已改。
- 还有一条：微风岛主题里有 `[data-theme="dongsen"] body{background-color:transparent!important}`
  （给聊天页透壁纸用的）。App 页面要是也挂了主题，会连这条一起吃进来、整页铺壁纸，
  所以要自己写一条更高权重的规则把 body 底色钉回去。

## 五、验收纪律

- **改完必须真机看**。mock 只用来定方案，不能当验收。
- `PrintWindow` 对 Hana 只能拍到窗口上部约 800px，输入框在下面拍不到 → 真机验收靠作者截图，或用生图工具出的预览图。
- 每次重启 Hana 后检查自愈是否装回（renderer 版本号会变）。
- 装完 CSS 后核对文件：`renderer/themes/island-frame.css` 的字节数与 `assets/skin/island-frame.css` 一致，且没有残留探针。

## 六、素材归档

- 生图原图落在本地媒体库，处理后的成品在 `assets/skin/`。
- 处理流程：`tools/prep-asset.mjs`（抠白底 → 裁边 → 缩放）→ 拷进 assets/skin → 执行器装回 renderer。
- 生成脚本：`tools/build-island-frame.mjs`（v2 时期的 CSS 生成器，需要 `HANA_HOME`；当前样式以 `assets/skin/island-frame.css` 手写版为准）。
- 给朋友的素材包：`_out/island-frames/`（预览图 + 两张头像框 PNG + 说明.txt）。

## 七、别再犯的低级错误

- 别凭空给没有框的地方加框。聊天页的消息本来没有气泡框，“给消息加纸卡”和“给框加元素”是两件事。
  - 2026-11-30 作者点名要“我发出去的消息”有气泡壳（参考茶话会那套），所以这条现在只管**伙伴那一侧**：助手消息仍是裸文字，没框；用户侧改成一整套生图气泡壳（`bubble-chat.png` / `bubble-code.png`，border-image 九切片，四角不拉伸）。
  - 气泡壳的边界经验：角色画在**角上**才不会被拉伸（角切片按 border-image-width 等比缩放，边切片会随气泡宽高拉伸）；中间那块必须是一层平色，fill 才不会画出接缝。
- 别拿一个页面才有的属性去套所有页面（`data-paper-pixel` 教训）。
- 别在 CSS 里堆 `!important` 当拐杖；先算权重（`html[data-theme]` + `[class*=]` 比 `[data-card-instance-id]` + `[class*=]` 重）。
- 别让装饰压在可点区域上，也别挡住输入文字。
