# 小妆匣

一个给 Hana 界面换装扮的小匣子（App id 是 `island-atelier`）。目前自带两套皮肤：奶油海岛「微风岛」和像素田园「东篱下」，可以给聊天页、Code 页和闲聊页分别布置背景、遮罩颜色和浓淡。

不是官方市场里的东西，是自己天天在用的那一套，顺手开源出来。

## 界面预览

| 东篱下 · 设置页 | 微风岛 · 设置页 |
|---|---|
| ![东篱下设置页](https://raw.githubusercontent.com/moononnn/hanako-xiaozhuangxia/main/docs/screenshots/settings-dongli.png) | ![微风岛设置页](https://raw.githubusercontent.com/moononnn/hanako-xiaozhuangxia/main/docs/screenshots/settings-dongsen.png) |

![东篱下 · 聊天页](https://raw.githubusercontent.com/moononnn/hanako-xiaozhuangxia/main/docs/screenshots/chat-dongli.png)

## 它做什么

- **皮肤层**：往 Hana 的 renderer 里装 `themes/dongsen.css`（微风岛）和 `themes/dongli.css`（东篱下），并把主题注册进 Hana 的外观设置。
- **边框层**：`themes/island-frame.css` 加 `modules/island-frame.js`，头像花环、输入框花饰、天气装饰（雨雪粒子与素材切换）和按页气泡样式都在这一层。
- **自愈**：Hana 每次升级会整个换掉 renderer 目录，皮肤跟着没了。App 启动后立刻自检一次、4 秒后再复查，并盯着 `desktop-target.json`，发现丢了就派执行器装回来。
- **小妆匣页面**：一页设置面板，选遮罩颜色、浓淡、壁纸图库，开关头像花环、输入框花饰、天气装饰和按页气泡样式。
- **聊天页、Code 页和闲聊页分开配**：壁纸、遮罩色、浓淡各存各的，图库共用；天气可跟随拾光记或茶话会联动。

## 怎么装

到 [Releases](https://github.com/moononnn/hanako-xiaozhuangxia/releases) 下载最新发布包 `app-island-atelier-<版本>.zip`，在 Hana 的「设置 → 应用」里安装；也可以解压到：

```
<HANA_HOME>/apps/island-atelier
```

官方 zip 里没有外层文件夹，手动解压前先建好 `island-atelier` 这个文件夹，装好后应能看到 `apps\island-atelier\manifest.json`。然后在 Hana 的 App 管理器里重新加载，重启 Hana 让皮肤真正进 renderer。

Windows 上 `<HANA_HOME>` 一般是 `C:\Users\<你>\.hanako`。

## 怎么用

打开侧栏的「小妆匣」。左边预览，右边设置：

- 页面切换在右上，聊天、Code 和闲聊页分别调
- 图库里有内置的多张背景，也可以收藏自己的图
- 花饰开关（头像花环、输入框花饰），气泡样式可按聊天页 / Code 页 / 闲聊页单独开关，天气装饰可选跟随天气 / 雨天 / 下雪 / 关掉

改完点「应用」。壁纸和颜色会存进 App 自己的数据目录，私人图片只写数据目录，不进安装素材。

源码仓库里还可以命令行装回（不经过 App 界面，发布 zip 不带这些开发工具）：

```
装回小妆匣主题.cmd
```

或者 `node tools/install.mjs`。

## 注意

- 它会**写 Hana 的安装目录**：renderer 的 `themes/`、`modules/`，以及改 `index.html` 和设置项里的主题注册。这是它能生效的前提，不是副作用。
- 只在 **Windows + 桌面端** 验过。移动端和别的平台没试。
- Hana 升级后如果自检没跑起来，用上面那个 `.cmd` 手动装回。
- CSS 会每 10 秒从本机接口热更新；**JS 是启动时加载的，改了要重开 Hana**。
- 素材里的花、叶、铃铛、木牌都是生图出来的 PNG，别指望它们能无限拉伸。

## 目录

发布 zip 只含运行时文件（`manifest.json`、`index.js`、`lib/`、`routes/`、`ui/`、`assets/`、`README.md`、`LICENSE`）。下面是源码仓库的完整布局：

```
assets/skin/       皮肤源文件：island-frame.css、island-frame.js、所有 PNG 素材
assets/exec/       装回执行器（独立进程，负责真正写 renderer）
ui/                小妆匣页面：设置面板、壁纸图库、入口图标
docs/screenshots/  README 与市场投稿用的界面截图
lib/               App 后端：路径探测、执行器调用、偏好读写
routes/            本机接口：css 热更新、设置、壁纸、诊断
skin/              旧命令行路线的产物（tools/build.mjs 生成）
tools/             安装器、素材预处理、构建脚本
tests/             Node 内置测试
```

`DESIGN.md` 是这个项目的做法笔记：为什么这么分层、踩过哪些坑、类名怎么拿。`TESTING.md` 和 `PENDING_CHANGES.md` 是改动和验证流水账。

## 许可

MIT License，详见 [LICENSE](LICENSE)。
