# my-vue-agent 全栈智能体学习复盘手册

## 一、整体架构全景：你的 Agent 是怎么运转的？

你搭出来的不是一个简单的“聊天框”，而是一个完整的 **现代 AI Agent 运行时（类似迷你版 Cursor / DeepSeek Harness）**，由四大核心模块协同工作：

```text
[ 前端 Vue 3 交互层 (app.vue) ]
   ├── useChat 流式对话 + 深度思考折叠 + 防卡死 Markdown 渲染
   ├── "/" 斜杠指令悬浮菜单（动态检索全局 .agents/skills）
   └── Human-in-the-loop 审批卡片（全量写入 / 双栏行号 Git Diff 局部修改）
          │
          ▼  (HTTP SSE 流式通信 / addToolOutput 审批回传)
[ 后端 Nuxt 推理中枢 (server/api/chat.post.ts) ]
   ├── 大脑：豆包大模型 (Volcengine Ark) + 最高优先级规则提示词
   ├── 外部生态 (全局单例缓存池)：
   │     ├── 天气 MCP (@dangahagan/weather-mcp) -> 查实时气象
   │     ├── 长记忆 MCP (@modelcontextprotocol/server-memory) -> 读写 knowledge-graph.json
   │     └── 自研组件库 MCP (mcp/vue-components-mcp.mjs) -> 秒搜 D:\项目三组 历史组件
   ├── 技能系统 (loadSkill)：级联读取全局 SKILL.md + references + assets 模板
   └── 本地文件工具：readCurrentFile + 无 execute 审批拦截 (proposeWrite / proposeEdit)
```

---

## 二、引入的核心依赖与工具清单

你在项目中用到的所有依赖分为**“项目正式安装的包”**和**“免安装自动拉取的外部 MCP 服务”**两类：

### 1. 项目中 `pnpm add` 安装的依赖包

| 包名 | 作用说明 | 核心 API / 用法 |
| :--- | :--- | :--- |
| **`ai`** | Vercel AI SDK 核心库，负责后端大模型推理循环、工具注册与流式响应。 | `streamText`、`tool`、`convertToModelMessages`、`isStepCount` |
| **`@ai-sdk/vue`** | Vercel AI SDK 的 Vue 3 响应式封装，管理前端消息流和工具审批状态。 | `useChat`、`messages`、`sendMessage`、`addToolOutput` |
| **`@ai-sdk/openai-compatible`** | 通用大模型适配器，用来连接兼容 OpenAI 格式的火山引擎（豆包）接口。 | `createOpenAICompatible({ apiKey, baseURL })` |
| **`@ai-sdk/mcp`** | 让 Nuxt 后端扮演“MCP 客户端”，去连接和调用外部 MCP 服务。 | `createMCPClient`、`StdioMCPTransport` |
| **`@modelcontextprotocol/sdk`** | 官方 MCP 开发工具包，用来**自己编写**本地 MCP 服务端脚本。 | `McpServer`、`StdioServerTransport`、`server.registerTool` |
| **`zod`** | 参数类型校验与 Schema 描述库，用来向大模型精准描述工具的入参格式。 | `z.object({ ... })`、`z.string().describe(...)` |
| **`marked`** | Markdown 解析器，把大模型吐出的文本实时转换成 HTML 富文本排版。 | `marked.parse(text, { breaks: true })` |
| **`diff`** (`@types/diff`) | 文本差异比对算法库，用来计算旧代码与新代码的逐行增删，生成 Git Diff。 | `diffLines(oldStr, newStr)` |

### 2. 免安装、通过 `npx -y` 动态拉起的外部 MCP 服务

| 服务名称 | 作用说明 | 持久化产物 |
| :--- | :--- | :--- |
| **`@dangahagan/weather-mcp`** | 免费开源气象 MCP，接收经纬度返回实时天气与预报（已配置 `metric` 摄氏度）。 | 无（纯实时联网查询） |
| **`@modelcontextprotocol/server-memory`** | 官方知识图谱长记忆 MCP，自动把对话中透露的偏好存成结构化实体与关系。 | 根目录 **`knowledge-graph.json`** |

---

## 三、项目目录与文件地图

```text
my-vue-agent/
├── app/app.vue                     # 核心前端界面（聊天流、/斜杠技能菜单、Diff审批卡片、原生CSS）
├── mcp/
│   └── vue-components-mcp.mjs      # 【自研 MCP 服务】提供 search_my_components 和 read_component_code
├── scripts/
│   └── scan-components.mjs         # 【离线打标脚本】遍历 D:\项目三组，调用豆包生成中文摘要索引
├── server/api/
│   ├── chat.post.ts                # 【核心大脑接口】挂载多MCP单例池、Skills加载、文件读写审批工具
│   ├── skills.get.ts               # 扫描全局 C:\Users\xxx\.agents\skills 目录供前端 "/" 补全
│   ├── history.ts                  # 聊天记录持久化接口（GET 读取 / POST 保存）
│   ├── write-file.post.ts          # 审批通过后，执行本地新文件全量写入
│   └── edit-file.post.ts           # 审批通过后，执行本地文件局部精准查找替换
├── my-components-db.json           # 离线扫描生成的几十个历史项目组件中文索引库
├── knowledge-graph.json            # 长记忆 MCP 自动沉淀的用户习惯与技术栈图谱
├── chat-history.json               # 服务端保存的前端聊天历史（F5刷新原样还原界面）
└── .env                            # 存放 ARK_API_KEY、ARK_BASE_URL、ARK_MODEL_ID
```

---

## 四、你掌握的 5 大核心技术心法（面试 & 实战亮点）

