# Splice 原包封面

此功能默认关闭。macOS 版使用 Stack Studio 应用数据目录中的 `splice-covers/index.json` 启用。新安装时，可以在该文件中写入空对象 `{}` 并重启。移走该目录并重启即可关闭，已缓存的图片可以随目录一起迁移。应用数据目录位于 `~/Library/Application Support/studio.local.stackstudio`。

索引为 JSON 对象，键是 Stack Studio 的 `assets.content_hash`，值是 Splice 的原始包 ID。封面用原始包 ID 加 `.img` 后缀存放。此索引用于已迁移到 Splice 目录外的文件。为避免误匹配，生成索引时应先比对完整文件哈希或核实来源。应用不自动猜测已移动文件的来源。

音效列表优先读取音频的内嵌封面，并保留用户指定的文件夹封面。缺少封面时优先查询本地原包缓存。新增的 Splice 素材按音频完整路径在本机 Splice 数据库中只读查询。未缓存的原包图片仅从 Splice 的 Cloudinary 图片地址按需获取，禁用重定向。网络或数据库不可用时继续使用原有文件夹封面、同包内嵌图或默认图案。不会向 Splice 上传音频或文件名，也不会修改音频、Splice 数据库或账号。

本地索引和用户图片均不随源码分发。
