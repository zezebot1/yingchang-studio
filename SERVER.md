# 映场本地服务

## 数字人生成与结果回传

启动服务前将 `YING_AVATAR_URL` 设为公司任务集合地址（HTTPS，本机回环地址可用 HTTP）。如需鉴权，设置 `YING_AVATAR_KEY`。地址不包含查询串或账号信息。服务端用 Bearer 鉴权。可选 `TRIPO_API_KEY` 开启 Tripo 的图片建模通道。上述配置独立于 `YING_LLM_URL`、`YING_LLM_KEY` 和 `YING_LLM_MODEL`，改变环境变量后需重启本地进程。未配置时仍可通过网页手动转交或本机导入。请勿将密钥放进 HTML 或剧本。

### 浏览器访问映场

数字人相关请求均需同源并携带 `X-Ying-Client: studio`。任务编号是本机访问凭据，不要分享。请求正文使用 JSON。

| 路径 | 用途 |
| --- | --- |
| `GET /api/avatars` | 返回 `providers` 数组。仅含已配置的 `company` 和／或 `tripo` |
| `POST /api/avatars` | 请求字段为 `provider`、`name`、`image`。图片是 JPG 或 PNG 数据 URL，解码后最多 5 MiB |
| `GET /api/avatars/{id}` | 返回 `id, provider, name, status, progress`。成功后另含 `fileUrl, format` 及可选 `driverId` |
| `GET /api/avatars/{id}/file` | 从指定上游取回最多 64 MiB 的资产，不向浏览器发送签名地址或密钥 |

### 公司需要实现的接口

| 请求 | 约定 |
| --- | --- |
| `POST {YING_AVATAR_URL}` | 接收 JSON `{"name":"林岚","image":"data:image/jpeg;base64,…"}`，返回 `{"id":"job_01","status":"queued","progress":0}` |
| `GET {YING_AVATAR_URL}/job_01` | 返回 `{"id":"job_01","status":"succeeded","progress":100,"format":"3dgs","driverId":"lan_01"}` |
| `GET {YING_AVATAR_URL}/job_01/file` | 返回原始高斯或网格文件。建议使用 `application/octet-stream` 或 `model/gltf-binary` |

状态可取 `queued, running, succeeded, failed`，进度为 0 到 100。成功格式取 `3dgs` 或 `glb`。编号只含字母、数字、下划线或短横线，长度上限 300。自研专有资产附上 `driverId`，由公司的 `sevenBridge.mount(container, actor)` 使用该编号加载。`speak` 负责语音、口型和表情，`act` 播放相应动作，均需响应中断并在实际播放结束时兑现。加载器协议见 `bridge.js`。通用网页预览支持二进制高斯 PLY、SPLAT 和自包含 GLB，无法解码私有文件时只允许交给驱动。

