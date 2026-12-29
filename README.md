<div align="center">
  <img src="assets/bilioshi-mark.svg" width="76" height="76" alt="BiliOshi Logo" />
  <h1>ビリ推し · BiliOshi</h1>
  <p><strong>后台替你守着推し的那盏灯。</strong></p>
  <p>克制、可靠、安静常驻的 B 站直播应援桌面工作台与 Python 命令行工具</p>

  <p>
    <a href="https://github.com/craig9re5/BiliOshi/actions/workflows/ci.yml"><img src="https://github.com/craig9re5/BiliOshi/actions/workflows/ci.yml/badge.svg" alt="Offline Contracts CI" /></a>
    <img src="https://img.shields.io/badge/Windows-10%20%2F%2011-2d6763" alt="Windows 10 / 11" />
    <img src="https://img.shields.io/badge/CLI-Python%203.9%2B%20%C2%B7%20Zero%20Deps-3b6978" alt="Python 3.9+ Zero Dependencies" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MITNC--1.0-red.svg" alt="MIT + NO CLAUDE License (MITNC-1.0)" /></a>
  </p>

  <p>
    <a href="#设计理念">设计理念</a> ·
    <a href="#界面一览">界面一览</a> ·
    <a href="#核心特性">核心特性</a> ·
    <a href="#快速开始">快速开始</a> ·
    <a href="#命令行工具">命令行工具</a> ·
    <a href="#架构与安全">架构与安全</a> ·
    <a href="#常见问题">常见问题</a> ·
    <a href="#开发与构建">开发与构建</a>
  </p>
</div>

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/overview-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="assets/screenshots/overview-light.png" />
  <img alt="ビリ推し 直播总览工作台（随 GitHub 深浅色模式自动切换）" src="assets/screenshots/overview-light.png" width="100%" />
</picture>

<p align="center">
  <sub>Windows 桌面工作台「直播总览」—— 离线打包 WebView2 + React 本地界面，支持跟随系统深浅外观与多账号切换（示意图使用合成演示数据）</sub>
</p>

---

## 设计理念

多数直播辅助脚本要么停留在缺乏状态反馈的定时轮询，要么在接口抖动或触发风控时盲目重试。**ビリ推し（BiliOshi）** 围绕长期后台常驻的可靠性重新设计了整套执行链路：

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>以服务端账本为唯一真源</strong><br /><br />
      不按本地发送次数臆测任务完成。每次互动前先读取 B 站服务端任务缺额，达标即停；直播点赞在接口返回 <code>code=0</code> 后仍延迟复查任务进度。查询超时或异常如实标记为「待更新」，绝不伪装成“未开播”或“已完成”。
    </td>
    <td width="50%" valign="top">
      <strong>风控感知与未知结果熔断</strong><br /><br />
      遇到 <code>HTTP 429</code> / <code>-509</code> 自动遵循服务端 <code>Retry-After</code> 退避冷却；触发 <code>-352</code> / <code>412</code> 验证拦截、房间禁言或写请求超时结果未知时，立即停止写操作并保留当日尝试预算，等待人工核对确认后再恢复。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>系统级凭据密封与前端零信任</strong><br /><br />
      Windows 原生采用当前系统用户 DPAPI（<code>UI_FORBIDDEN</code>）加密会话，macOS / Linux 强制使用系统 Keychain 或 Secret Service，无安全后端时直接拒绝明文落盘。WebView2 渲染层不持有 Cookie、不直连 B 站接口；日志与一键诊断包全程自动脱敏。
    </td>
    <td width="50%" valign="top">
      <strong>桌面工作台与 CLI 同核驱动</strong><br /><br />
      零第三方依赖的纯标准库核心（<code>bilioshi</code>）同时驱动 WebView2 桌面端、Tk 兼容界面与全套命令行脚本。不同入口共用 OS 跨进程文件锁、弹幕节流间隔与每日配额，手动补齐与自动巡检互不冲突。
    </td>
  </tr>
</table>

## 界面一览

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/growth-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="assets/screenshots/growth-light.png" />
  <img alt="ビリ推し 粉丝牌成长记录（随 GitHub 深浅色模式自动切换）" src="assets/screenshots/growth-light.png" width="100%" />
</picture>

<p align="center">
  <sub>「成长记录」按账号与 UTC+8 自然日记录关注主播今日及近 7 日亲密度涨幅（保留 90 天），严格区分有效 <code>0</code>、尚未同步与未记录虚线槽位</sub>
</p>

