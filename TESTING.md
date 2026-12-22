# 局部验证记录

浏览器校验脚本（`island-composer-check/`）是开发期放在本机临时目录的工具，不随仓库分发；下面命令里的相对路径要按本地实际位置替换。所有记录都是当时的功能相关检查项，不等于全应用回归，也不替代真机最终视觉验收。

## 主题守卫与皮肤启停（2026-11-17）

背景：他人实机反馈三件——皮肤关不掉、重装后自己回来、花瓣开关无效、部分注入不跟主题（切到 Code 页才暂时消失）。静态核对定位到：边框层只在 CSS 上限定 `[data-theme="dongsen"]`，JavaScript 侧的花瓣容器、窗口按钮行内 `!important`、页面标记都没有主题判断；花瓣在 Code 页是由 `inCodePage()` 主动 `display:none` 藏起来的，与主题无关；花瓣数量靠 App 服务端 `/api/css` 推送，通道断了就只剩默认值。

改动：`assets/skin/island-frame.js` 加 `isTarget()` 与 `data-theme` 监听，非目标主题不拉样式、不塞花瓣、不改按钮并逐项还原；安装器新增 `settings`（开关落盘为 `themes/island-settings.css`）与 `remove`（撤掉 renderer 文件、index.html 引用、三处注册表条目、本地化名字）；`lib/skin-state.mjs` 记停用状态，自检见到停用不再装回；`routes/api.js` 增加 `/api/skin` 启停接口，保存设置时同步落盘；小妆匣页面加“微风岛皮肤”一行。

```powershell
node --check assets/skin/island-frame.js
node --check assets/exec/island-install.mjs
node --test tests/health-privacy.test.mjs tests/install-assets.test.mjs tests/preferences.test.mjs
node --test tests/runtime-cleanup.test.cjs
```

结果：Node 定向测试 43 项全过（install-assets 新增两项：开关落盘 6/0 与头像/花藤开关、停用搬运往返；其余 41 项不变）。隔离 fixture 覆盖：停用后 `check.ok=false`、index.html 无残留引用、三处注册表与 `zh.json` 不含 `dongsen`、其他主题 `light` 保留、`user/preferences.json` 不被碰；停用时 `settings` 返回 `written:false` 不重新造文件；再 `install` 回到 `ok:true`。

真实环境只做了可回滚往返：先停用（`result.after.ok=false`、三处 registry 均 `removed`、`skin-state.json` 写 `enabled:false`），再启用（`after.ok=true`、三处 `added`），`GET /api/skin` 复查 `enabled=true`、`skin.ok=true`。安装副本 `island-frame.js` 与源码 SHA-256 一致，`island-settings.css` 按现存设置生成（petals 关 → `--island-petals-count:0`），index.html 引用顺序为 themeSheet → frame.css → settings.css。

未验：真实主窗口里换主题后注入是否立刻消失（需人工切主题观察）；花瓣开启后的实际飘落效果；他人电脑上的原故障是否能被这一版覆盖；朋友安装包未重打。不宣称全应用回归或对外可用。

## Windows朋友安装包候选0.3.1（2026-11-12）

新装基线：原v0.3.0 Release ZIP SHA-256 6BB0033FE6471ABEF61F802379F650D942F6EA9806C8E7C956F9BA5B40AD69D3。空白模拟Hana目录首次install返回after.ok=true，但实际引用的29张图里漏15张（发送/停止/插话、小挂饰、字标和铃铛等）。ATELIER_INSTALL_BASELINE=1运行install-assets.test.mjs实测基线。该环境变量仅用于保存旧行为基线，修后不再设置。

修正：执行器枚举assets/skin内常规图片文件复制，当前56张；status返回missingImages并计入ok，缺图后可触发自愈。只读素材源，不读取私人图库，不自动改变主题选择。

```powershell
node --check assets/exec/island-install.mjs
node --test tests/install-assets.test.mjs tests/preferences.test.mjs tests/runtime-cleanup.test.cjs tests/health-privacy.test.mjs
```

源目录41项通过：3项新增隔离安装（全图片及引用字节一致、删图后检测/修复、重复安装不重复注入且模拟个人主题选择不变），加原32项偏好与运行时，再加6项隐私/权限检查。后6项包括实际动态导入隔离App内runInstaller，显式启用Node权限后授权内安装成功、指向授权根外的模拟renderer被ERR_ACCESS_DENIED拒绝且入口不变；以及宿主桥独立锚定服务来源、错误合法回环请求/外部XHR先到也无法占位、端口/令牌轮换、宿主连接缺失/无效时不发请求、健康报告不读界面采样、后端丢弃旧私密采样字段。隔离目录包含空themes/modules、三处模拟主题注册、页面入口与模拟语言包，安装仅指向这份临时目录，不在本人Hana上试写；这不是完整真实Hana的新机器实测。

