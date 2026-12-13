# 禅意鱼缸

写下此刻，选一个心情，换来一个随机物件沉入鱼缸，然后放下。

- 在线使用：https://1996koyama-create.github.io/yugang/ （手机浏览器打开后“添加到主屏幕”）
- 所有内容只保存在你自己的设备上（IndexedDB），没有账号、不上传服务器。
- 测试开关：网址后加 `?debug`，可切换时段、快进时间。

## 结构
- `src/`：源码（app.js 是全部逻辑，index.html 是页面，sw.js 是离线缓存）
- `docs/`：打包后的成品，GitHub Pages 从这里发布
- 修改后运行 `npm i && npm run build`，会重新生成 `docs/`（图标用 `python3 tools/icon.py docs/icons` 生成）
