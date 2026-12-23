# Meshy 照片建模与自动绑骨

映场本机服务可以把一张人物照片交给 Meshy 生成带贴图的 GLB。作者可以先预览网格，再决定是否提交自动绑骨。**建模和绑骨分别计费。** 绑骨会新增一份带骨骼的 GLB，原模型仍可使用。详情见 [Meshy 绑骨说明](https://docs.meshy.ai/en/api/v2/rigging)。

## 接入前

- Windows 版本也能读取当前系统用户在本机保存的 DPAPI 加密凭据 `%LOCALAPPDATA%\Yingchang\meshy.dpapi`。环境变量优先。加密文件不随工程和源码分发。
- 也可在启动映场本机服务的进程环境中设置 `MESHY_API_KEY`，然后重启服务。请通过已有的密钥管理工具注入凭据，避免把密钥放进网页、剧本、工程、日志或命令历史。Meshy 支持给密钥设置月度额度，参见 [Meshy API 认证](https://docs.meshy.ai/en/api/authentication)。
- 在本机服务中打开工作台。若 `GET /api/avatars` 的 `providers` 包含 `meshy`，说明服务已读取配置。密钥是否有效、余额是否充足，仍取决于提供商。未配置时不会发起 Meshy 请求。
- 仅使用本人照片或获得授权的照片。建议选正面、光线均匀、完整露出头顶与双脚、双臂与躯干分开的单人照。工作台接受 PNG 或 JPEG，最大 5 MiB。Meshy 要求宽高均至少 32 像素，见 [图片建模参数](https://docs.meshy.ai/en/api/v2/image-to-3d)。
- 提交建模时，照片会由本机服务发送至 Meshy。提交绑骨时只发送对应的 Meshy 任务编号与骨架设置。单次下载最多 64 MiB，建议尽快下载并自行备份。

## 本机接口

所有请求必须同源，并带 `X-Ying-Client: studio` 请求头。POST 使用 `Content-Type: application/json`。下表中的 `id` 是本机返回的 UUID。请将它作为读取凭据保存，避免转发给他人。

| 方法与路径 | 用途 |
| --- | --- |
| `GET /api/avatars` | 查看可用服务列表 |
| `POST /api/avatars` | 提交 `{"provider":"meshy","name":"角色名","image":"data:image/png;base64,…"}`，`image` 需包含完整图片 |
| `GET /api/avatars/{id}` | 查询当前任务 |
| `GET /api/avatars/{id}/file` | 在任务成功后下载独立 GLB |
| `POST /api/avatars/{id}/rig` | 对已成功的 Meshy 原模型提交空 JSON 对象 `{}`，取得独立绑骨任务编号 |

两种提交均返回 HTTP 201，后续使用对应的本机编号查询或下载。下面是一份建模任务的模拟响应。

```json
{
  "id": "df1966d6-44c1-48cd-8d50-57b40be06a21",
  "provider": "meshy",
  "name": "小满",
  "kind": "model",
  "status": "running",
  "progress": 49,
  "retryAfter": 5
}
```

- `kind` 为 `model` 或 `rig`，分别表示原始网格和绑骨任务。
- `status` 为 `queued`、`running`、`succeeded` 或 `failed`。`progress` 为 0 到 100 的整数。等待时按 `retryAfter` 秒轮询，缺省为 5 秒。
- 成功后，`format` 为 `glb`，`fileUrl` 为同源下载路径，仍需工作台请求头。可选的 `expiresAt` 是 Unix 毫秒时间戳。过期后上游可能无法提供文件，参见 [Meshy 任务与结果](https://docs.meshy.ai/en/api/v2/tasks)。
- 失败时查看 `error`。下载失败可用原任务编号重试下载。刷新、查询和下载均不会再创建建模任务。

## 任务恢复和安全边界

服务端 SQLite 记录本机编号的摘要、服务与凭据的组合摘要、供应商任务编号、角色名和绑骨关联。此表不保存原图、密钥、本机编号原文或签名下载地址。保留同一数据目录和服务配置即可在重启后继续查询。更换密钥后，原密钥名下的任务无法通过新配置访问。

一次绑骨请求只能指向本机已有的 Meshy 原模型，不接受客户端指定的上游编号或资产地址。对同一模型重复提交会先检查已登记的绑骨任务，若仍在运行或已经成功，就返回该任务。只有上游明确返回失败或取消后，再次主动提交才会重新创建任务。单个服务进程内同时提交同一模型时，后一个请求返回 HTTP 409。

若网络在 Meshy 已受理请求、本机尚未登记任务时中断，无法保证再次提交不会产生额外费用。遇到这类超时请先在提供商后台核对记录。该服务面向受信任的本机工作台，部署到多人网络前还需加入用户鉴权和项目权限隔离。

## Meshy API v2 对应关系

- [图片建模](https://docs.meshy.ai/en/api/v2/image-to-3d) 调用 `POST https://api.meshy.ai/openapi/v2/image-to-3d`。使用 `meshy-7.5` 生成网格，`meshy-7` 生成贴图，采用 T 姿势，重拓扑目标约 3 万面，仅请求 GLB。
- [自动绑骨](https://docs.meshy.ai/en/api/v2/rigging) 调用 `POST /openapi/v2/rigging`。使用双足人形和 Mixamo 骨架。提取带骨骼的角色 GLB，独立的走路和跑步动画文件不会一并导入。口型、微表情和对话动作仍需相应驱动或动画资源。
- [查询任务](https://docs.meshy.ai/en/api/v2/tasks) 统一使用 `GET /openapi/v2/tasks/{id}`。按任务类型读取 `output.model_urls.glb` 或 `output.rigged_character_glb_url`。下载前重新查询响应，仅接受 `https://assets.meshy.ai` 的签名地址。下载请求不携带 API 密钥，不跟随重定向，也不会把签名链接返回前端。

## 离线回归

在包含测试源码的工作目录运行以下命令。测试仅访问临时本机服务，使用模拟响应和临时数据库，不读取真实账户密钥。

```sh
node --test meshy-api.test.cjs avatar-api.test.cjs server.test.cjs
```
