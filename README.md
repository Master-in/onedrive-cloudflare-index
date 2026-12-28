<div align="center">
  <img src="./public/header-icon.png" alt="onedrive-cloudflare-index" width="176" />
  <h3><a href="https://onedrive.sayaka.top/">onedrive-cloudflare-index</a></h3>
  <p><em>基于 Next.js 的 OneDrive 公开目录索引，以 Cloudflare Workers 为主要部署目标</em></p>
  <img src="https://img.shields.io/badge/OneDrive-2C68C3?style=flat&logo=microsoft-onedrive&logoColor=white" alt="OneDrive" />
  <img src="https://img.shields.io/badge/Next.js-black?style=flat&logo=next.js&logoColor=white" alt="Next.js" />
  <img src="https://img.shields.io/badge/Cloudflare%20Workers-black?style=flat&logo=cloudflare&logoColor=white" alt="Cloudflare Workers" />
  <img src="https://img.shields.io/badge/Vercel-black?style=flat&logo=Vercel&logoColor=white" alt="Vercel" />
</div>

# 一、项目介绍

## 1.1 项目来源

本项目 fork 自 [spencerwooo/onedrive-vercel-index](https://github.com/spencerwooo/onedrive-vercel-index)。该上游项目提供一个以 Next.js 实现的 OneDrive 公开目录索引：将 OneDrive 中的目录与文件以网页形式列出，并支持预览、下载、搜索与受保护目录等功能。

本分支在上游代码的基础上完成了运行时升级、部署平台迁移与若干功能性改造，并持续维护。上游的原始设计与绝大部分功能逻辑仍被保留。

## 1.2 主要改动

本节仅列出自本分支建立以来已提交至仓库、可经构建与测试复现的改动。凡未在本分支环境中完成实机验证者，均如实标注。

### 1.2.1 部署目标

- 以 **Cloudflare Workers** 作为主要部署目标，经 `@opennextjs/cloudflare`（`1.20.20`）与 `wrangler`（`4.171.0`）适配构建；`wrangler.jsonc`、`open-next.config.ts`、`public/_headers` 均随仓库提交。
- 保留 Vercel 部署能力（产物为标准 Next.js 构建），但本分支未对 Vercel 路径进行与 Workers 等价的实机验证。

### 1.2.2 运行时与工具链

- 框架升级至 Next.js `16.5.3`（Pages Router），React `19.3.1`，TypeScript `6.0.3`，Tailwind CSS `4.3.5`。
- 构建统一使用 `next build --webpack`，不使用 Turbopack。

### 1.2.3 依赖精简

| 移除的依赖 | 替代实现 |
| --- | --- |
| `crypto-js` | `src/utils/sha256.ts` 中的 `sha256Hex` |
| `use-clipboard-copy` | 内部 `useCopyToClipboard` |
| `react-async-hook` | 内部 `useDynamicImport` |
| `preview-office-docs` | 原生 Office Online `iframe` |
| `react-copy-to-clipboard` | 无（源码中无引用） |
| `react-use-system-theme` | `src/utils/useSystemTheme.ts` |
| `@vercel/analytics` | 无（Cloudflare 无对应端点） |

### 1.2.4 媒体播放

- 视频播放器使用 `@videojs/react` `10.10.0`；仅 FLV 由 `mpegts.js` 接管，其余格式交由浏览器原生解码。
- 播放器样式经 `scripts/vendor-assets.mjs` 复制至 `public/vendor/`，路径包含版本号。
- 新增自定义音频播放器，支持读取音频文件内嵌的 LRC 歌词（`/api/lyrics`）。
- 对浏览器无法解码的格式（如 ALAC）显示明确说明，并隐藏无效控件。

### 1.2.5 交互与外观

- 新增明暗主题切换按钮：浅色模式显示太阳、深色模式显示月亮；主题以 `<html>` 上的 `dark` 类为准，用户选择持久化于 `localStorage`，并在首屏绘制前由内联脚本应用，以避免主题闪烁。
- 缓存策略：目录列表 5 分钟、歌词 1 天为边缘新鲜期；`/_next/static/` 与 `/vendor/` 一年且 `immutable`（见 `public/_headers`）。

# 二、部署

> **本项目主要以 Cloudflare Workers 为目标平台。** 下列各节中，Cloudflare Workers 为正式部署方式，文档与验证以其为准；Vercel 部署能力予以保留，但非本分支的主要维护方向。

## 2.1 部署前的准备：凭据与环境变量

本节说明部署所需 Microsoft Entra 应用凭据与 Redis 的获取方式，以及必须配置的环境变量。凭据的获取步骤引自上游文档《立即上手》与《高级》（<https://ovi.swo.moe/zh/docs/getting-started>、<https://ovi.swo.moe/zh/docs/advanced>），并依据本分支的实现差异作了必要修订。

### 2.1.1 注册应用程序

1. 打开 [Microsoft Azure App registrations](https://portal.azure.com/#blade/Microsoft_AAD_IAM/ActiveDirectoryMenuBlade/RegisteredApps)（OneDrive 国际版、企业版、教育版与 E5 订阅专用）；世纪互联用户使用 [Microsoft Azure.cn App registrations](https://portal.azure.cn/#blade/Microsoft_AAD_IAM/ActiveDirectoryMenuBlade/RegisteredApps)，其端点差异见 2.1.6。
2. 登录微软账户，点击 **New registration**。
3. 输入名称，例如 `my-onedrive-cloudflare-index`。
4. 将 **Supported account types** 设置为「Accounts in any organizational directory (Any Azure AD directory - Multitenant) and personal Microsoft accounts (e.g. Skype, Xbox)」；世纪互联用户设置为「任何组织目录（任何 Azure AD 目录 - 多租户）中的帐户」。
5. 将 **Redirect URI (optional)** 的平台选为 **Web**，值填 `http://localhost`。本项目默认采用「复制回调地址并粘贴回向导」的流程，因此取 `http://localhost` 即可；若改用浏览器自动回跳，则填 `https://<你的域名>/api/oauth`。
6. 点击 **注册**。

### 2.1.2 获取 client id 与 client secret

- 「应用程序（客户端）ID」即 `NEXT_PUBLIC_MS_CLIENT_ID`，位于应用的 **Overview > Essentials**。
- client secret 需手动创建：
  1. 点击 **Certificates & secrets**；
  2. 点击 **New client secret**；
  3. 填写描述，例如 `client_secret`；
  4. 将 **Expires** 设为 **Custom**，**Start** 与 **End** 设为可设置的最长时间；
  5. 点击 **Add**，随后复制 secret 的值并妥善保存（该值仅显示一次）。

### 2.1.3 配置 API 权限

在 **API permissions** 中添加 Microsoft Graph 的 **Delegated permissions**，仅需以下三项：

- `User.Read`
- `Files.Read.All`
- `offline_access`

选择全部三项后点击 **Add permissions**。这三项与 `config/api.config.js` 中声明的 `scope` 一致。

### 2.1.4 准备 Redis

令牌存放于 Redis。需要一个可用的 Redis 实例（例如 Upstash），并将其连接串填入 `REDIS_URL`。连接串必须为 **TCP/TLS 形式**（例如 `rediss://…`），**不能**使用 HTTP REST 端点，因为访问层通过 `ioredis` 使用 Redis 协议。

### 2.1.5 环境变量

本项目的 `config/api.config.js` 为 CommonJS 模块，构建阶段不会把 `process.env.NEXT_PUBLIC_*` 内联进产物；服务端在运行期读取这些变量，页面所需的公开值再由服务端传递至客户端。因此，下列变量应在部署平台的**运行时变量（Variables and Secrets）**中配置，而非仅置于构建变量。

| 变量 | 用途 | 类别 |
| --- | --- | --- |
| `NEXT_PUBLIC_MS_CLIENT_ID` | Entra 应用的应用程序（客户端）ID | 变量 |
| `NEXT_PUBLIC_USER_PRINCIPLE_NAME` | 拥有被共享 OneDrive 的 Microsoft 账户名 | 变量 |
| `MS_CLIENT_SECRET` | 该应用注册的客户端密码 | Secret（仅服务端） |
| `REDIS_URL` | 令牌存储的 Redis 连接串 | Secret（仅服务端） |
| `NEXT_PUBLIC_MS_REDIRECT_URI` | 可选；覆盖默认的 `http://localhost` | 变量 |
| `NEXT_PUBLIC_MS_TENANT_ID` | 可选；指定单一租户，默认 `common` | 变量 |
| `KV_PREFIX` | 可选；Redis 键前缀 | 变量 |

### 2.1.6 OneDrive 世纪互联（21Vianet）的额外配置

若使用由 21Vianet 在中国大陆运营的 OneDrive 世纪互联（而非国际版 Microsoft 365），登录端点与 Graph 端点均不相同，须将二者改为中国版地址。本分支目前将这两个端点直接写定于 `config/api.config.js`，**未提供用于覆盖主机的环境变量**，因此必须修改源码：

```js
// config/api.config.js
authApi: 'https://login.partner.microsoftonline.cn/common/oauth2/v2.0/token',
driveApi: 'https://microsoftgraph.chinacloudapi.cn/v1.0/me/drive',
```

修改后需重新构建并部署。相应地，应用注册须在 [Microsoft Azure.cn](https://portal.azure.cn/)（21Vianet 运营）中完成，并使用该门户生成的 client id 与 client secret；可选的 `NEXT_PUBLIC_MS_TENANT_ID` 对中国版同样适用，默认值为 `common`。

## 2.2 部署到 Cloudflare Workers

### 2.2.1 构建与发布

**方式一：Cloudflare Workers Builds（推荐）**

在 Cloudflare 控制台以「导入仓库」方式创建 Worker，并修改构建配置：

| 配置项 | 取值 |
| --- | --- |
| 构建命令 | `pnpm run build:worker` |
| 部署命令 | `pnpm run deploy` |
| 根目录 | 仓库根目录 |

不得保留默认的 `npx wrangler deploy`，该命令绕过适配器，产物中不含 `.open-next/worker.js`。

**方式二：本地命令行**

```bash
pnpm install
pnpm run build:worker   # 生成 .open-next/worker.js 与 .open-next/assets
pnpm run deploy         # 上传
```

使用命令行部署时，默认会覆盖仪表盘上已设置的变量；若需保留，请追加 `--keep-vars`（`pnpm run deploy -- --keep-vars`）。`wrangler.jsonc` 中顶层 `name` 与 `WORKER_SELF_REFERENCE.service` 必须指向同一 Worker，否则版本上传将因 `10143` 失败。

### 2.2.2 配置环境变量

Cloudflare Workers-项目-设置-运行时变量和密钥-添加变量

添加获得的`NEXT_PUBLIC_MS_CLIENT_ID`、`NEXT_PUBLIC_USER_PRINCIPLE_NAME`、`MS_CLIENT_SECRET`、`REDIS_URL`

![demo](./public/demo_variables.png)

### 2.2.3 首次授权

部署完成后访问 `/onedrive-cloudflare-index-oauth/step-1`，该页会列出当前部署的配置状态。授权流程分三步，与上游一致：

1. **准备工作**：核对页面上的 `client_id`、`client_secret` 与 API 权限（`User.Read`、`Files.Read.All`、`offline_access`）。
2. **获取认证码**：点击授权链接并登录，登录账户须与 `NEXT_PUBLIC_USER_PRINCIPLE_NAME` 一致。登录后浏览器将跳转至 `http://localhost`，该地址无法访问属正常现象；复制地址栏中的完整地址，粘贴回向导的输入框。
3. **获取凭证**：向导据此换取 `access_token` 与 `refresh_token`，并写入 Redis。

若出现「此账户不是配置的所有者」的提示，请核对 `NEXT_PUBLIC_USER_PRINCIPLE_NAME` 是否正确。

## 2.3 部署到 Vercel

Vercel 可将本项目作为标准 Next.js 应用部署，无需 `vercel.json`：

```bash
pnpm install
pnpm build
```

在 Vercel 项目设置中参照2.2.2配置 2.1.5 所列环境变量。

需要说明的是：本分支的验证工作集中于 Cloudflare Workers 路径，Vercel 路径未进行同等程度的实机验证。

# 三、许可与致谢

本分支采用 **MIT + NO CLAUDE License（MITNC-1.0）**。该许可在 MIT 条款的基础上，不向 Anthropic, PBC 及其关联方授予任何权利，并包含针对文本与数据挖掘的明确保留。需注意，MITNC-1.0 属源码可见（source-available）许可，并非 OSI 认可的开源许可，代码托管平台通常将其标注为 "Other"。完整条款见 [LICENSE](LICENSE)。

本项目基于 [spencerwooo/onedrive-vercel-index](https://github.com/spencerwooo/onedrive-vercel-index) 开发，原始作品以 MIT 许可发布。上游作者与全体贡献者的著作权署名依原许可要求予以保留。项目的功能设计与实现基础均来自上游，本分支的工作是在其之上的迁移与维护。