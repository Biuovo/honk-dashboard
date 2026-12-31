# Honk Dashboard

给 OpenWrt + Honk 使用的清晰、现代管理面板。采用 Vue 3 + TypeScript + Vite，构建后为纯静态文件，由 Honk 在 `:9099/ui/` 直接提供，路由器不需要 Node 或额外端口。

## 主要功能

- 总览：紧凑实时流量趋势、累计构成圆环，下方切换按连接、按规则、按出口累计查看明细。
- 代理与节点：策略组展开、当前节点高亮、节点切换、单组或全部测速。
- 连接：搜索、协议筛选、排序、详情展开、断开。
- 规则：当前路由规则、DNS 规则、离线路由模拟。
- DNS：诊断查询、缓存查看/删除/清空、客户端解析日志。
- 日志：原生 SSE 结构化日志流、等级/模块筛选。
- 外观：12 套主题配色，支持浅色、深色和手机布局。

默认主题为 Apple 简约，另含石墨、薄荷、落日、薰衣草、Rosé Pine、Catppuccin、Nord、Arco Design、Semi Design、Ant Design 和 Kary。

所有模块按 `GET /api/v1/capabilities` 决定是否显示，缺失能力不会伪造数据。

总览排版以可读性为先：紧凑展示实时吞吐与状态摘要，把更多空间留给连接、规则和出口明细，避免“大卡片装小字”。

总览累计账本以 Honk 运行累计流量为准。按官方 doona 的同一口径，取路由命名的 `group` / `builtin` 行，排除重复的 `node` 行；所有路由出口逐条列出，不折叠成“其他”。真实未归属差额才单列。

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
