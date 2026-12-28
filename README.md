<div align="center">
  <img src="./public/header.png" alt="onedrive-cloudflare-index" />
  <h3><a href="https://drive.swo.moe">onedrive-cloudflare-index</a></h3>
  <p><a href="https://ovi.swo.moe/docs/getting-started">快速开始</a> · <a href="https://ovi.swo.moe/blog/whats-new">更新日志</a></p>
  <p><em>OneDrive 公开目录索引 —— Next.js 16、Video.js 10 播放器，以及 Cloudflare Workers 部署目标</em></p>

  <img src="https://img.shields.io/badge/OneDrive-2C68C3?style=flat&logo=microsoft-onedrive&logoColor=white" alt="OneDrive" />
  <img src="https://img.shields.io/badge/Next.js-black?style=flat&logo=next.js&logoColor=white" alt="Next.js" />
  <img src="https://img.shields.io/badge/Cloudflare%20Workers-black?style=flat&logo=cloudflare&logoColor=white" alt="Cloudflare Workers" />
  <img src="https://img.shields.io/badge/Vercel-black?style=flat&logo=Vercel&logoColor=white" alt="Vercel" />
  <a href="https://ovi.swo.moe"><img src="https://img.shields.io/badge/Documentation-black?style=flat&logo=data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAYAAADgdz34AAAABmJLR0QA/wD/AP+gvaeTAAABeUlEQVRIie2VwUrDQBCGZ5ZubNmS0Ba9tF6CUqTHpg+g+AhCn8R30DfpM3jRezdHoZJroaBJQ2qgsIEdD7YSsCtJVBTxP87u/t/u7M4swDcLTQNSSseyLFbERCmlPc9LCgF83z/jnE9s294vvk+AJEmesiwbe553awQEQbCXZVnY7/ebjBXa/Ju01jCbzVIA6AwGA7WN1/KT4jg+6vV6TcYYpGlKq9UKiQgAAOr1OnU6HWNKGWPQarWa8/n8GADudwIQ0UJ89QjDEKMoOiEitRm7tm37gnNuPAUiAiJa+VjNNJmIYDgcPiAiAQD4vh9tT1NG5RJdQT8PkFKak/5ZgJTyUgjxPJ1Ob4josArAeMmWZYHrulftdhvX6/X5YrEwPtFKgG63C7ApxEajga7rVvH/BZf8D/hjACJSVRpabj1su+9OgBAiiOM41VqXNtdaw3K5TIUQQT7+rjqllKec84njOAdlAEmSPCqlxqPR6O5DQA70JZ/+t+sFAb2R22dSZ7wAAAAASUVORK5CYII=" alt="Documentation" /></a>
  <a href="https://github.com/spencerwooo/onedrive-vercel-index/discussions"><img src="https://img.shields.io/github/discussions/spencerwooo/onedrive-vercel-index?color=CF2B5B&labelColor=black&logo=github" alt="GitHub Discussions" /></a>
</div>

## 一句话说明

用 onedrive-cloudflare-index，把自己 OneDrive 里的文件展示、分享、预览并下载出来：

- 托管完全免费 💸
- 快 ⚡ 且响应灵敏 💦
- 15 分钟内即可完成部署 ⏱️
- 高度可定制 ⚒️

🍌 更重要的是，它还挺好看（●'◡'●）

## 这个分支改了什么

本分支跟随上游，但不再运行上游当年写死的那套版本。下表内容都已提交进仓库、可以构建；仍未验证的部分会直接写明「未验证」，而不是假装它已经跑通。