打包仅取manifest.json/index.js/lib/routes/assets/ui/INSTALL.md，共89文件；不含tests、旧tools/skin、README、私人数据、.git或开发环境。5张新图库WebP编号与SHA-256相符，素材均随包。ZIP解包与暂存清单逐文件哈希相等；复制该相同运行树，仅注入4份测试后再次41项通过，6份实际副本入口/后端/执行器/皮肤脚本语法通过。测试未被放进最终ZIP。

候选安装包SHA-256 7961426389DD3ECE09C0C7840368BDCF5831E6A9D9FE531197BBBAE62FA2579E。初审B552候选有界面文字采样和未显式启用Node权限的问题；89E2候选复核又发现先到的其他本机端口可能抢占服务来源，两者均未交付。最终直接通过宿主桥getServerPort/getServerToken读取当前连接，彻底移除fetch/XHR包装及14500默认端口，每次请求前刷新，未就绪不发请求；当前Hana原生App/ChatTranscript/quick-chat及字体引导的同名宿主桥调用已只读核对。最终7961实物重新完成逐文件核对与同字节副本41项，不沿用旧包测试结论。INSTALL.md已补充本机健康状态记录、直接宿主桥认证、权限模型不是完整隔离的边界，并说明需要Windows Hana、安装权限、修改主题文件/入口/注册、首次重启并手动选择微风岛主题，以及卸载App不自动撤回宿主补丁。尚未验真实朋友电脑或跨宿主版本，不承诺绝对即装即用。本次仅本地交付，不上传或改已有Release；不重载/重启本机Hana。

独立只读复核确认：界面采样移除、显式Node权限和宿主桥来源锚定三项已闭环，说明与实物一致；审查伙伴未重复运行主执行者的机械测试或哈希检查。非阻断建议：完整URL形式的宿主桥返回值未专项验证，分支对`:0`缺少显式拒绝（隐式80/443属于合法URL端口）；本次机械验证覆盖Windows常规数值端口路径，不将完整URL扩展形式宣称为实机已支持。

## 通知横幅纸签（2026-11-12）

仅改assets/skin/island-frame.css通知横幅分组。输入：已确认前缀_plugin-banner-strip_及其name/text/button/close子元素；修前截图与900px隔离基线均有绿黄渐变竖条。预期：去掉渐变，奶油纸底与浅草细边，保留贴输入框的底边留空、按钮/关闭行为，其他分组不变。

```powershell
node 'island-composer-check\test-banner-style.mjs' --baseline # 修前执行，原样式基线
node 'island-composer-check\test-banner-style.mjs'
```

修前基线1项通过；修后900px及真实390px各7项，共14项通过：伪元素不生成、背景无渐变且色值正确、1px浅草边和0底边、无阴影、按钮配色、隔离按钮点击处理器、无横向溢出。仅用隔离fixture验证CSS与模拟事件，没有在正式提醒上点击「知道了」或关闭，也不把它说成真实投递业务验收。正式GET api/css已确认返回新规则，可由既有轮询热更新，不重载App、不重启Hana；最终屏幕效果由本人确认。未运行无关业务全量测试，未改版本/README/manifest说明。

## 聊天/Code独立背景（2026-11-12）

原基线：只有opacities按页保存，color/wallpaper各只有一个值；UI虽可切页，但选图和颜色始终修改共用值。现保留旧字段代表聊天页，增加codeColor/codeWallpaper；旧共用配置只读展开到Code，不写盘迁移，旧窗口缺Code字段的请求保留已存Code设置。图库共用，不复制私人文件。

沿用下节命令，本轮24项Node逻辑+54项浏览器检查通过（1180px正常29项、390px失败25项）。新增覆盖：旧文件只读迁移、独立持久保存/重新读取、旧请求不覆盖Code、坏Code字段不落盘、仅Code使用的旧图名字；页面切换保留各自选图/颜色/状态、双页不同草稿保存503后保留、两页一起应用、仅恢复Code原图不动聊天、撤销恢复双方各自已存布置。将真实路由返回CSS放入隔离iframe，实际getComputedStyle验证两种页面标记下的画布和侧栏各只引用自己的图片与颜色。原图库去重、收藏失败重试、浓淡与花饰检查仍通过。

