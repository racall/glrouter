# GLRouter · GL-MT3600BE

在原厂 GL 管理面板上安装 Carbon 界面、个性化和 sing-box。安装器在路由器本机运行。无需电脑端安装包、GitHub 账号或预装其他脚本。

## 一条命令安装 v1.0.7

仅供 **GL-MT3600BE 原厂 4.9.2 CN** 新机，内核 5.4.281，aarch64_cortex-a53。先完成原厂初始化并设置管理员密码。以有线 WAN（eth0）联网，保留默认 LAN 192.168.8.1/24 和 br-lan。从 LAN 口或受信任的本地 Wi-Fi 通过 SSH 以 root 登录路由器，粘贴整行。

```sh
f=$(mktemp /tmp/glrouter.XXXXXX) && curl -qfL --proto '=https' --proto-redir '=https' https://github.com/racall/glrouter/releases/download/v1.0.7/install.sh -o "$f" && echo "45fe071239e99653644675033863a871f6848bf51aa911d512750ad497bde1ba  $f" | sha256sum -c - && sh "$f"
```

- 需要能通过 IPv4 和 HTTPS 访问 GitHub、Release 资源、raw.githubusercontent.com 及 codeload.github.com。校准时间，预留约 160 MiB 可写空间、110 MiB 可用内存及 65 MiB 临时空间。
- 必须通过只读固件文件指纹、组件、端口及原厂入口检查。已有 GLInjector、GLRouter、iStore、OpenClash 等冲突项时会停止。不要在现有定制设备上执行或绕过检查。
- 默认自动安装。想先检查，可在命令末尾加空格和 `menu`，选择预检、仅下载验证、安装或检查已安装服务。也可直接追加 `check`、`verify`、`install` 或 `status`。其中 `verify` 仅在临时目录准备和校验资源，不代表新机安装条件全部通过。
- 首段脚本及定制包按 SHA-256 固定版本。脚本在路由器上校验上游包和规则，在写入前完成下载。请保持供电，等待「安装成功」。不刷机，无需整机重启。

## 首次使用