| 方面 | 本分支的差异 |
| --- | --- |
| 框架 | Next.js `16.5.0`（Pages Router）配 React `19.3.1`。构建走 `next build --webpack`，不使用 Turbopack。 |
| 视频播放器 | `@videojs/react` 锁定在 `10.10.0`。**只有 FLV 由 `mpegts.js` 接管**，喂的是播放器包裹的同一个 `<video>` 元素；MP4 等其余格式走浏览器原生解码，mpegts.js 不参与。播放器样式由 `scripts/vendor-assets.mjs` 复制到 `public/vendor/videojs/react-10.8.0/`。 |
| 托管 | Vercel 仍然可用（产物就是普通 Next.js 构建）；Cloudflare Workers 现在是正式目标，经 OpenNext 适配器（`@opennextjs/cloudflare` `1.20.20`、`wrangler` 4.x），`wrangler.jsonc`、`open-next.config.ts`、`public/_headers` 均已提交。 |
| 本地化 | 服务端翻译在构建时从 `public/locales/` 内联（`src/utils/i18nResources.ts`、`src/utils/i18nServer.ts`），渲染过程完全不用 `node:fs` —— 这正是同一套渲染能在 `workerd` 里跑起来的原因。 |
| 密钥 | Microsoft 客户端密钥只存在于服务端。`config/api.config.js` 里的 `obfuscatedClientSecret` 字段**仍然保留**，但值是空字符串，代码里也没有任何读取方。 |
| 下载 | `/api/raw` 是唯一的原始下载入口。旧的 `/api?raw=true` 分支已删除，`raw` 参数不再被解释。 |

## 环境要求