正式App已reload，实际服务页面可用，五张内置图和共9张鉴权Blob图片加载正常；只读核验前后正式设置完全一致。没有代本人在主窗口应用不同图片；该最终视觉由本人选择验收。没有新增权限、版本更新、README/简介修改或上传。改前源码专项备份校验成功。

## 背景图库与收藏（2026-11-12）

功能范围：原图+5张内置新图，收藏自己的PNG/JPEG/WebP、内容去重、旧上传兼容、点图预览、应用/恢复/撤销；不做删除。新增GET/POST api/wallpapers，api/wallpaper接受已知图库编号；仅自选图写App dataDir，内置图来自ui/assets/wallpapers/catalog.json及同编号WebP，不把私人图放进安装素材。

```powershell
node --check lib/preferences.mjs
node --check routes/api.js
node --test tests/preferences.test.mjs
node 'island-composer-check\test-atelier-page.mjs'
```

- 18项Node检查通过：含收藏不动设置、跨实例取回、去重保留原名字、旧上传缺旁注/坏旁注保留、恢复后再选、内置引用规范化、未知编号/路径/坏图拒绝，及原有设置并发/损坏保护。
- 42项浏览器检查通过：1180px正常23项、真实390px失败19项；包含内置图正式应用到隔离后端、生成主窗口CSS引用、恢复原图后可再选、收藏持久化但未应用不换背景、重复图不增条目、收藏失败保留图片原地重试、应用503保留预览与按钮、图片解码/布局检查。使用独立临时dataDir和真实路由模块，不对本人正式设置试写；屏幕图中的黑色测试图仅在临时数据目录。
- 正式App已reload。工作台verify-atelier-live.mjs经真实Hana服务只读打开页面：5张内置图均可用，9张内联图片使用鉴权Blob URL，设置前后完全一致；已核实际服务页面截图。没有替本人试应用新壁纸，实际主窗口的图库切图仍由本人验收；不能把隔离后端的应用测试说成本人主窗口已自动切换。
- 5张内置资源实际可解码、1600×900、约65–211KB，编号为各自WebP的SHA-256；原生图文件保留。资产转换只用已有开发工具，不为App新增Sharp或其他运行时依赖。
- 本轮只跑上述相关范围，不全量回归、不改manifest/简介/README、不上传。源码改前6份专项备份并校验，App目录无Git，不初始化新仓。

## 浅草在主窗口无效果：背景层修正（2026-11-12）

正式设置已保存浅草#E4EFDA、两页0.85，旧CSS生成也含相同颜色，故未清空/重选/改写配置。宿主实际CSS的画布具有自身底色及isolation:isolate；测试补入这一结构，原html背景层会被底色遮住。新绘制层改到data-chalkboard-root内部；无画布的独立窗口才回退html背景层。侧栏单独的奶油遮罩同样改为跟随颜色/图片。

```powershell
node 'island-composer-check\test-background-host.mjs'
node --test tests/preferences.test.mjs
```

保留修前模块作为基线，与当前模块在相同有底色/隔离画布中比较截图中心像素：修前[245,237,220]，修后浅草chat0.85=[232,241,223]、code0.15=[251,252,249]，与叠白计算误差≤1。12项定向Node测试通过。正式App已reload，CSS新选择器/浅草/侧栏均就绪，正式设置修订号与修前一致。

**边界：**这是按已查明宿主样式重建的遮挡场景；不是直接读取运行中主窗口的像素/计算样式，不将重建基线当作当前主窗口根因的完整实测。后续本人确认“换了换了”，主窗口遮罩恢复显示。本轮只改CSS生成及对应测试，不重跑无关全量，不改数据、版本或受保护文案。

## 设置页功能改版（2026-11-12）

在 App 根目录用 PowerShell 7 运行：

```powershell
node --check lib/preferences.mjs
node --check routes/api.js
node --test tests/preferences.test.mjs
```

12 项 Node 定向测试通过：独立浓淡/默认开关、参数拒绝、未初始化不落盘、原子保存与新实例取回、并发409、坏配置不回写、图片数据目录/恢复不删旧图、图片格式尺寸/路径限制、既有图片引用、旧遮罩迁移、UI素材鉴权/Blob清理与返回缓存、CSS范围/页型/减少动画。页面提取内联脚本语法检查通过。

隔离浏览器流程可在工作台执行：

```powershell
node 'island-composer-check\test-atelier-page.mjs'
```