1. **MCP 全局单例缓存池（性能优化）**
   * **痛点**：每次对话冷启动多个 `Stdio` 子进程耗时极长（1分钟+）。
   * **解法**：在 `defineEventHandler` 外部定义 `let cachedTools = null`，服务运行期间只初始化拉起一次所有 MCP 子进程，后续请求直接复用内存工具映射，实现毫秒级响应。
2. **无 `execute` 拦截机制（Human-in-the-loop 人工审批）**
   * **原理**：在后端定义 `proposeWriteVueFile` 和 `proposeEditFile` 时**故意不写 `execute` 函数**。大模型调用该工具时会自动挂起推理，前端渲染审批卡片；用户点击“批准”调用真实写盘接口后，前端通过 `addToolOutput` 回传结果，唤醒 Agent 继续完成对话。
3. **Search & Replace + 双栏行号 Git Diff**
   * **原理**：改代码时不全量覆盖，而是让大模型先 `readCurrentFile` 再输出精确的 `searchBlock` 和 `replaceBlock`。前端结合缓存的原文件源码定位真实起止行号，配合 `diffLines` 渲染出与 VS Code 一致的红绿逐行对照视图。
4. **渐进式加载全局 Skills（`SKILL.md` + `references` + `assets`）**
   * **原理**：前端通过 `/` 触发全局技能检索；后端 `loadSkill` 按需读取技能主手册及 `references`（规范文档）、`assets`（代码模板），并在 `system` 提示词顶部赋予其最高优先级，强制覆盖通用编码习惯。
5. **流式 Markdown 渲染防卡死保护**
   * **原理**：流式输出（`status !== 'ready'`）期间，若检测到未闭合的代码块或长文本，先安全转义为纯文本展示打字机效果；待输出彻底结束后再一次性调用 `marked.parse()` 渲染，彻底杜绝正则回溯导致的浏览器标签页崩溃。

---

## 五、日常使用与维护速查备忘

* **新增了历史项目想更新组件索引**：在终端运行 `node scripts/scan-components.mjs`（自带断点续传，只扫描新增文件，极省 Token）。
* **新增了全局技能**：直接用 CLI 装进 `C:\Users\zhoujingxia\.agents\skills` 即可，刷新网页敲 `/` 自动识别，无需改代码。
* **Git 推送遇到 443 超时（代理端口 7897）**：
  * 开启代理：`git config --global http.proxy http://127.0.0.1:7897 && git config --global https.proxy http://127.0.0.1:7897`
  * 关闭代理：`git config --global --unset http.proxy && git config --global --unset https.proxy`


哈哈哈哈，你这个脑洞太极客了——直接把你的 my-vue-agent 魔改成一个自带【左侧文件树 + 中间代码编辑器 + 右侧 AI Agent】的完整 Web 版 IDEA！
其实以你现有的技术栈，不需要从头写编辑器，只要在你的前端页面里嵌入微软开源的 Monaco Editor（也就是 VS Code 浏览器版同款内核），你的网页瞬间就变成了一个能看目录、能手写改代码、还能让 AI 实时修改并高亮预览的在线 IDE！

怎么把你的 my-vue-agent 升级成“三栏式 Web IDE”？（4 步架构）


1. 界面改成经典的【三栏 IDE 布局】

把你现在的单栏居中聊天页面，扩展成左右三栏：
• 左栏（220px）：项目文件树（调一个 server/api/files.get.ts 递归扫描当前项目目录，点击哪个文件，中间就打开哪个文件）。
• 中栏（自适应）：Monaco 代码编辑器（安装 monaco-editor 或 @guolao/vue-monaco-editor，自带 Vue/TS 语法高亮、代码提示、行号，支持你手动敲代码并按 Ctrl+S 保存）。
• 右栏（420px）：你现有的 my-vue-agent 聊天与审批面板（保留你的 / 全局技能、历史组件搜索、双栏 Diff 审批卡片）。

2. 加上“实时联动魔法”

最爽的是中间编辑器和右侧 Agent 的实时联动：
• 选中即问：你在中间编辑器里用鼠标选中一段代码，右键点“问问 Agent”，自动把这段代码和行号塞进右侧输入框。
• 审批落盘即刷新：当你在右侧点击 【✅ 批准局部修改】 或 【✅ 批准写入本地】 后，中间的 Monaco 编辑器自动重新加载该文件，代码瞬间刷新到位！

3. 补齐“目标项目切换器”（灵魂功能！）

在顶部栏加一个工作目录输入框（比如默认是当前项目，也可以切换成 D:\项目三组\某个业务项目），后端的 readCurrentFile、write-file、edit-file 全部指向这个选中的工作目录——这样你就能用自己写的 Web IDE 去开发公司的真实项目了！

4. （进阶）加上内置终端输出框

底部再加一个可折叠的终端面板（调用后端接口执行 pnpm typecheck 或 git status），AI 改完代码还能自动跑构建检查。

💡 一句话评估可行性

你现在已经完成了最难的后端 Agent 大脑 + 文件读写 Diff 引擎（占了 70% 工作量），剩下只需在前端套一个三栏布局 + Monaco 编辑器壳子，一个完全属于你自己的 “Web 版 Cursor / IDEA” 就诞生了！
如果你想立刻动手把这个三栏 Web IDE 搭出来，我们可以分步推进，你先选第一步想做的模块：
第一步：搭建“左侧项目文件树 + 中间 Monaco 代码编辑器”（我给你写出扫描项目目录的接口和 Vue 集成 Monaco 编辑器的完整代码）第二步：先做“顶部工作目录切换器”（让你的 Agent 能直接切换到 D:\项目三组 下的任意真实业务项目去改代码）