1. 刷新 [原厂管理地址](http://192.168.8.1/)，登录后打开「代理 → 订阅与节点」。首次安装只有默认配置和四份分流规则，没有节点、订阅、旧机密码或密钥。API 密钥在本机随机生成。
2. 可粘贴节点、导入本地文件或读取公网 HTTPS 订阅。首次读取订阅、解析域名需明确允许使用当前网络，可能暴露真实公网出口。订阅要求直接返回内容，不跟随跳转。订阅和节点链接以明文显示，请勿分享含凭据的截图。仅保存所选节点，不保存订阅地址。AnyTLS 支持 Clash YAML 和 Base64 节点订阅。即使订阅请求跳过证书校验，导入器仍会要求验证服务器证书。[sing-box 自 1.6.0 起已移除 ShadowsocksR](https://sing-box.sagernet.org/deprecated/)，因此跳过 SSR 条目，仍可导入兼容的 Shadowsocks 节点。默认选中全部可导入节点，支持清空和全选。订阅限 512 KiB 和 1500 条记录。每份正式配置限 128 KiB，不再按 40 个节点截断。
3. 请把可用节点放在首位。首次保存会检查全局、规则和直连模式，**确认开启前保持原厂联网**。确认后使用第一个节点、全局模式并启用开机自启。校验配置不代表节点可以联网。请实测网页、DNS 和控制面板。
4. 「核心管理」支持检查和手动更新适配核心、显示下载进度、确认切换配置。「配置编辑」打开时格式化正式配置，策略字段受保护。「控制面板」使用现有管理员登录态。首次打开若显示 Connect，使用当前站点的默认连接即可。
5. 全局模式下受管流量走所选节点。规则和直连模式可能显示真实出口。手动点击「关闭」并确认「关闭并直连」会停止核心、关闭自启并解除断网保护，设备将使用真实公网出口。核心意外停止或更新失败时保留断网保护。此方案限制受管 IPv6 外网转发，部分实时通信和多 WAN、VPN 等组合未经验证。请勿更改默认网段或叠加其他透明代理。

## 状态与诊断

- 设备总览的「系统资源 → 进程」只读显示进程名、PID、整机 CPU 占比、常驻内存和运行时长。同名进程默认合并，点击展开，搜索 PID 自动展开。组内 CPU 按进程求和。仅在全部进程提供 PSS 时按比例合计共享内存，否则显示「RSS 合计」。RSS 会重复包含共享页，不能据此推算整机用量。组内使用原始值求和后再取小数，整机单独按可用内存计算。点击 CPU 或内存圆环可直接按对应列排序。仅在弹窗打开并且页面可见时每 3 秒刷新。首轮没有 CPU 差值，不读取进程参数或环境变量。
- 「订阅与节点」列出当前配置的生效节点。节点列表显示最近 5 分钟内已有的测速结果。
- 登录后页面可见时，通过当前节点向 `https://www.gstatic.com/generate_204` 检测 HTTPS 连通性。成功缓存 30 秒，失败约 10 秒重试，不直连补测，不批量测速。直连模式不探测。侧栏绿点表示核心运行且当前节点测通，灰点表示节点未测通或未接入，红点表示核心已关闭。空心圆表示正在检测或无法读取状态。「当前线路」的延迟来自相同的测试，单位为毫秒。
- 断网保护和未应用的配置单独提示。解除保护仍需确认。配置编辑器在没有修改或超过大小限制时禁用保存。
- v1.0.7 将 FakeIP 服务器和 Global、Rule 两条策略写入正式 config.json，在「配置编辑」里搜索 fakeip 可查看。全局和规则模式下，局域网经路由器 DNS 请求的公网域名 A 记录返回 198.19.0.0/16 中的虚拟地址，TTL 为 30 秒。保留局域网名称、反向查询和原规则模式的广告拦截。原有分流仍有效。直连模式和路由器本机使用真实解析。本机在全局模式下经节点查询。客户端自带加密 DNS 可能绕过路由器解析。切换模式或关闭代理后，客户端可能要等旧缓存失效。域名映射保存在本机私有目录的 video-cache.db 中，请勿对外分享该文件。未调整 UDP、STUN、无线信道和共享服务策略。

## 改动范围

- 保留 GL 登录、网络和安全菜单。整合系统导航，隐藏高级设置和流量控制等入口。关闭固件自动更新，手动升级前请先回退。
- 单独下载并适配 VMatrices GLInjector 3.0.6-7，使用本地示例背景，移除 LuCI 登录绑定，保存个性化时保留 Carbon 和代理入口。无需先运行第三方工具箱。
- 移除 GoodCloud 菜单，禁用已登记的云服务、DPI、统计、家长控制、Tailscale 和 ZeroTier 启动项，阻止热插拔事件重新启动 DPI。如果原厂首次开机已安装 netifyd，会备份配置并停用该服务。保留共享的原厂文件。不另装 iStore、OpenClash、ttyd、LuCI、Argon 或文件传输插件。不改管理密码、Wi-Fi、时区、软件源或固件名称。
- 设置、选择和启动项保存在可写分区。普通重启按原有开关恢复。恢复出厂、刷机、升级固件不在此保证内。

## 恢复

仅适用于本安装器成功安装的新机。由本地 LAN 登录，关闭其他管理操作，执行下列命令将停止代理、解除保护、恢复原厂联网与管理入口，并恢复安装前的升级设置。

```sh
sh /etc/glrouter-restore/rollback restore
```

安装写入阶段的可捕获错误会尝试自动回退。如果安装意外中断且已存在有效快照、尚未标记成功，可执行 `sh /etc/glrouter-restore/rollback`。请保护 `/etc/glrouter-restore` 中的私有副本，可能含节点、密钥和个性化图片。保留回退目录时会阻止重新安装。该快照覆盖本脚本修改的项目，不能替代整机备份或断电救援。

## 验证与构建

- 已在同型号设备上对照原厂只读分区，使用隔离网络测试空配置、首次启用和清空临时目录后重建。已在独立网络、原厂只读分区的可写副本中使用真实 nginx、UCI 和核心安装包跑通安装、个性化保存、重复安装拦截及手动恢复。该测试用离线缓存替代外网下载，模拟了初始化后的网络参数和可选服务。故障回退与保留新增防火墙规则另用隔离副本和模拟服务验证。浏览器模拟首次导入流程。未在第二台全新设备上完整实装及断电重启。
- 源码构建使用 Node.js，执行 `npm ci && npm test && npm run bundle`。输出位于 `out/`。若自行发布，需同步修改版本、下载地址及校验值。本页命令只对应官方仓库的本次发布文件。

## 上游与参考

参考 [wukongdaily 的 MT3600BE 工具箱](https://github.com/wukongdaily/gl-inet-onescript/blob/592161ecbea1132722d2c3f1dfc635cacab6431d/mt3600.sh) 和[公共函数](https://github.com/wukongdaily/gl-inet-onescript/blob/592161ecbea1132722d2c3f1dfc635cacab6431d/lib/lib-common.sh) 的分项操作与插件来源。安装器不执行第三方工具箱。原厂界面从新机自身读取。

运行时下载 [GLInjector](https://github.com/VMatrices/glinjector/releases/tag/v3.0.6)、[sing-box 1.14.13](https://github.com/SagerNet/sing-box/releases/tag/v1.14.13)、[sing-box-dashboard](https://github.com/SagerNet/sing-box-dashboard/tree/32dbf1c247447a3bfd972c9f545c661ae12e7e56)、[sing-geosite](https://github.com/SagerNet/sing-geosite) 和 [sing-geoip](https://github.com/SagerNet/sing-geoip)。初始规则版本见 `rules.lock.json`。界面色彩变量改编自 [luci-theme-carbon](https://github.com/mrjoechen/luci-theme-carbon)，并使用 Lucide、js-yaml 和 Monaco Editor。相关许可随源码或构建包附带。