- **直播总览工作台**：支持通过主播昵称、房间号、短号、UID 或直播间链接四阶段检索添加主播，或一键同步已有粉丝牌；提供 `Ctrl+F` 快速检索、开播状态筛选、批量移除、单任务独立补做与单房间重连。
- 在「成长记录」查看全部主播时，点击「今日小结」可按当前账号汇总今日亲密度、已核对的看播任务和签到经验。待结算经验单独提示，可从需关注列表返回对应房间。小结只读取本机记录。
- 在「成长记录」选中主播并切回今天，点「升级预估」查看升级差额。系统用过去 7 个自然日中该主播在北京时间 23:55 后仍有采样的日期求日均，包含确认的零增长日，排除今天和缺失日。用当前差额除以未取整的日均并向上取整。样本不足 3 天、日均为零、数据过期或储蓄亲密度已达上限时不推算天数。
- **主站每日签到**：内置独立的「每日签到」页，自动同步账号等级、经验进度与硬币余额，区分计划经验、实际记录经验与平台 65 上限；登录、观看、分享与投币均在预览确认后执行，手动投币需确认候选视频，默认不开启自动投币。
- **多账号管理与并行守护**：每个账号独立保存加密凭证、关注列表、挂机策略与任务额度；通过顶部账号标签可随时切换查看任意账号（纯查看切号不改变后台任务），支持多账号独立并发监控与免扫码查看。
- **多套精细主题与无障碍适配**：内置「跟随系统」（可单独指定白天默认主题）、「纸白」、「暖纸白」、「雾青灰」与「墨青暗」配色，采用纯黑白极简「陰陽推し札」品牌图标，全套弹窗与菜单支持完整键盘焦点导航。

## 核心特性

| 模块 | 实现机制与行为边界 |
| --- | --- |
| **主站每日签到** | 每日自动查询服务端经验进度并完成登录、观看、分享任务；自动投币默认关闭以保护硬币，开启后按每日设定上限补齐，支持单任务独立执行与跨日自动重置 |
| **开播检测与观看心跳** | 提供稳健（5 分钟）/ 激进（1 分钟）两档巡检策略；采用 X25Kn `E/X` 链式签名并严格遵循服务端心跳间隔；每 5–10 分钟核验看播任务进度，连续停滞时提醒并在限次内自动重建心跳链 |
| **粉丝牌点亮与弹幕任务** | 点亮粉丝牌与每日弹幕亲密度分阶段独立开关，仅在主播开播时执行；先读缺额再发送，跨进程共享发送间隔与每日硬上限，北京时间跨日自动重核 |
| **直播间自动点赞** | 默认关闭；复用扫码登录建立的账号与设备会话，经 WBI 签名分批上报并在心跳空档延迟复核任务进度，单日每房间最多执行 15 批 |
| **视频与动态互动（CLI）** | 支持按指定月份或最近天数分页拉取并校验分页完整性；视频默认仅点赞（`--coin` 投币、`--fav` 收藏需显式开启），动态按日期点赞，拉取残缺直接返回失败码 |
| **常驻守护与睡眠恢复** | 独立 `--supervisor` 守护进程监控主程序健康度，意外退出按退避拉起，主动退出同步停驻；系统睡眠唤醒自动赋予心跳宽限期，避免误报断连 |
| **签名校验与空闲静默更新** | 基于 GitHub Releases 静态清单（`ETag` 条件轮询）后台下载新版，经 Ed25519 离线公钥验签、SHA-256 校验与隔离 `--diagnostic` 预检后，在无直播挂机时静默原子替换安装，异常自动回滚 |
| **日志轮转与脱敏诊断** | 主程序与各账号日志独立分目录轮转留存；支持从设置页、托盘菜单或 `--export-diagnostic` 一键生成剥离凭证且默认匿名化身份的 `.zip` 诊断包 |

> [!IMPORTANT]
> **平台结算与合规边界**：每日任务完成状态均以 B 站服务端返回进度为准；接口调用成功不代表亲密度或经验必定实时入账，项目不承诺固定收益。BiliOshi 仅面向个人日常应援与签到减负，不提供绕过平台验证、伪造设备指纹或代理轮换能力。

## 快速开始

### 方式一：Windows 发行包运行 / 安装（免 Python 环境）

适用于 **Windows 10 / 11**。解压 Release 压缩包后可直接双击 `BiliOshi.exe` 启动；如需部署到 `%LOCALAPPDATA%\Programs\BiliOshi`、自动收紧数据目录 ACL 权限并注册系统登录自启守护任务，可执行：

```powershell
powershell -ExecutionPolicy Bypass -File .\Install-Desktop.ps1 -Activate
```

