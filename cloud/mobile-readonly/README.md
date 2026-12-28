# BiliOshi 手机只读看板（Cloudflare Workers + KV）

这套方案让电脑端 BiliOshi 定时把**脱敏后的只读状态 JSON**（不包含任何 B 站 Cookie 或敏感凭据）推送到你自己的 Cloudflare Worker，手机浏览器打开即可随时查看，**零服务器费用、不占用手机 VPN 槽位**。

## 5 分钟一次性部署步骤

### 1. 创建 KV 命名空间
1. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/)。
2. 左侧菜单进入 **Storage & Databases → KV**，点击 **Create a namespace**，名称填 `bilioshi-readonly`（任意均可）。

### 2. 创建并部署 Worker
1. 左侧菜单进入 **Workers & Pages → Create → Create Worker**（选择从 Hello World 模板创建）。
2. 部署后点击 **Edit code**，将仓库里的 [worker.js](./worker.js) 全文粘贴覆盖，点击 **Deploy**。

### 3. 绑定 KV 与读写口令
进入该 Worker 的 **Settings**：
1. **Bindings → Add binding → KV Namespace**：
   - Variable name 必须填 `BILIOSHI_KV`
   - KV namespace 选择第 1 步创建的 `bilioshi-readonly`
2. **Variables and Secrets → Add**（建议都选 **Secret** 类型，**必须使用高熵随机字符串，Worker 启动校验至少 16 位**）：
   - `WRITE_TOKEN`：仅填到电脑端 BiliOshi，用于上传快照
   - `READ_TOKEN`：仅在手机浏览器首次打开网页时输入，用于只读查看

> 读写口令分开后，即使手机端 `READ_TOKEN` 泄露，也无法篡改数据、看不到 B 站 Cookie，更无法控制电脑；在 Cloudflare 后台修改即可立即作废旧会话。
>
> Worker 内置的失败限流保存在单 isolate 内存中，只能防御单点慢速爆破；如需跨边缘节点严格限流，建议在 Cloudflare 控制台为 `/api/login` 和 `/api/snapshot` 配置 Rate Limiting 规则。

### 4. 在电脑端 BiliOshi 开启同步
1. 打开 BiliOshi 桌面端 **设置 → 应用设置 → 手机只读同步**。
2. 打开 **启用云端只读同步**，填入 Worker 的 HTTPS 地址（如 `https://bilioshi-ro.你的子域.workers.dev`）和刚才设置的 `WRITE_TOKEN`。
3. 点击 **保存配置**，再点击 **立即同步** 验证推送成功。

### 5. 手机端访问
1. 用手机浏览器直接打开你的 Worker 地址，输入 `READ_TOKEN` 即可看到多账号概览、每日签到、直播间/粉丝牌进度和近 7 日亲密度。
2. iOS Safari 可点「分享 → 添加到主屏幕」，Android Chrome 可点「菜单 → 添加到主屏幕」，之后就像普通 App 一样一点即开。

## 常见问题
- **免费额度够用吗？** Cloudflare Workers 免费版每天提供 10 万次请求，KV 免费版每天 10 万次读 / 1000 次写。BiliOshi 仅在状态发生变化或超过 15 分钟保活时才写入 KV，每天通常只有 100–300 次写入。
- **国内部分网络 `workers.dev` 访问慢或打不开怎么办？** 如果你有闲置域名托管在 Cloudflare，可在 Worker **Settings → Domains & Routes → Add → Custom Domain** 绑定一个子域名（如 `status.你的域名.com`），随后在 BiliOshi 设置里改一下 Worker 地址即可，无需改任何代码。
