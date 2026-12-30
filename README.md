# Personal AI Harness

管理跨项目的编码偏好、个人 Skill 和开发工具配置。Codex 和 Antigravity 共用一份 [全局规则](rules/global.md)。本仓库的 [AGENTS.md](AGENTS.md) 只约束 Harness 自身开发。

## 快速开始

在 macOS 或 Linux 下使用 Node.js 22.11+ 和 pnpm 10。从可信的仓库副本运行以下命令。先检查规则、技能及清单，确认预览中的目标路径符合预期。

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm run setup --dry-run
pnpm run setup
pnpm run doctor --verbose
```

换机时可直接告诉 AI：“按 [第三方安装说明](docs/installation.md#由-ai-补齐第三方工具) 和 config 清单补齐缺失项。先核对[全局 CLI 清单](config/cli.json)中的 uv 和 GitHub Spec Kit，验证 `specify version`，不要初始化业务项目。登记清单中的 MCP，新增服务一律关闭，保留已有手动开关。缺少 Jenkins 实例地址时列为待补充。最后逐项核对并运行 doctor。”

Codex 和 Gemini 可共用同一台电脑上的 `specify` 命令。单独执行 setup 不会下载第三方 CLI、Skill 或插件。

| 命令 | 作用 |
| --- | --- |
| `pnpm run setup` | 检测客户端目录，备份同名入口，建立软链接，补齐缺失的工具配置 |
| `pnpm run sync` | 同步清单变更，处理 Skill 增删，修复仓库移动后的链接 |
| `pnpm run doctor` | 只读检查当前环境，列出待处理的变更和依赖差异 |
| `pnpm run uninstall` | 移除新增入口和受管配置区块，恢复备份 |

写入命令支持 `--dry-run` 和 `--yes`，所有命令支持 `--verbose`。详见 [安装与恢复](docs/installation.md)、[架构](docs/architecture.md)、[路线图](docs/roadmap.md)。

## 个人 Skill

| Skill | 用途 |
| --- | --- |
| [git-commit-conventions](skills/git-commit-conventions/SKILL.md) | 根据目标仓库的暂存内容生成消息并提交，也支持只拟稿或校验 |
| [generate-drawio](skills/generate-drawio/SKILL.md) | 使用 diagram-design 和 draw.io MCP 制作可编辑图表 |
| [interview-answer-writer](skills/interview-answer-writer/SKILL.md) | 整理中文面试口述稿或修订指定问答 |

在加载了提交规范的项目中，`$git-commit-conventions` 默认提交已有暂存内容，`$git-commit-conventions 只给 msg` 只拟稿。提交信息技能借鉴了 [Ant Design 的 commit-msg](https://github.com/ant-design/ant-design/blob/master/.agents/skills/commit-msg/SKILL.md)。

在 `skills/<name>/SKILL.md` 中声明与目录同名的 `name`，将参考资料放在同目录下，再执行 `pnpm run sync`。修改已链接的规则或技能正文无需重新复制文件。客户端可能需要开启新会话才能重新加载。
