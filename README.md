# 纸境 AR

网页 AR 创作与阅读平台。创作端 P11.9 支持识别图制作、GLB 模型与 HTML 课件、动画编辑、作品分组和发布管理。读者端 P11.8 支持图像识别、固定原位和体感环视。

## 在本机启动

使用 Node.js 24 和 pnpm 11。在仓库根目录执行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm start
```

打开 [本地创作台](http://127.0.0.1:8790/)。默认开发模式只供本机使用，不要把未认证的开发端口转发到公网。首次启动会在 `data/` 创建 SQLite 数据库，并加载示例草稿。保持服务运行，另开终端执行 `node prepare.js` 可导入六组示例。请在独立的本地数据目录试用。

通过作品库选择作品，或新建作品后导入识别图和模型。确认实宽及模型位置，保存后可在创作台预览。正式读者入口使用分组码或系统总码。手机访问摄像头需要可信的 HTTPS 环境。

## 代码与素材

- `server.js`、`auth.js`、`account.js` 和 `login.html` 提供服务端、账户和认证功能。
- `public/` 包含创作端、读者端、识别和空间定位代码、浏览器依赖及预编译 WASM。使用 Zig 和 `build.ps1` 可从 `native/` 重建 VIO 模块。
- `seed/`、`kit/`、`cards/` 提供启动和测试样例。第三方库的许可证随库文件保留。仓库的 MIT 许可不改变第三方依赖或素材的原有许可。
- `tests/` 包含自动化测试和定位验证记录。部分旧测试依赖早期导出版本或独立录像。
- `dist/` 保留离线测试所需资源、历史脚本和部署参考。历史配置使用示例域名。旧补丁、部署脚本和 `docs/README-P6.md` 仅供版本回顾。回放工具通过 `AR_VIDEO_10` 至 `AR_VIDEO_13` 读取用户自备录像的绝对路径。
- 数据库、管理员凭据、真实作品库、私人录像、已安装依赖和历史整包不随源码分发。

## 当前回归测试

需要桌面 Chrome。Windows 默认使用标准安装路径，其他环境可通过 `CHROME` 设置浏览器路径。旧的 `pnpm test` 属于单作品码时期，当前版本请使用以下测试。

```sh
node tests/works119.js
node tests/studio113.js
node tests/interaction114.js
node tests/trash115.js
node tests/motion118.js
node tests/catalog116.js
```

测试使用临时数据库或离线样例，不需要线上账号。设备相机、惯性传感器和微信内置浏览器的表现还需要真机验证。