> [!TIP]
> 桌面端默认使用系统自带的 **Microsoft Edge WebView2 Runtime** 渲染；若运行在移除 WebView2 的精简版系统上，程序会自动无缝回退至内置的 **Tk 兼容界面**（也可通过 `--tk` 参数手动指定）。

### 方式二：从源码运行桌面端（需 CPython 3.11+）

仓库已提交预编译的前端生产资源，直接运行**无需安装 Node.js**：

```powershell
git clone https://github.com/craig9re5/BiliOshi.git
cd BiliOshi
python -m pip install -r requirements-desktop.txt
python tray_app.py --show
```

### 三步上手配置

1. **扫码添加账号**：点击直播总览账号标签旁的「+」，或点击左下角账号卡片进入账号管理，选择「添加账号」，使用手机端 B 站 App 扫码确认（无需安装浏览器插件或手工抓取 Cookie）。新账号默认只开启「仅开播提醒」，不自动看播、发弹幕或投币，并可通过四步「首次配置向导」选择自动化范围与关注主播。
2. **导入关注直播间**：在「直播总览」点击「添加主播」（支持房号、短号、UID 或直播间 URL）或「同步粉丝牌」勾选导入。新添加账号默认为空列表，不会自动挂机任何预设房间。
3. **计划与静默常驻**：点击账号标签行右侧的「账号计划」选择「仅开播提醒 / 自动观看 / 观看与互动」与每日签到，在左侧「设置」中调整细分开关与外观主题，或切到第三项「运行记录」按账号、房间、日期核对任务结果。直接关闭窗口不会中断后台任务，程序将最小化至系统托盘持续运行；完全退出请点击侧栏左下方的「退出应用」或托盘菜单中的「退出」。

<details>
<summary><strong>展开查看桌面端命令行参数与实例控制指令</strong></summary>

以下参数同时适用于打包后的 `BiliOshi.exe` 与源码入口 `python tray_app.py`：

| 参数 | 作用说明 |
| --- | --- |
| `--show` | 启动程序，或唤起已在后台托盘运行的实例主窗口 |
| `--tk --show` | 强制使用内置 Tk 兼容界面启动并显示窗口 |
| `--login` | 直接拉起 B 站二维码扫码登录流程 |
| `--command pause` | 向运行中实例发送控制指令：`pause` / `resume` / `check` / `show` / `exit` |
| `--export-diagnostic` | 离线打包脱敏且默认匿名化身份的诊断压缩包至数据目录 `exports/` |
| `--log-level DEBUG` | 临时将当前进程及子进程日志级别设为 `DEBUG`（亦可通过环境变量 `BILIOSHI_LOG_LEVEL=DEBUG` 设置） |

</details>

## 命令行工具

核心包 `bilioshi` **仅使用 Python 标准库**，支持 **Python 3.9+**，可在 Windows、Linux 与 macOS 下独立运行或接入定时任务。

首次使用运行 `setup_local_cookie.py` 录入凭证（终端输入不回显）；如需在 CLI 下执行直播点赞，可随后运行 `setup_live_like_cookie.py` 补充同账号请求上下文。

```powershell
# 1. 录入并校验登录态（Windows 使用 DPAPI；macOS/Linux 需先安装 bilioshi[secure-store]）
python setup_local_cookie.py
python scripts/check_auth.py

# 2. 开播状态探测、持续心跳挂机（下播自动退出）与单轮直播点赞
python scripts/heartbeat.py --check-only
python scripts/heartbeat.py --until-offline --mode stable
python scripts/heartbeat.py --likes-only

# 3. 粉丝牌点亮与弹幕签到（按服务端缺额发送，受每日 35 次预算约束）
python scripts/checkin.py --live-only

# 4. 视频与动态互动（视频默认仅点赞；投币 --coin 与收藏 --fav 需显式指定）
python scripts/videos.py --days 7
python scripts/videos.py --days 7 --coin --fav
python scripts/dynamics.py --days 7

# 5. 查看近 24 小时挂机日报与本机账号保护状态
python scripts/daily_summary.py --hours 24
python scripts/heartbeat.py --safety-status
```

可选将核心包安装为全局或虚拟环境命令：

```powershell
# macOS / Linux 如需保存加密凭证，请改用：python -m pip install ".[secure-store]"
python -m pip install .

bilioshi-heartbeat --help
bilioshi-checkin --help
bilioshi-videos --help
bilioshi-dynamics --help
bilioshi-summary --hours 24
```