该脚本使用真实路由模块、独立临时 dataDir 和 Edge 无头浏览器，依赖相邻的 atelier-mobile-cdp.mjs；不会对正式配置/私人图片试写。26 项断言通过：1180px正常场景15项，真实390px失败重试场景11项。覆盖切页浓淡互不覆盖、六色与自选、三类花饰、Code不飘、图片处理/保存/读取/恢复预览/撤销、坏图保留原图、保存503保留草稿并原地重试、素材加载及无横向溢出。390px用DevTools明确设置视口并断言innerWidth，不能仅凭 --window-size 截窄图；已核桌面/窄屏最终截图。另核对根背景附加层确实绘制在旧背景上方。

正式 App 经管理器 reload 后，设置与CSS接口200、鉴权原壁纸200且为有效JPEG；非法保存返回400，前后设置完全一致。实际服务复现裸相对资源403，已将全部页面素材改走统一鉴权fetch再生成Blob URL；本地浏览器加入相同鉴权限制后26项复验通过。另用实际Hana服务只读打开最终页面并核图：页面初始化成功、3张内联图片均为鉴权Blob、正式设置前后完全一致；不修改本人主窗口，也不说成主窗口已验收。本轮未给正式设置试写新值。官方静态校验0错误、1项通用动态依赖未证明警告；不以静态校验代替实际窗口验收。

**边界：**38项是本次功能相关检查，不是全应用回归。主窗口最终花饰/背景显示、花瓣开启的CPU/流畅度仍待本人实际验收。前一轮运行时整理需正常重开Hana才加载；若当前窗口仍用旧的Code DOM判断，花瓣可能被缓存Code页误隐藏，正常重开后用已同步的新JS复验。本轮未主动重启Hana。新页面、持久设置及新CSS生成不需要再次安装或新增权限。

**留档：**App目录没有Git，本轮改前对6份有关源码做时间戳备份并校验哈希；新增模块/测试及页面改动由当前源目录和变更账本追踪。旧素材、私人图片和备份不删除；版本、README、简介及入口卡片说明不改，不上传。

## 运行时整理（2026-11-12）

在应用根目录用 PowerShell 7 运行：

```powershell
node --check assets/skin/island-frame.js
node --check assets/exec/island-install.mjs
node --test tests/runtime-cleanup.test.cjs
```

本轮上述语法检查及 8 项 Node 内置测试通过，覆盖：

- 隐藏窗口不再执行花瓣和木珠按钮的 DOM / 样式读取。
- 缓存中的 Code DOM 不覆盖实际激活页标记。
- 手动拉取与 focus 使用已有认证服务端通道，不再读取被 CSP 拦住的本地 CSS。
- 保留的图片变量均有当前皮肤消费方。
- 安装器直接复制运行时，无旧的本机路径替换。
- 诊断带时间与等级、不生成前台提示、仅保留最近 20 条，并通过既有探针上报。

另保留了整理前脚本备份；前后对照复现了隐藏窗口仍读样式/DOM、缓存 Code 页导致花瓣页型判断错误的基线。回归测试文件不捆绑一整份过期运行时。

## 本轮相关浏览器检查

复用工作台 island-composer-check 中的现有本地场景，使用 Edge 无头模式执行，不操控真实桌面：

| 场景 | 结果 |
| --- | --- |
| check：启动、页签切换、输入框重建 | 5/5 |
| controls：两页发送/停止/禁用、花饰、工具按钮、长高与窄框 | 24/24 |
| personality-save：保存按钮颜色、圆角、状态文字、禁用色 | 6/6 |
| panel-material：木牌全宽材质、花饰比例、尺寸及图像加载 | 6/6 |

合计 8 项 Node 测试 + 41 项相关浏览器检查通过，不是全应用回归，也不代替真实窗口最终视觉验收。未测试云发布、全新安装或主题注册迁移。

## 同步与生效边界

通过小妆匣既有安装入口同步，确认安装状态正常，运行时 JS / CSS 源码与 renderer 副本 SHA-256 一致，热更新接口 CSS 内容一致。

CSS 可由当前窗口热更新。运行时 JS 在启动时加载，后台跳过、拉取路径整理和页面判断修正需下次正常打开 Hana 生效；本轮未主动重启，也未声称当前进程已经执行新版 JS。

## 保留内容

不删除素材、历史备份、旧生成工具、配置数据；不改 manifest 版本或简介，不改 README，不上传。当前 App 目录不属于 Git 仓库，本轮使用校验过的专项备份留存改动前状态。
