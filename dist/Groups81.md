# 纸境 AR P8.1 分组二维码

## 升级已有的 P7 / P8 创作台
在 1Panel 中将 AR-P81-Groups.zip 上传到 /opt/paper-ar-p7/，打开终端。以下命令在解压前短暂停服备份，请选用低峰时段。

```sh
cd /opt/paper-ar-p7 || exit 1
unzip -t AR-P81-Groups.zip && docker compose stop paper-ar &&
tar -czf "backup-p81-$(date +%Y%m%d-%H%M%S).tar.gz" runtime data &&
unzip -o AR-P81-Groups.zip
docker compose start paper-ar
docker compose ps
```

若备份或解压报错，请核对报错并确认容器已恢复运行。压缩包只覆盖 runtime 下的程序文件，已有的 data、账号和站点配置仍然使用。首次启动时自动创建两张分组数据表。在原站点使用 /ar7/ 的整段代理配置时无需改动代理。

## 创建与使用
1. 打开 https://ar.example.com/ar7/studio/ 登录，按 Ctrl + F5 强制刷新。
2. 点顶部「作品分组」，首次打开可直接填写名称，后续点「＋ 新建分组」。
3. 勾选需要的作品，点「创建分组」。右侧可下载 PNG 或打开扫码页。可以先创建空分组，取得二维码后再添加内容。
4. 同一作品可以加入多个分组。要移除作品，取消勾选后保存，不会删除作品。
5. 分组名会显示给扫码者。只有已发布的版本能被识别。新增、移除、发布或回滚后，重新打开扫码页即可取得最新名单。
6. 二维码绑定分组 ID，改名和修改内容不换码。请保持原域名、/ar7/ 路径和数据库可用。分组仅限制该入口的图卡识别范围，作品仍可从通用码和单作品码访问。
7. 印刷前用实际手机验证分组名、组内图卡和一张组外图卡。建议每次拍全一张图卡。
