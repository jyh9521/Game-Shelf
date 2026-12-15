# GameShelf / 游戏收藏架

个人游戏收藏管理 Web 应用，支持 Docker 自托管，优先面向 Unraid。电脑和手机访问同一服务器，数据保存在服务器本地 SQLite 中。

## 当前状态

当前版本与部署模板为 **0.1.15**，向个人博客的游戏档案靠拢：每款作品的游玩时间线（开始 / 通关 / 搁置 / AFK 与心得）、游玩历程页、0–10 分两位小数评分、愿望单、购入价格与花费统计、批量整理、CSV 导出、从博客 Markdown 档案批量导入，以及 HowLongToBeat 参考时长。备份升级为 v6。从 0.1.14 升级、镜像信息与回退方式见 [0.1.15 发布说明](docs/releases/0.1.15.md)。

发表预览新增收藏总览、自定义合集与「下一款玩什么」。Steam 已验证账号支持导入历史、失败批次重新预览、删除忽略及来源时长确认更新。12 月 15 日的操作顺序和下旬 RC1 目标见[发表演示](docs/DEMO.md)与[开发进度](docs/PROGRESS.md)。

已实现管理员初始化与登录、作品增删改、多平台拥有记录、单份发行版本编辑、载体 / 获取方式 / 访问状态筛选、排序分页、状态评分与备注、标题别名搜索，以及 JSON 备份预览与空库恢复。

已发布的 0.1.6 包含**原作 / 重制 / 复刻关系**：双向展示、搜索库内原作、编辑 / 解除关系和判定历史；作品与评分保持独立。JSON 导出为 **v2**，仍兼容 v1 备份，详见[作品关系与备份 v2](docs/GAME_RELATIONS.md)。

0.1.7 新增**外部游戏资料、封面查找与字段历史**：通过 Docker 变量单独启用 IGDB、RAWG、TheGamesDB、ScreenScraper；SteamGridDB 只提供封面。导出升级为 **v3**，兼容 v1/v2。配置和操作见[外部资料源](docs/METADATA.md)。

0.1.8 修复 SteamGridDB 官方图片被过滤的问题，并支持编辑平台名称和代号、删除未使用的平台。已有拥有记录保留，不增加数据库迁移。

0.1.9 将 SteamGridDB 的竖版封面改为按页加载，每页最多 12 张。确认选图后收起面板，重新展开仍在原页。数据库与外部服务变量不变。

保留 0.1.5 的类型、未分类、拥有版本年份与未知年份筛选，组合条件绑定同一份拥有记录，候选随编辑刷新。详见[中间报告演示流程](docs/DEMO.md)与[开发进度](docs/PROGRESS.md)。

生产构建、HTTP 接口、桌面 / 手机浏览器和 Docker Desktop Linux/amd64 容器已有验证记录；容器重建后的持久化与 UID/GID 99:100 写库已验证。**真实 Unraid 设备仍待验收。**

封面上传、其他平台账号连接、后台同步、自定义标签与定时备份仍在后续范围。需求范围见[修订版需求书](GameShelf_开发要求书_修订版.md)。

0.1.10 新增两项可选功能：[Steam 游戏库只读预览](docs/STEAM_PREVIEW.md)（不绑定或导入），以及 [Gemini 游戏简介翻译](docs/GEMINI_TRANSLATION.md)（先预览，采用并保存后才修改简介）。分别通过 `STEAM_WEB_API_KEY` 和 `GEMINI_API_KEY` 启用。

0.1.11 在 Steam 预览中新增**本地库候选对照**：按本人标题 / 原名 / 本地化标题寻找待确认候选，展示同名歧义，支持搜索、状态筛选与打开详情；不按名称自动合并或导入。同步将 Next.js 固定升级为 16.4.6。

0.1.12 新增 [Steam 账号验证与确认导入](docs/STEAM_IMPORT.md)：通过官方登录验证账号，选择新建或本人已有作品，按账号 / AppID 防止重复导入；不覆盖个人字段。备份升级 v4；添加连接需要的 `APP_URL` 配置，原只读预览保留。

## 下载 / 部署