所有 CLI 命令均支持 `--help` 查看完整参数说明，并支持 `--json` 输出结构化结果供外部脚本消费。

## 架构与安全

```mermaid
flowchart TB
    subgraph Entry["交互与入口层"]
        WebUI["WebView2 + React 离线界面"]
        TkUI["Tk 兼容回退界面"]
        CLI["Python CLI / 定时脚本"]
    end

    subgraph Host["应用协调与进程管理"]
        Bridge["pywebview.api 零凭证桥接"]
        AccHost["AccountHost / Engine 子进程调度"]
        Ctx["AppContext 显式运行作用域"]
    end

    subgraph Core["bilioshi 纯标准库业务核心（禁止反向导入外层）"]
        Watch["HeartbeatChain (X25Kn E/X) & 看播进度核验"]
        Tasks["DailyTaskRunner (点亮 / 弹幕 / WBI 点赞)"]
        Content["视频与动态完整分页互动"]
        Growth["Growth 每日亲密度采样"]
        Safety["Safety 异常熔断 · 跨进程预算 · HTTP 适配"]
    end

    subgraph Infra["本机安全与存储边界"]
        Secret["Windows DPAPI / 系统 Keychain"]
        Locks["OS 文件锁 · 跨进程弹幕节流"]
        Diag["SafeFormatter 日志脱敏 & 匿名诊断包"]
    end

    WebUI --> Bridge --> AccHost --> Ctx
    TkUI --> AccHost
    CLI --> Ctx
    Ctx --> Watch & Tasks & Content & Growth
    Watch & Tasks & Content --> Safety
    Safety --> Secret & Locks & Diag
```

### 安装根与账号根隔离存储

运行时数据保存在用户本地应用数据目录（Windows 默认 `%LOCALAPPDATA%\BiliOshi`，兼容旧版 `%LOCALAPPDATA%\LiveSupport`；Linux / macOS 默认 `~/.config/bilioshi`；可通过环境变量 `BILIOSHI_APP_DATA` 覆盖），绝不污染源码目录：

```text
%LOCALAPPDATA%\BiliOshi\
├── state\accounts.json          # 账号注册表（仅存公开昵称/UID/状态，不含任何凭证）
├── monitor-health.json          # 主进程与守护进程健康心跳
├── logs\                        # 主界面与守护进程脱敏日志（自动轮转）
├── exports\                     # 一键导出的匿名化诊断压缩包 (.zip)
└── accounts\
    └── uid-<mid>\               # 逐账号完全隔离的数据根
        ├── credentials.json     # DPAPI / 系统凭据库密封信封
        ├── members.json         # 该账号关注的直播间列表
        ├── settings.json        # 该账号的任务开关、运行模式与暂停状态
        ├── state\growth.json    # 近 90 天粉丝牌亲密度采样历史
        └── state\tasks\         # 按认证 UID + 房间 + 北京时间日期持久化的尝试额度
```

- **拒绝明文回退**：退出登录或移除账号时，系统会销毁加密凭证，但将任务额度与异常冷却记录保留在本地（`.retained`），防止通过反复重登绕过安全预算。
- **会话级代理策略**：B 站相关请求（API、扫码、头像）默认直连以减少异常出口风险（可通过环境变量 `BILIOSHI_BILIBILI_PROXY=system` 改为跟随系统代理）；GitHub Releases 自动更新、Cloudflare Worker 只读同步与 PushPlus 通知默认跟随系统/环境代理（可通过 `BILIOSHI_EXTERNAL_PROXY=direct` 强制直连）。程序不修改进程级代理环境变量或全局 `urllib` 状态。
- **安全反馈规范**：公开提交 Issue 时请使用「设置 → 导出诊断包」（或 `--export-diagnostic`），切勿上传 `credentials.json`、浏览器 Cookie、HAR 抓包或未脱敏的原始日志。

## 常见问题

<details>
<summary><strong>关闭主窗口后还会继续挂机吗？电脑睡眠唤醒后会不会误报异常？</strong></summary>

点击窗口右上角关闭按钮只会隐藏主界面，监控引擎继续在系统托盘后台静默运行；只有点击侧栏左下方的「退出应用」、托盘右键菜单的「退出」（或执行 `--command exit`）才会通知守护进程一并停止全部子进程。系统从睡眠/休眠唤醒后会自动获得心跳宽限期并平滑重连，不会立即误报心跳过期。

</details>

<details>
<summary><strong>切换账号需要重新扫码吗？最多支持多少个账号同时挂机？</strong></summary>

