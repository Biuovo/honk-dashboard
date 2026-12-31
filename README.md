# Honk Dashboard

给 OpenWrt + Honk 使用的清晰、现代管理面板。采用 Vue 3 + TypeScript + Vite，构建后为纯静态文件，由 Honk 在 `:9099/ui/` 直接提供，路由器不需要 Node 或额外端口。

## 主要功能

- 总览：大流量趋势图，下方统一切换按连接、按规则、按出口累计查看流量明细。
- 代理与节点：策略组展开、当前节点高亮、节点切换、单组或全部测速。
- 网络管理：实时连接、路由规则、DNS 诊断、运行日志和配置维护。
- 外观：12 套主题配色，支持浅色、深色和手机布局。

默认主题为 Apple 简约，另含石墨、薄荷、落日、薰衣草、Rosé Pine、Catppuccin、Nord、Arco Design、Semi Design、Ant Design 和 Kary。

## 安装或更新

在运行 Honk 的 OpenWrt 路由器 SSH 终端（root）执行：

```sh
wget -O /tmp/honk-dashboard.tar.gz https://github.com/Biuovo/honk-dashboard/releases/latest/download/honk-dashboard.tar.gz \
 && mkdir -p /tmp/honk-dashboard \
 && tar -xzf /tmp/honk-dashboard.tar.gz -C /tmp/honk-dashboard \
 && sh /tmp/honk-dashboard/install-on-router.sh
```

完成后打开 `http://<路由器IP>:9099/ui/` 并强制刷新。安装器会备份旧界面和 Honk 配置，验证失败会自动回滚。

## 本地开发

```sh
pnpm install
pnpm dev
pnpm build
```

模拟后端与浏览器测试：

```sh
python tests/mock_honk.py
# 另一个终端执行 pnpm preview，然后：
node tests/e2e.mjs http://127.0.0.1:5174/ tests/screenshots
```

项目地址：https://github.com/Biuovo/honk-dashboard

MIT License。