公开镜像：[jyh9521/gameshelf](https://hub.docker.com/r/jyh9521/gameshelf)，固定版本 `jyh9521/gameshelf:0.1.15`，平台 **linux/amd64**。没有 GitHub Release 安装包。

### Docker Compose

下载或克隆仓库后，在包含 `compose.yaml` 的目录运行：

```sh
docker compose pull
docker compose up -d --no-build --wait
```

访问 `http://服务器IP:3000`。默认将宿主 `./.data/docker` 挂载到容器 `/data`；首次设置管理员时读取该数据目录的 `setup-token` 文件。也可自行配置至少 24 字符的 `SETUP_TOKEN`，不使用公开默认密码。

| 变量 | 默认值 | 用途 |
| --- | --- | --- |
| `GAMESHELF_PORT` | `3000` | 宿主端口，冲突时选择其他空闲端口 |
| `GAMESHELF_DATA_DIR` | `./.data/docker` | 持久化数据目录 |
| `PUID` / `PGID` | `1000` / `1000` | 应用运行身份 |
| `APP_URL` | 空 | 反向代理后的完整访问地址 |
| `SECURE_COOKIE` | `false` | HTTPS 代理时设置为 `true` |

配置见 [compose.yaml](compose.yaml) 和[外部资料变量](docs/METADATA.md)。本地源码构建可以用 `GAMESHELF_IMAGE` 设置独立标签，避免覆盖已发布的固定版本。

SQLite 应放在服务器本地文件系统，不直接使用 SMB / NFS / WebDAV 挂载。0.1.4 入口降权前只修正应用自有验证码、SQLite 主库和 sidecar 的属主及 600 权限，不递归调整其他内容、不重置数据库；删除容器时保留宿主数据目录。

### Unraid

使用 [unraid/gameshelf.xml](unraid/gameshelf.xml) 模板，镜像地址为 `jyh9521/gameshelf:0.1.15`。从旧容器升级时保留原挂载、端口、运行 UID/GID、代理设置和已配置的 API 变量。

默认映射 `/mnt/user/appdata/gameshelf` → `/data`，UID/GID 为 `99:100`；按实际存储池与端口调整。首次初始化凭据位于 `/mnt/user/appdata/gameshelf/setup-token`。模板未声称已收录 Unraid 应用商店，实机验收仍待完成。

0.1.4 启动权限修复和既有库升级说明见[0.1.4 发布记录](docs/releases/0.1.4.md)。真实 NAS 验收仍需单独记录。

## 备份与恢复

“备份与恢复”页面可导出 JSON。当前源码导出 v5，包含自定义合集、成员、Steam 忽略规则和稳定关联，以及原有的作品、个人资料、拥有记录和字段历史。v1 至 v4 均支持空库恢复。封面保存 URL。Steam 认证、会话、服务密钥与实例操作日志不进入备份，恢复后需要重新验证 Steam 账号。0.1.12 及更早镜像导出 v4 或更低版本，回退需使用升级前匹配的数据库与配置快照。

恢复只允许空库：先预览，再确认导入；格式、版本、引用与重复身份校验通过后事务写入，失败不写入。当前上传上限为 10 MiB，没有自动合并或覆盖已有库的模式。

数据库文件备份应使用 SQLite 一致性备份接口，或停止应用写入后再复制。升级前保留旧镜像、匹配的数据库和配置；仅降级镜像不会撤销数据库迁移。

## 本地开发与测试

需要 Node.js 24 LTS 和 npm：

```powershell
npm ci
node scripts/init-local.mjs
npm run db:generate
npm run db:migrate
npm run dev
```

访问 `http://127.0.0.1:3000`，初始化凭据位于本机 `.env` 的 `SETUP_TOKEN`；不提交 `.env`。生产模式使用 `npm run build` 和 `npm start`。

发表排练可运行 **`npm run demo`**，或在 Windows 双击 [启动发表演示.cmd](启动发表演示.cmd)。命令自动迁移独立的演示数据库，并准备四款带本地封面的作品。打开[完整演示库](http://127.0.0.1:3001)，登录资料在 `.data/demo-3001/login.json`。也可直接打开[免登录挑选器](http://127.0.0.1:3001/demo)。使用源码生产构建排练前先运行 `npm run build`。

```sh
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
docker compose config --quiet
npm run test:weekly
npm run test:relations
npm run test:metadata
npm run test:cover-platforms
npm run test:cover-pagination
npm run test:steam-preview
npm run test:steam-matching
npm run test:steam-import
npm run test:presentation
npm run test:release
```

测试目录结构见 [tests/README.md](tests/README.md)。推送到 main 时 GitHub Actions 会运行类型检查、lint、格式检查、单元测试和生产构建。

`npm run test:weekly` 自建独立数据库、随机端口和测试凭据，验证本周筛选、桌面 / 手机、分页、编辑刷新、双账号隔离以及 JSON 往返恢复；结束后关闭测试服务器。Windows 默认使用已安装的 Edge，输出目录由 `QA_ARTIFACTS` 给出，含截图和虚构演示备份。

`npm run test:relations` 从隔离的旧 schema 和会话开始，检查加法迁移、关系增改解除与历史、双账号隔离、旧 v1 导入、当前备份往返、非法文件无写入，以及桌面 / 390px 手机实际操作；不访问个人 `.data`。

`npm run test:metadata` 用合成供应商响应验证五个服务、游戏资料和封面确认、字段历史与解除锁定、备份 v1/v2/v3、两账号隔离及桌面 / 手机。不会调用真实供应商或使用个人凭据。

`npm run test:cover-platforms` 在隔离库上检查 SteamGridDB 官方 CDN 形状、桌面 / 手机选图、平台编辑删除和备份往返。`npm run test:release` 是 0.1.15 的 Docker 验收：用已发布的 0.1.14 镜像建库，升级到候选镜像后检查数据、会话、评分换算、v6 备份、游玩历程、愿望单、CSV 与博客导入接口，再用升级前快照回退到 0.1.14。旧版本的发布脚本保留在 `tests/release/`。发表预览的本地验收使用 `npm run test:presentation`。

`npm run test:cover-pagination` 在隔离库和模拟 SteamGridDB 上验证翻页、空页后继续、选择后收起及末页封面保存（需要先构建应用）。

`npm run test:steam-preview` 在隔离库与合成 Steam 响应上验证权限、可见清单、异常和桌面 / 手机操作，并比较预览前后的 JSON 数据。

`npm run test:steam-matching` 在 Steam 预览测试上增加标题别名、同名多候选、跨页、权限隔离、旧档案、桌面 / 手机搜索筛选和详情跳转，验证对照不写库。

`npm run test:steam-import` 验证身份 / 会话 / 重放、确认导入、重复与并发、个人字段保护、跨页选择、桌面 / 手机以及当前格式的空库恢复，使用独立数据库与合成 Steam 响应。

`npm run test:presentation` 在生产构建上验证 0.1.12 数据迁移、总览统计、合集权限与筛选、真实库和免登录模式挑选、失败重试、时长下降确认、忽略与 v5 备份往返。桌面与手机截图保存在输出的 `QA_ARTIFACTS` 目录。

`tests/api-integration.mjs` 与 `tests/ui-smoke.mjs` 需要独立空测试库和端口 3100，包含创建、删除与恢复测试数据的操作，不用于个人实例。UI 测试使用已安装 Chrome；截图和测试备份写入忽略提交的 `engineering/`。万条数据基准只代表测试主机与样本，不等同于 Unraid 性能。

## 文档与工程约定

- [原始需求书](GameShelf_开发要求书.md) / [修订版需求书](GameShelf_开发要求书_修订版.md)
- [中间报告演示流程](docs/DEMO.md) / [开发进度](docs/PROGRESS.md) / [工程需求](docs/requirements.md)
- 使用锁文件与版本化 Prisma migrations；部署执行 `migrate deploy`。
- 每次开发改动验证通过后，先推送 GitHub 源码，再发布新版本 Docker 镜像；保留已发布的固定标签，按摘要拉取验证后更新 `latest`。
- 不存放游戏本体或原始资产，测试使用人为 QA 记录。
- 元数据查找和游戏平台账号同步是独立功能；源码支持资料查找，不代表已连接外部账号。