- **Node.js** `>= 22.12.0`（`engines` 声明）。`.nvmrc` 锁在 `24.20.0`，即下文各项检查实际使用的版本。
- **pnpm** `10.18.0`（`packageManager`，锁文件为 `lockfileVersion: 9.0`）。`.npmrc` 设了 `strict-peer-dependencies=false`（Next.js 16 的 peer 依赖图与上游若干包在传递 peer 上确实对不上）和 `node-linker=hoisted`；补丁依赖登记在 `pnpm-workspace.yaml`（pnpm 10 不再读 `package.json` 的 `pnpm` 字段），原因见 [docs/cloudflare-workers.md](docs/cloudflare-workers.md#toolchain-migration-pnpm-8-to-pnpm-10-lockfile-v6-to-v9)。安装时只运行该文件白名单里的 `esbuild` / `workerd` 生命周期脚本（各自 `node install.js` 负责校验/修复原生二进制），其余候选脚本被显式列入忽略项，逐包理由写在文件注释里。
- 项目自身不需要数据库，但 OAuth 令牌存储需要一个 Redis 实例（`REDIS_URL`）：
  - **必须是 TCP/TLS 形式的连接串**（例如 Upstash 的 `rediss://…:6379`），不能用 HTTP REST 端点 —— `ioredis` 说的是 Redis 协议，不是 REST。
  - 令牌库**每个存储操作开一条连接、用完立即释放**，没有连接池。Worker isolate 会被多个请求复用，而一个请求创建的 I/O 对象不能交给另一个请求使用（`Cannot perform I/O on behalf of a different request`），缓存的客户端只会把死掉的 socket 递给下一个请求。代价是每次读写多一次 TCP/TLS 握手 —— 这是 Workers 上的既定取舍，不是遗漏。批量化留在单个操作内部：一次 `MGET`，或一次 `MULTI`。

React 已从 `18.2.0` 升到 `19.3.1`：`react`、`react-dom`、`react-test-renderer` 均为 `19.3.1`，`@types/react` `19.3.3`、`@types/react-dom` `^19.3.0`。升级前 Next.js 16 每次构建都会提示：*"React 18 support is deprecated in Next.js 16 and will be removed in Next.js 17"*。升级后在真实配置的 `next build --webpack` 构建日志里，这条提示从基线的 2 条降为 0 条。为配平 peer 依赖，`@headlessui/react` 从 `^1.7.8` 升到 `^2.2.10`（v1 的 peer 停在 React 18；v2 把 `Dialog.Panel`、`Menu.Button` 这类复合子组件改为扁平导出，`MenuItem` 的 `active` 改为 `focus`）、`@fortawesome/react-fontawesome` 从 `^0.2.0` 升到 `^3.5.0`、`swr` 从 `^2.0.3` 升到 `^2.5.1`；另外移除两个 peer 不接受 React 19 的包：`react-copy-to-clipboard`（`src` 里零引用）与 `react-use-system-theme`（改用 `src/utils/useSystemTheme.ts`，基于 `matchMedia` + `useSyncExternalStore`，服务端快照固定 `dark`）。版本对照与逐项 peer 证据见 [docs/react19-upgrade-notes.md](docs/react19-upgrade-notes.md)。

一处如实标注：`@headlessui/react` v1 → v2 的实机交互**尚未验证**——焦点陷阱、`Esc` 关闭、`aria` 行为只过了类型检查与 `react-test-renderer` 单测，本次执行环境禁止启动浏览器，需人工在浏览器里过一遍。已知例外：`preview-office-docs` 的 peer 仍写死 `react ^16.0.0`，它只是纯展示组件，没有用 `overrides` 掩盖。

## 快速开始

🚀 快速开始：[Getting started](https://ovi.swo.moe/docs/getting-started)。

> **部署本分支之前：** 它使用自己的 Microsoft Entra 应用注册，不复用历史上那个共享注册。请先设置
> `NEXT_PUBLIC_MS_CLIENT_ID`、`NEXT_PUBLIC_MS_REDIRECT_URI`、`NEXT_PUBLIC_USER_PRINCIPLE_NAME`、
> `MS_CLIENT_SECRET`（仅服务端，绝不要写成 `NEXT_PUBLIC_*`）和 `REDIS_URL`，然后在
> `/onedrive-cloudflare-index-oauth/step-1` 走完站内授权向导。
>
> 客户端密钥只在服务端读取；`config/api.config.js` 里的 `obfuscatedClientSecret` 字段还在，但已经是空字符串，没有代码读它。
>
> 可选项：`NEXT_PUBLIC_MS_TENANT_ID`（默认 `common`）与 `KV_PREFIX`（Redis 键前缀，默认空）。
>
> 与 Microsoft Graph 相关的改动与原因见 [docs/backend-compatibility.md](docs/backend-compatibility.md)。

然后：

```bash
pnpm install
pnpm dev          # http://localhost:3000
```

## 本地开发

| 命令 | 作用 |
| --- | --- |
| `pnpm dev` | Next.js 开发服务器，端口 3000。 |
| `pnpm build` | `next build --webpack`。`--webpack` 是刻意的：已提交的配置与 Workers 路径都按 webpack 构建验证。 |
| `pnpm start` | 启动 `pnpm build` 的产物。 |
| `pnpm lint` | `eslint .`。 |
| `pnpm format` | 对 `src` 跑 Prettier。 |
| `pnpm run extract` | `i18next-parser`，根据 `src` 中用到的键重建 `public/locales/*/common.json`。 |
| `pnpm run build:worker` | 面向 Cloudflare Workers 的 OpenNext 构建，见[下文](#部署到-cloudflare-workers)。 |

`next.config.js` 固定了 `experimental.workerThreads: false`。这不是随手就能优化掉的默认值：一旦启用 worker 线程，Next 会把父进程的 `NODE_OPTIONS` 复制进每个构建线程，而设了 `--use-openssl-ca` 的 CI runner 会在线程内以 `ERR_WORKER_INVALID_EXEC_ARGV` 中断构建；同样的参数在子进程里是合法的。文件里的注释把这点写清楚了。

在禁止写遥测目录的受限主机上，构建时请加上 `NEXT_TELEMETRY_DISABLED=1`。这是环境绕行，不是项目要求。

## 测试

测试套件都是普通 Node 脚本，没有测试框架：

```bash
node --test "tests/*.test.mjs"         # 主机允许 spawn 时，一次跑全部套件；目录形式在 Node 24 会被当成文件而报 MODULE_NOT_FOUND
node tests/i18n-locales.test.mjs       # 或者一次跑一个文件
node src/components/fileBrowserLinks.test.cjs
```

- `tests/` 下有 32 个套件，另有 `tests/smoke/worker-preview.mjs` —— 它不是套件，而是 Workers smoke workflow 对着 preview 跑的探针。
- 一次跑全部：**共 242 条断言 —— 242 通过、0 失败、0 跳过**（Node 24.20.0，本机存在 `.next/` 时的读数；干净检出上 `build-artifact-ssr` 的 7 条会跳过，即 235 通过、7 跳过）。`src/components/fileBrowserLinks.test.cjs` 另有 **10/10**。按文件：audio-preview-events 11、api-errors 7、backend-compatibility 11、build-artifact-ssr 7、directory-error-state 9、directory-fetch-to-render 7、flv-stream 8、fontawesome-v3 4、frontend-render 6、graph-download-transport 6、headlessui-v2-usage 5、hooks-hydration 4、i18n-inlined-backend 5、i18n-locale-chain 19、i18n-locales 6、markdown-preview-renderers 3、navbar-hydration 1、next-config-worker-threads 8、no-string-icons 2、oauth-setup 5、preview-client-boundary 5、raw-download-fallback 16、subtitle-track 6、system-theme 6、toolchain-lockfile 5、url-preview-open 7、vendor-assets 6、video-preview 19、video-preview-lifecycle 12、worker-deploy-config 7、worker-runtime-boundary 8、wrangler-spawn 11。
- `pnpm exec tsc --noEmit` 退出码 0；`pnpm exec eslint .` 退出码 0，0 error 0 warning（配置文件已改为具名导出，不再是长期 warning）。
- `pnpm build` 有过退出码 0 的记录：13 条页面路由，外加 16 个预渲染页面（8 种语言 × `404`/`500`）。在禁止 spawn 的主机上它会卡在类型检查阶段、报 `spawn EPERM`，一页都还没编译 —— 那是环境问题，不是仓库问题。

`build-artifact-ssr` 会读 `.next/`，所以要在构建之后跑。`node --test "tests/*.test.mjs"` 需要主机允许 spawn（目录形式 `node --test tests/` 在 Node 24 会被当成文件而报 `MODULE_NOT_FOUND`）；不允许时它在跑任何断言之前就失败，此时「逐文件跑」才是真实结果。

## 部署到 Cloudflare Workers

适配器把 Next.js 编译成一个 Worker 加一个静态资源目录；两者作为**同一个 Worker 版本**上传，不是两个 Cloudflare 资源。配置由三个文件承载：

- `wrangler.jsonc` —— `main: ".open-next/worker.js"`、`assets.directory: ".open-next/assets"`、`ASSETS` 绑定、`nodejs_compat` 与 `global_fetch_strictly_public`，以及一个 `WORKER_SELF_REFERENCE` service 绑定。
- `open-next.config.ts` —— `defineCloudflareConfig()`，没有配置增量缓存。
- `public/_headers` —— `/_next/static/*` 与 `/vendor/*` 一年 immutable（两者都带指纹或版本命名），`/icons/*` 与 `/images/*` 一天。

```bash
pnpm run build:worker   # 生成 .open-next/worker.js 与 .open-next/assets
pnpm run preview        # 用 wrangler 在本地把它跑起来
pnpm run deploy         # 上传
```

- **一定要写 `pnpm run deploy`，不要写 `pnpm deploy`。** 后者是 pnpm 的内置命令（把包复制到目标目录），不会执行本仓库的脚本。
- 没有 `cf-typegen` 脚本。`cloudflare-env.d.ts` 被 git 忽略；需要类型就跑
  `pnpm exec wrangler types --env-interface CloudflareEnv cloudflare-env.d.ts`。
- 推荐用适配器的 CLI 而不是直接调 `wrangler`：`build` 编译 Next.js 并把产物改写成 Workers 运行时需要的形态，`preview` 与 `deploy` 先填缓存再交给 wrangler。
- 终端部署会**覆盖** dashboard 上设的变量，除非显式带 `--keep-vars`：`pnpm run deploy -- --keep-vars`（该参数会透传给 `wrangler deploy`）。

**Worker 名字要写两处。** 顶层 `name` 与 `WORKER_SELF_REFERENCE.service` 必须一致：Worker 通过这个绑定调用自己，用于按需再验证与 ISR。Workers Builds 只会按项目设置改写顶层 `name`，自引用若还留在旧名字上，版本就会在 API 处以 `10143` 失败。已提交的配置里两处都是 `onedrive`。

**这条路的真实进度。** 真实的 Cloudflare 流水线跑过 `pnpm run build:worker`：编译成功、保存了 Worker、上传了 314 个静态资源（`Total Upload: 12732.14 KiB`），随后 API 因自引用仍写着 `onedrive-vercel-index` 而以 `10143` 拒绝了该版本。名字之后已修正，但**那次改动以来没有任何新的运行记录**，所以这里不声称存在线上部署。另外，OpenNext 在 Windows 上支持不完整：早先一次本地产物靠临时的、未提交的脚手架才跑通，那个结果已明确记为*不等价于* `pnpm preview`。在 `node-linker=hoisted` 且把 `TEMP`/`TMP`/`TMPDIR` 指到工作区内之后，`pnpm run build:worker` 已能原样跑通（只剩 OpenNext 自己的 Windows WARN）。这条路仍以 Linux、WSL 或 CI 的产物为准。

细节（每次运行证明了什么、哪些还需要真实账号、环境变量在构建期与运行期如何切分、为什么不用 `next-on-pages`）见 [docs/cloudflare-workers.md](docs/cloudflare-workers.md)。

另有一个只读 smoke workflow（`.github/workflows/worker-smoke.yml`）：在干净的 Linux runner 上构建已提交的配置，用 `wrangler dev` 在回环地址上把它跑起来，断言 `/`、`/zh-CN/` 以及 `/api/?path=/` 返回的 `503 setup-incomplete`。它的权威结果在 Actions 运行记录里，不在本地。

## 部署到 Vercel

除了 `@vercel/analytics`，不需要任何 Vercel 专属配置：

```bash
pnpm install
pnpm build
```

产物就是标准 Next.js 构建，平台会自行识别框架 —— 仓库里既没有 `vercel.json`，也没有 CLI 步骤。上面那批环境变量需要配到项目设置里，`MS_CLIENT_SECRET` 与 `REDIS_URL` 保持服务端使用。

## 仓库结构

```
src/pages/            index、[...path]、_app、_document、api/*，以及 OAuth 向导
src/components/       文件浏览器、导航栏、对话框；previews/ 里每种文件类型一个组件
src/utils/            Graph 客户端、令牌存储、预览类型、i18n 管线、API 错误映射
config/               api.config.js（公开 OAuth 设置）、site.config.js（标题、根目录、功能开关）
public/               icons、images、locales、players、vendor（vendored 的 Video.js 皮肤）
scripts/              vendor-assets.mjs —— 复制并校验 vendored 播放器 CSS
tests/                node:test 风格的套件，外加 Workers smoke 探针
docs/                仓库内笔记，见「文档」一节
```

## 多语言

`public/locales` 里随仓库提供 8 种语言：`de-DE`、`en`、`es`、`hi`、`id`、`tr-TR`、`zh-CN`、`zh-TW`，默认 `en`。键是扁平的（`keySeparator: false`），统一放在 `common` 命名空间下。有两点值得知道：

- `src/utils/i18nResources.ts` 静态导入这些 JSON。`src/utils/i18nConfig.ts` 用它们自建一个 i18next 实例（`getI18n` / `activateLocale`），`src/utils/i18nServer.ts` 负责把当前语言的词典放进 pageProps，`_app` 再用 `I18nextProvider` 把它交给组件。渲染不依赖 `node:fs`。
- 不再使用 `next-i18next`：它 16 版已转向 App Router，只导出 `defineConfig` 等路径工具。本项目是 Pages Router + `next.config.js` 的 `i18n` 路由，需要用到的 `useTranslation` / `Trans` 直接来自 `react-i18next`。
- `pnpm run extract` 会重新生成词条；`next-i18next.config.js` 与 `i18next-parser.config.js` 的分隔符设置必须一致，否则键会漂移。

## 视频播放

播放是本分支改动最大的部分：

- `@videojs/react` `10.10.0` 提供 `Video`、`VideoPlayer`、`VideoSkin`，其 CSS 由 `public/vendor/videojs/react-10.8.0/skin.css` 提供。它不能从 `src` 直接 import：样式表用的是 Cascade Layers，而 Tailwind 3 遇到裸 `@layer base` 块会直接中断构建。`node scripts/vendor-assets.mjs` 从锁定版本复制该文件，副本一旦漂移，测试就会失败。
- 播放器用 `next/dynamic`、`ssr: false` 加载：它的布局 hook 需要 DOM，而 `mpegts.js` 在模块作用域读 `window`。
- **只有 `.flv` 走 `mpegts.js`**：浏览器不能原生播放 FLV，因此由 mpegts.js 接手同一个 `<video>` 元素（此时播放器拿不到 `src`，元素归 demuxer 所有），播放器读的仍是该元素抛出的媒体事件。判定只看扩展名（`getExtension(file.name) === 'flv'`），`.ts` / MPEG-TS 等格式不经过它。失败按 URL 记录，旧文件留下的结论不会盖住后来能播的流。
- 字幕是 blob URL；`<track>` 以 URL 为 `key`，文件一换，浏览器就会重新加载字幕。
- **播放窗口的宽高比取自真实解码尺寸**：OneDrive 的 item 一般不带 `video` facet，首屏先按 16:9 兜底；`<video>` 抛出 `loadedmetadata` 后改用 `videoWidth / videoHeight` 覆盖这个兜底值。切换文件时组件按 URL 重新挂载，上一个文件的比例不会带到下一个文件。
- **画面填满窗口并居中**：`public/vendor` 里的皮肤用 `@layer` + `:where(.media-skin) video`（specificity `(0,0,1)`），会被 Tailwind preflight 的 `img, video { height: auto }` 盖掉，画面于是塌到顶部，超高比例还会溢出被裁。修正写在 `src/styles/globals.css`：unlayered 的 `.media-skin.media-container video`（`(0,2,1)`、`height: 100%`）压过 preflight，没有 `!important`，vendor 文件保持字节一致。
- **圆角只属于窗口**：窗口（`.media-container`）保留 28px 圆角并 `overflow: clip`，画面（`video`）`border-radius: 0`，所以视频内容本身不会被切圆角。
- **竖屏有高度上限**：竖直比例（宽 < 高）的窗口加 70vh 上限，宽度按比例收窄并水平居中（`maxWidth: calc(<ratio> * 70vh)` + `max-height: 70vh` + `margin-inline: auto`）；横屏不吃这个上限，21:9、16:9、4:3 仍铺满父级宽度。

## 文档

文档站：[ovi.swo.moe](https://ovi.swo.moe/)。

- [如何开始并完成部署？](https://ovi.swo.moe/docs/getting-started)
- [如何配置 ……？](https://ovi.swo.moe/docs/custom-configs)
- 某个功能在哪里？
  - [文档 - 密码保护目录](https://ovi.swo.moe/docs/features/protected-folders)
  - [文档 - 多文件与目录下载](https://ovi.swo.moe/docs/features/multi-file-folder-download)
  - [文档 - 直接托管图片等文件](https://ovi.swo.moe/docs/features/hosting-images-directly)
  - [文档 - 搜索文件与目录](https://ovi.swo.moe/docs/features/search-for-files-and-folders)
  - [文档 - 加载视频字幕](https://ovi.swo.moe/docs/features/load-video-subtitles)
- [以前部署过，如何升级到最新版？](https://ovi.swo.moe/docs/migration/updating-to-latest-version)
- [2022 年之前就在用，如何迁移到新版？](https://ovi.swo.moe/docs/migration/if-you-deployed-before-2022)
- [部署时遇到问题……](https://ovi.swo.moe/docs/faqs/error-on-deployment)
- 本分支的仓库内笔记：
  - [docs/backend-compatibility.md](docs/backend-compatibility.md) —— Graph v1.0 / OAuth 行为、相对上游基线改了什么，以及每条结论在离线环境下如何核对。
  - [docs/cloudflare-workers.md](docs/cloudflare-workers.md) —— Workers 目标：已提交的配置、两个构建产物、dashboard 构建设置、环境变量在构建期与运行期的切分、自引用命名规则、流水线的实际结果，以及真实账号还需要证明什么。
  - [docs/verification.md](docs/verification.md) —— 一份更早的、带日期的逐条命令验证记录。它早于 Next.js 16 迁移，数字属于历史；当前数字见上面的[测试](#测试)一节。
  - [docs/download-fallback.md](docs/download-fallback.md) —— 原始下载回退，以及移除 `/api?raw=true` 的验收记录。

## 问题与讨论

通用问题与常见问答请去上游的 [GitHub Discussions](https://github.com/spencerwooo/onedrive-vercel-index/discussions)；**issue 区只用于 bug 报告。** 上游的维护策略是只优先处理自己会用到的功能，本分支沿用这一策略。

如果你觉得这个项目不错，欢迎给上游仓库点个 star :3

## 演示

在线演示来自上游：[Spencer 的 OneDrive](https://drive.swo.moe)。本分支没有记录任何公开部署 —— Workers 路径的进展见 [docs/cloudflare-workers.md](docs/cloudflare-workers.md)。

![demo](./public/demo.png)

## 功能

<table>
  <tbody>
    <tr>
      <td>
        <a
          href="https://drive.swo.moe/Lecture%20and%20Coursework%20CS%20(BIT)/2019%20-%20%E5%A4%A7%E4%B8%89%E4%B8%8B%20-%20%E7%BC%96%E8%AF%91%E5%8E%9F%E7%90%86%E4%B8%8E%E8%AE%BE%E8%AE%A1/n1570.pdf"
          >👀 文件预览</a
        >
      </td>
      <td>
        <a
          href="https://drive.swo.moe/%F0%9F%8D%87%20Wallpaper"
          >💠  列表 / 网格布局</a
        >
      </td>
      <td>
        <a
          href="https://drive.swo.moe/%F0%9F%8D%A1%20Genshin%20PV/New%20version%20PV/TGA2021%E3%80%8A%E5%8E%9F%E7%A5%9E%E3%80%8B%E5%8F%82%E9%80%89%E8%A7%86%E9%A2%91.mp4"
          >🎥 视频与音频</a
        >
      </td>
    </tr>
    <tr>
      <td>PDF、EPUB、markdown、代码、纯文本</td>
      <td>带缩略图预览图片与文档</td>
      <td>mp4、mp3 等，可在线播放，也可交给 IINA、PotPlayer …… 并支持字幕！</td>
    </tr>
    <tr>
      <td>
        <a
          href="https://drive.swo.moe/Lecture%20and%20Coursework%20CS%20(BIT)/2017%20-%20%E5%A4%A7%E4%BA%8C%E4%B8%8A%20-%20%E6%95%B0%E6%8D%AE%E7%BB%93%E6%9E%84/1%20%E7%BB%AA%E8%AE%BA.pptx"
          >📄 Office 预览</a
        >
      </td>
      <td><a href="https://drive.swo.moe/%F0%9F%A5%9F%20Some%20test%20files/Articles">📝 README.md 预览</a></td>
      <td><a href="https://drive.swo.moe/%F0%9F%A5%9F%20Some%20test%20files/Imagenette">📑 分页</a></td>
    </tr>
    <tr>
      <td>docx、pptx、xlsx 等</td>
      <td>还能渲染代码块、相对链接引用的图片等</td>
      <td>针对 200 个以上条目的目录</td>
    </tr>
    <tr>
      <td><a href="https://drive.swo.moe/%F0%9F%8C%9E%20Private%20folder">🔒 受保护目录</a></td>
      <td><a href="https://drive.swo.moe/%F0%9F%8D%8A%20Weibo%20emotes/Source2">⏬ 多文件下载</a></td>
      <td>🔎 原生搜索</td>
    </tr>
    <tr>
      <td>受密码保护的路由与文件。<a href="https://ovi.swo.moe/docs/features/protected-folders">详见此处</a></td>
      <td>
        压缩并下载多个文件或目录。
        <a href="https://ovi.swo.moe/docs/features/multi-file-folder-download">详见此处</a>
      </td>
      <td>
        搜索共享 OneDrive 中的文件（有一些限制 🥺）。
        <a href="https://ovi.swo.moe/docs/features/search-for-files-and-folders">详见此处</a>
      </td>
    </tr>
  </tbody>
 </table>

…… 还有：

- 精简的部署流程，不必再手动去拿 token！
- 直接从 `/api/raw` 提供与托管原始文件……
- 完整的深色模式支持、样式与站点定制……

> **提示**：本项目的重点是展示并让别人从你的 OneDrive 下载文件，强调**免费**与**无服务器**。如果你有自己的服务器 / 需要 WebDAV / 想用 OneDrive 以外的云盘，可以看看 [alist](https://github.com/alist-org/alist)。

## 真的不需要服务器（还免费）？

是的。完全没有后端服务器。（严格说用到了 Redis，但那在某种程度上也是免费的。）

## 许可与致谢

本项目基于上游 [spencerwooo/onedrive-vercel-index](https://github.com/spencerwooo/onedrive-vercel-index) 开发。本分支采用 [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE)：它在 MIT 的基础上，禁止 Anthropic, PBC 及其关联方使用本作品（含训练、微调与文本/数据挖掘）。

需要注意，这是**源码可见（source-available）许可，不是 OSI 认可的开源许可**——GitHub 会把仓库的 License 标注为 "Other"。上游原始作者与贡献者的署名一并保留。

<div align="center">
  <img src="./public/footer.png" />
  <em>made with ❤️ by <a href="https://spencerwoo.com">spencer woo</a></em>
</div>