Tripo 通道使用[文件上传](https://developers.tripo3d.ai/en/docs/files)、[图片建模](https://developers.tripo3d.ai/en/docs/generation-image-to-model/standard)和[任务查询](https://developers.tripo3d.ai/en/docs/task-query)三个步骤。账号的 Studio 网页与 API 分开接入。下载前重新取得签名地址，建议生成完及时下载。账号或任务端点切换后，旧任务的本地查询可能会失效。

### 即兴支线协议

只有开放即兴场景的请求会提供 `detour`，包含 `phase, title, aim, beat, turn, returnTo`。`available` 阶段可以返回 null，或由模型返回 `{"step":"open","title":"灯下的纸条","aim":"核对日期","beat":"两人把旧票根举到灯下。"}`。后续 `active` 阶段可以 `continue`、`return` 或选择真实可用出口。`closing` 阶段必须显式 `return`。打开与继续时 `branchId` 为空，收束时的回复应带回尝试结果。主动收束会关闭本轮出口、状态修改和动作选择。模型只可提出候选动作和允许的状态变化，不能生成新的可执行代码、永久节点或额外权限。



本地服务将多份工程和各次保存的版本写入 SQLite。剧本编排与排演时的角色对话可选用同一套模型配置。所有接口共用工作台地址，服务只监听本机的 `127.0.0.1`。

## 启动与停止

请在解压后的源码目录打开终端，使用 Node.js 22.13 或更新版本。服务和后端测试只使用 Node 内置模块。第一次启动前，如果目录里没有 `yingchang.html`，先执行 `node build.cjs`。

```powershell
node server.cjs
```

在浏览器中打开 [映场工作台](http://127.0.0.1:4173/)。终端需在使用期间保持运行。按 Ctrl+C 停止服务。

直接打开 `yingchang.html` 时也能导入剧本、排演、使用浏览器的 IndexedDB 草稿与本机版本，还可以手填模型接口直连。通过上述服务地址打开时，另可使用 SQLite 工程库和服务端代转的编排接口。两种打开方式的浏览器存储分开，切换前可导出完整工程，再从项目库导入。

端口冲突时可以运行以下命令。请使用终端输出的地址，端口改变后，浏览器的本地草稿也会分开存放。

```powershell
$env:PORT = '4174'
node server.cjs
```

## 工程、历史和备份

- 默认数据库位于服务脚本旁边的 `data/yingchang.sqlite`。可在启动前设置 `YING_DATA_DIR` 指向其他本机目录。相对路径从启动命令的工作目录解析。
- 每次保存有效工程都会产生完整快照，包括工程、剧本原文、原文对应信息、节点位置以及已上传的分镜图片。相同的图片也会随版本重复存储。两个窗口从同一版本保存时，仅先提交的一份生效。收到冲突提示后，请先保留当前草稿，再打开最新版本比对。
- 归档会将工程及其历史从列表和读取接口隐藏，数据库继续保留这些内容。当前没有恢复归档或永久删除的接口。
- 备份前请停止使用该目录的所有映场服务，复制完整数据目录。恢复时将 `YING_DATA_DIR` 指向备份的副本。视频素材、浏览器草稿与排演记录还需单独保管。
- 数据库以明文保存在本机。请将目录放在有访问控制的位置。本服务没有用户登录和团队权限，其他本机程序也可能访问接口。请勿将其代理到公网。

## 可选的剧本编排

在“导入剧本”中选择“大模型编排”，确认界面显示的目标服务，再点击“发送并编排”。两种调用方式都只在主动发送时提交本次编排需要的原文、角色信息、编排要求和可用动作信息。场景分镜图片与动作视频不会随编排请求发送。请确认这些文字可以提交给所选服务。

- **浏览器直连**　手填完整地址、模型名和可选密钥。接口需允许浏览器跨域请求。直接打开 HTML 时，有些接口会拒绝来自本地文件的请求。可以改用服务端代转。远端直连要求 HTTPS。
- **工作台服务代转**　服务启动时读取下表中的环境变量。修改配置后请重启。密钥只由本机服务发送给指定模型服务，浏览器无需输入。未配置模型时，SQLite 工程库仍可正常使用。

| 变量 | 含义 |
| --- | --- |
| `YING_LLM_URL` | 自行指定的、兼容 OpenAI Chat Completions 的完整 HTTP 或 HTTPS 地址，含末尾的 `/chat/completions` 路径。远端服务请使用 HTTPS |
| `YING_LLM_MODEL` | 该服务提供的模型标识 |
| `YING_LLM_KEY` | 可选的访问密钥。配置后通过 Bearer 请求头发送。使用无需密钥的本机服务时留空 |

可以直接在进程环境中提供以上变量。以下 PowerShell 示例通过交互方式读取密钥。按回车可跳过密钥。完成后会清除当前会话中该示例使用的密钥变量。

```powershell
$env:YING_LLM_URL = Read-Host '完整模型接口地址'
$env:YING_LLM_MODEL = Read-Host '模型标识'
$secret = Read-Host '访问密钥，可留空' -AsSecureString
try {
  $env:YING_LLM_KEY = [System.Net.NetworkCredential]::new('', $secret).Password
  node server.cjs
} finally {
  [Environment]::SetEnvironmentVariable('YING_LLM_KEY', $null, 'Process')
  $secret.Dispose()
}
```

后端不会自动切换供应商，不跟随重定向，不记录请求正文，也不会把配置密钥写入数据库。请勿把密钥写入剧本或工程文本。

模型返回的剧本先经过 `model.js` 解码和工程校验。结果供编辑器检查，调用编排本身不会保存工程。剧本编排最长等待 120 秒。未配置或连接失败时，工程库仍可使用。

编排请求可增加布尔值 `expandRoutes`，仅在设为 true 时引导模型扩写同一章内不同经历和跨章回响。原稿中的支线和到访要求也可通过本地解析保留。

## 排演中的角色对话

调用 `POST /api/perform` 时，工作台把玩家这次输入、当前场景和可选出口、指定状态及最近的对话发送到指定模型。请在启用前向玩家说明这些数据的用途。该接口不读取工程库，不保存玩家对话，也不自动更新剧情。

例如，角色问“要一起听这盘带子吗”，玩家提出“我们先做个备份”。角色可以继续商量怎么备份，让玩家有机会补充细节。只有玩家确实同意一起听时，才应选择已配置的播放出口。

| 请求字段 | 内容 |
| --- | --- |
| `actor`、`chapter`、`context` | 角色、当前场景名称、当前场景的台词。三者均为字符串 |
| `goal`、`facts` | 角色本场目标与已知事实，允许空字符串 |
| `mode`、`input` | 模式 `guided` 或 `free`，以及玩家本轮表达 |
| `options` | 当前可用出口，最多 200 个。每项包含 `{id,name,example,line,emotion,action}`，action 是动作名，无动作时填空字符串。目标场景设有支线时另含 route 字符串，最多 60 字。条件未满足的出口不会发送 |
| `history` | 由早到晚的最多 12 轮 `{input,line,chapter}` |
| `values`、`pulse` | 当前最多 200 项状态 `{name,value}`，名称唯一，值为有限数字。pulse 只能填写其中一个状态名或空字符串 |

以上请求字段都要提供。没有历史、出口或状态时用空数组。基础响应为 `{line,emotion,branchId,delta,reason}`。line 是可直接朗读的台词，emotion 是表演情绪，reason 为简短的意图说明。模型省略 reason 时由程序补充中文标签。

在 `guided` 和 `free` 模式下，均可提供可选 `gestures` 数组。每项为 `{id,label}`，最多 12 项。只发送起止姿态都匹配的候选动作。模型可返回一个 `gestureId`，省略或为 null 表示不额外选动作。

| 动作字段 | 留在原场时 | 选中出口时 |
| --- | --- | --- |
| 未提供候选动作 | 只说话 | 只执行原有分支动作 |
| 仅提供 `gestures` | 可以选一个名单内动作 | 不允许另选动作 |
| `gestures` 非空且 `autoMotion:true` | 可以选一个候选动作 | 仅在出口的 action 为空字符串时可选一个候选动作 |

若由公司 SDK 提供 `window.sevenBridge.perform(data,signal,outputSchema)`，可直接返回同样的对象。接口收到的是经过校验的请求副本。直接返回的建议和服务端响应都必须通过 `PerformanceAI.proposal`，再由客户端核对实际工程。只需在生成台词时选一次动作，执行由工作台负责。

| 模型建议 | 允许的 delta |
| --- | --- |
| `branchId` 是本轮 options 内的编号 | 只能为 0。剧情去向和状态变化由调用方按已有出口查找 |
| `branchId` 为 null，留在当前场景，模式为 `guided` 或未指定 pulse | 只能为 0 |
| `branchId` 为 null，模式为 `free`，且指定了 pulse | 可建议该状态变化 −1、0 或 +1 |

接口仅返回建议。实际引擎需根据发起本轮对话时的场景再次确认出口和状态，丢弃被打断或已过期的回复，待语音及约定动作完成后才提交变化。服务端限制了模型能返回的字段和数值。台词是否符合剧情、玩家含义是否判断准确，仍需要编剧与试玩者核对。

服务端对话调用最长等待 24 秒，客户端断开也会取消上游请求。浏览器直连与服务端共用 `runtime-ai.js` 的 `validate(input)`、`requestBody(input, model)` 和 `decode(response, input)`。遇到非法出口、任意写入指令、工具调用、额外字段、无效数值或不完整回复时，本轮校验失败。

### 约束模型输出

工作台会按本轮已开放的选项生成 JSON Schema，并作为 `perform` 第三个参数提供给公司接口。兼容模型服务可在启动前设置 `YING_STRUCTURED_OUTPUT=1`，仅对排演请求发送 `response_format.json_schema`。浏览器直连可在界面勾选严格结构化输出。默认关闭，仍有提示词和输出合法性检查。

常规返回 `line`、`emotion`、`branchId`、`delta`、`reason`。请求带有 `detour` 时按上方协议提供该字段。有动作候选且采用严格结构化输出时还需要 `gestureId`，不选则传 null。运行时继续核对组合关系，尤其是已绑定的分支动作和即兴状态权限。工作台服务只校验当前请求内的建议，正式多人服务需要用服务器保存的历史重新判定到访条件。

## 接口约定

写操作（POST、PUT、DELETE）请加 `X-Ying-Client: studio` 请求头。带正文时使用 JSON。若请求带 Origin，必须与工作台所在地址一致。接口拒绝外部来源，未开放跨域访问。单个请求正文和模型回复各以 8 MiB 为上限。

| 请求 | 输入或结果 |
| --- | --- |
| `GET /api/status` | 返回 `{model, ready}`。ready 仅代表已配置模型和地址，不发探测请求 |
| `GET /api/projects` | 返回 `{projects:[{id,title,revision,updatedAt}]}`，最近保存的在前 |
| `POST /api/projects` | 提交 `{project,source,sources}`。成功时返回 HTTP 201 和第一版快照 |
| `GET /api/projects/:id` | 返回最新快照 |
| `PUT /api/projects/:id` | 提交 `{project,source,sources,revision}`，revision 填当前版本号，成功返回新快照 |
| `GET /api/projects/:id/versions` | 返回 `{versions:[{revision,updatedAt,title}]}`，按版本倒序 |
| `GET /api/projects/:id/versions/:revision` | 读取指定版本的快照，读取不会覆盖当前版本 |
| `DELETE /api/projects/:id?revision=当前版本号` | 归档成功返回 `{"ok":true}` |
| `POST /api/arrange` | 提交 `{text,title,actor,actorId,actions,instruction}`，返回 `{project,sources,warnings}` |
| `POST /api/perform` | 提交本轮角色对话请求，返回 `{line,emotion,branchId,delta,reason}`，可选 `gestureId` 及 `detour` |

快照字段为 `{id,revision,updatedAt,project,source,sources}`。时间使用 ISO 8601 UTC。工程必须通过 `schema.js` 校验。原文 source 最多 20 万字符，可省略，sources 应为对象。编排时 text 为必填原文，每次最多 4 万字符。instruction 最多 1500 字符，title、actor、actorId 各最多 300 字符，actions 可传空数组。上述文本长度按 JavaScript 的 UTF-16 单元计。

创建和更新时还可以随快照提交下面三个可选字段。更新以本次提交的完整快照为准，旧版本保持不变。

| 可选字段 | 用途 |
| --- | --- |
| `art` | 布尔值，控制默认画面 |
| `positions` | 键为节点编号，值为 `{x,y}` 的节点坐标 |
| `stills` | 键为节点编号，值为 PNG、JPEG 或 WebP 的 Base64 Data URL，如 `data:image/png;base64,…` |

只保留工程内现有节点的坐标与图片。每张分镜的原始文件不得超过 2 MiB，服务会核对 Base64 编码及文件头。全部分镜编码后连同工程、原文和其他字段组成的 JSON 请求正文合计不得超过 8 MiB。Base64 编码通常会增加约三分之一的数据量，接近上限时建议先缩小分镜尺寸再上传。

错误统一返回 `{"error":"中文说明"}`。常见错误包括 400 参数错误、403 非同源或缺请求头、404 工程或版本不存在、409 已有新版本、413 正文过大、422 工程不合法、502 模型服务或回复异常、503 服务未配置或页面缺失、504 模型超时。

## 测试

```powershell
node --test server.test.cjs runtime-ai.test.cjs
```

测试在源码目录内临时创建独立数据库并使用随机回环端口，测试结束后关闭和清理。模型服务由本机 HTTP 替身模拟，测试不使用实际模型凭据。程序集成可从 `server.cjs` 导入 `createServer({dataDir, htmlPath, env, timeoutMs})`，得到尚未监听的 Node HTTP 服务器。调用 `server.listen(0, '127.0.0.1')` 可自动分配本机端口，用完后调用 `server.close()`。
