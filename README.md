# image-read-rule-inject

一个 [pi](https://github.com/earendil-works/pi) 扩展：当一次请求的最后一条消息是**包含图片的 `read` 工具结果**时，临时向该结果追加一条“缩短 thinking”的规则。

规则只进入**本次 provider 请求**：不写回 session、不改 thinking 档位、不改 system prompt、不改持久工具结果。

- 插件 ID / 仓库名：`image-read-rule-inject`
- 验证环境：pi `0.85.0`
- 许可证：MIT

## 作用机制

插件只注册一个 `context` 钩子。每次发起模型请求前：

```text
最后一条消息 role == "toolResult"
且 toolName == "read"
且 isError 为假
且 content 中含 image 块
  → 克隆这条消息，在 content 末尾追加一条 text（长度规则）
  → 只把替换后的 messages 返回给本次请求
```

其余情况（文本 read、失败的 read、非 `read` 工具、用户消息、空消息）原样返回，不注入。

因为注入发生在 `context` 阶段，规则不会落盘到 session；下一轮请求看到的历史仍是原始的 `toolResult`。

## 注入的默认规则

```text
OUTPUT RULE for this image turn: Think step-by-step, but be extremely concise. Keep the entire thinking under 100 Chinese characters. Do not restate the question, do not re-verify, do not use 'wait' or 'actually', and stop as soon as you have the answer.
```

可用 `IMAGE_READ_RULE` 覆盖。

## 配置

| 环境变量 | 作用 |
|---|---|
| `IMAGE_READ_RULE` | 覆盖默认规则文本；空白值回落到默认规则 |
| `IMAGE_READ_RULE_DISABLE=1` | 完全关闭注入（no-op） |
| `IMAGE_READ_RULE_LOG=/path/to/log.jsonl` | 开启 JSONL 观测日志；不设则零 IO |

日志只记录 `ts`、`event`、`toolName`、`toolCallId`、content 块类型或错误信息，不写 prompt、图片内容或凭据。

## 安装

### 方式一：作为 pi 包安装（推荐）

```bash
pi install https://github.com/ptkdLLL/image-read-rule-inject
```

包清单在 `package.json` 的 `pi.extensions` 中声明；安装后可用 `pi list` 检查。

### 方式二：项目级扩展

把文件复制到项目的 `.pi/extensions/`：

```bash
cp extensions/image-read-rule-inject.ts <project>/.pi/extensions/
```

pi 会自动发现 `.pi/extensions/*.ts`。项目级扩展需要项目已被信任。

### 方式三：单次加载

```bash
pi -e ./extensions/image-read-rule-inject.ts ...
```

## 配套：AGENTS.md 读图规则（system prompt）

插件只负责“读图后这一轮”的长度控制；下面这段是配套的全局读图纪律，建议原样放进项目的 `AGENTS.md`（或等价的系统提示）。两者相互独立，可分别使用。

````text
## 7.5 读图规则（2026-12-01 起，长期有效，优先级高于任何历史文档与脚本）
看生图前**你接收到的读图指令会产生一个对画面的预期，那并不是画面的的真实样貌，那只是先验预期，先验预期会受到看图的像素视觉的检验**。
看生成图时**先用像素视觉整体看一眼，然后直接说看到了什么**。

- **禁止**在打开图片之前预设判据、验收表、打分维度、二元轴、"证据等级"。预设的词会制造幻觉。
- **禁止**把画面拆成特征清单（鞋底在哪、谁挡住谁、额头是否可见）再拼出结论。
- **禁止**为了省 token、一次看多张或"方便"而用 `sips`、`ffmpeg`、`magick`/`convert`、`montage`、PIL 等对图片做缩小、降采样、拼图/contact sheet、生成缩略图后再 `read`。**视觉判断必须读原图原分辨率。**
- **禁止**用任何派生图（`/tmp/*thumb*`、`/tmp/*grid*`、`*_small*`、`*_sheet*` 等）替代原图。只有人类明确要求"生成缩略图/拼图"作为**产出**时才可生成，且不得用它做视觉判断。
- **禁止**用 subagent / 第二个 agent / 并行子代理来读图或做视觉判断；视觉判断必须由当前代理用 `read` 直读原图。图片多时在当前上下文分批读，不得外包。
````

## 已验证

| 项 | 结果 |
|---|---|
| 单元 harness | 11/11：仅 `read` + image + 非错误时注入一次；文本/失败/非 `read`/用户消息/空消息/异常均不注入；env 覆盖、空值回落、disable、日志开关、不修改原 messages |
| 生产自动发现 | 单图 `read` 出现一次 `event:"inject"`，`types:["text","image"]` |
| 作用域 | 文本 read、后续文本轮均无注入 |
| 规则落盘 | session 原文中搜不到注入规则 |
| 回退 | 移出插件后无注入；移回后恢复；可逆 |
| 形式长度 | 同图同 prompt、baseline 与插件各 N=3：thinking 字符中位数 6804 → 970（-85.7%） |

**形式长度只说明规则在形式上生效，不代表答案的视觉正确率。** 视觉正确性无法由自动化指标替代，应由人查看原图判定。

## 缓存与成本

在一个 30 轮混合 session（24 段文本 + 6 张图片，触发一次自动压缩）中实测：

- 读请求的 prompt cache 命中率约 **99.7%**，图片读后回答约 **99.0%**，大前缀缓存没有被跨档位破坏；
- 但**不是零额外 token**：每张图之后的**下一个** toolUse 请求会因注入点后的前缀分叉，多读约 **1.2k token**（命中率仍约 97–99%）。6 张图合计约 7.2k，占该 session 总 prompt 的约 0.1%。

具体数值取决于 provider、模型与上下文结构，仅作量级参考。

## 未验证 / 边界

1. 视觉答案正确率：需要人工按原图判定；本仓库不对视觉对错下结论。
2. 多工具批、读图后继续 tool-use 的下一轮注入落点。
3. wire 序列化中 text 与 image 的精确顺序。
4. TUI 交互模式（当前验证以 `pi -p` 为主）。
5. 更大样本量（当前长度对照为 N=3，同图同 prompt）。

## 回退

```bash
rm <project>/.pi/extensions/image-read-rule-inject.ts
# 或（作为 pi 包安装时）
pi remove https://github.com/ptkdLLL/image-read-rule-inject
```

## 安全

pi 包以完整系统权限运行；扩展可以执行任意代码。安装第三方包前请先读源码。

## 许可证

MIT，见 [LICENSE](LICENSE)。