不需要重新扫码。每个已添加账号的加密会话独立保存在各自的 `accounts/uid-<mid>/` 目录下：点击账号标签可以随时查看任意账号的状态快照与成长记录（不改变后台任务）；也可以点击左下角账号卡片，在账号管理中选择「管理任务」独立配置各账号计划，或在二次确认后选择「仅挂此号」切回单账号直播监控（其他账号已开启的每日签到仍按原设置执行）。出于降低同网络出口关联风控的保守考量，同时挂机账号上限为 3 个。

</details>

<details>
<summary><strong>为什么有时会提示“看播进度未增长”或进入“账号保护暂停”？</strong></summary>

- 在「直播总览」选中房间，点「今日任务」旁的「仅核对进度」。窗口分别显示最近成功心跳、看播任务与今日亲密度的采集时间。打开窗口只读取本机监控状态，不发起重连或互动。**待更新**表示还没有可确认的数值，**+0** 表示本次查询明确返回零。
- 看播任务持续未增长时，程序同时核对经过时间和平台接受的心跳时长。基础观察窗口至少 30 分钟，有账号级进度记录时会延长观察。确认仍在开播且进度停滞后，同一次停滞至多重建一次心跳，每轮最多两次。连接恢复和任务增长会在「运行记录」中分开显示。
- 通过核对窗口的「查看运行记录」可直接筛选当前账号和直播间。默认显示近期事件，指定日期会按北京时间查找本机保留的日志和归档。
- 正在核验、自动重连后等待进度等情况会在详情中显示。连接连续重试到第 3 次、重连后仍未增长或需要处理上限时，系统托盘会提醒。一次检查发现同一账号的多个房间需要处理时，合并成一条通知。
- **账号保护暂停**：当接口返回频控（`429` / `-509`）、验证拦截（`-352` / `412`）、禁言或写请求超时结果未知时，程序自动熔断写请求以保护账号。频控结束后会自动恢复；验证或未知结果需在平台核对正常后，在「直播总览」详情页的「查看原因与恢复」入口、「账号管理」页或托盘菜单确认解除（常规“恢复挂机”按钮无法绕过安全保护）。

</details>

<details>
<summary><strong>修改了桌面设置后，需要手动重启程序吗？</strong></summary>

不需要。更改任务开关或运行模式（稳健 / 激进）会自动保存并即时同步到当前引擎与子进程；连续快速切换多个开关会自动合并写盘，尽量减少对在播连接的打断。

</details>

## 开发与构建

```powershell
# 1. 离线契约与安全回归测试（380+ 用例，全程禁止真实网络请求）
python tools/offline_test.py

# 2. 静态架构门禁（检查模块循环依赖、禁止 bilioshi 反向导入 desktop/scripts）
python tools/check_architecture.py

# 3. 公开仓库与待发布历史扫描（拦截凭证字面量、本机个人路径与违规运行时文件）
python tools/scan_public.py

# 4. 修改 desktop/webui/assets/js/*.jsx 后编译前端资源（需 Node.js 22+；--check 无需 Node）
python tools/build_webui.py
python tools/build_webui.py --check

# 5. Windows 真实窗口自检（Tk 控件冒烟测试 / WebView2 隔离合成数据端到端验收）
python tools/desktop_smoke.py
python tray_app.py --web-diagnostic build/webui-native-check.json

# 6. 打包单文件 Windows 桌面程序（生成 dist/onefile/BiliOshi.exe 与 build-info.json）
powershell -ExecutionPolicy Bypass -File .\build_desktop.ps1 -Mode onefile

# 7. 维护者生成/轮换发布签名密钥（将生成的私钥种子填入仓库 Actions Secret: BILIOSHI_SIGNING_KEY）
python tools/release_update.py --generate-keypair --update-public --save-private build/release-signing-key.txt
```

主分支推送自动触发跨平台（Ubuntu / Windows，Python 3.9–3.14）离线契约 CI；推送与 `APP_VERSION` 一致的 `v*` 标签会自动构建单文件 `BiliOshi.exe`、生成 Ed25519 签名的 `latest.json` 并发布 GitHub Release 供客户端静默更新。仓库内的 `.github/workflows/daily.yml` 仅支持手动触发（`workflow_dispatch`），需在自有 Fork 中自行配置 Secrets。

## 许可证

BiliOshi 采用 [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE)（source-available，授权范围不包含 Anthropic, PBC 及其关联方与 Claude 相关服务）；桌面端打包所含第三方开源组件的许可说明见 [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)。

本项目与哔哩哔哩（Bilibili）官方及其关联方无任何隶属或背书关系。
