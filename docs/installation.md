# 安装、迁移与恢复

## 首次接入

先启动一次要接入的客户端。脚本通过目录判断客户端是否存在，不主动创建缺失的客户端配置目录。

| 入口 | 来源 |
| --- | --- |
| `~/.codex/AGENTS.md` | `rules/global.md`，支持 CODEX_HOME |
| `~/.gemini/GEMINI.md` | 同一份全局规则 |
| `~/.agents/skills/<name>` | 仓库的个人技能或本地第三方来源 |

先执行 README 的安装步骤。预览中标记为“备份并链接”的文件、目录和链接会移入本机备份，安装不会自动合并规则。请预先核对差异。软链接生效后从任一客户端入口编辑都可能改动仓库原文。应用另存文件时也可能替换链接，请执行 doctor 核对。

## 由 AI 补齐第三方工具

用户要求安装或迁移时，先阅读 `config/` 下的清单，运行 `pnpm run doctor --verbose` 核对缺失项。以下说明供 AI 执行，脚本不会解释 Skill 的 `source`、`path` 和 `version` 来下载文件。首次安装或明确要求升级时，`latest` 采用上游当前稳定发行版。直接从 Git 目录安装时取默认分支最新提交。记录实际版本或提交号供排查，不锁定到旧提交。已有可用安装默认保留。

| 工具 | 安装来源与操作 |
| --- | --- |
| Modern Web Guidance | 从 [上游仓库](https://github.com/GoogleChrome/modern-web-guidance) 取清单指定的完整子目录（含 `guides/`），放入 `~/.personal-ai-harness/sources/modern-web-guidance/`，再运行 sync 建立链接。使用 Node.js 22+ 和 pnpm 自带的 `pnpx`，执行 `pnpx modern-web-guidance@latest search "confirmation modal dialog"` 验证检索。 |
| UI/UX Pro Max | 按 [上游安装说明](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) 使用最新版 CLI，执行 `uipro init --ai universal --global`。检查 `~/.agents/skills/ui-ux-pro-max/` 下的 SKILL.md、data、scripts/search.py 和 Python 3。 |
| 飞书 | 按 [官方仓库](https://github.com/larksuite/cli) 安装最新 CLI 和完整技能集合。首次安装参考 `npx @larksuite/cli@latest install`，选择全局分开安装。升级执行 `lark-cli update --skills-layout separate`。账号授权单独完成。 |
| MCP | 按下方步骤登记服务。需要核对安装说明时使用 [清单](../config/mcp.json) 中各项的 `source`。 |
| diagram-design | 按 [插件上游](https://github.com/cathrynlavery/diagram-design) 核对市场。缺少市场时执行 `codex plugin marketplace add cathrynlavery/diagram-design`，缺少插件时执行 `codex plugin add diagram-design@diagram-design`。 |
| Ponytail | 按[上游安装说明](https://github.com/DietrichGebert/ponytail/blob/main/INSTALL.md#codex)安装完整插件。缺少市场时执行 `codex plugin marketplace add DietrichGebert/ponytail`，缺少插件时执行 `codex plugin add ponytail@ponytail`。无需单独安装同名 Skill。 |

Ponytail 的自动加载依赖生命周期 Hooks。确认非交互式环境能执行 `node`，在 Codex CLI 的 `/hooks` 中审查并信任 Ponytail 的 Hooks。使用桌面端时重启应用，新开会话确认模式提示。Harness 的 doctor 不检查 Hook 信任状态。

优先复用已有入口，避免在多个目录重复安装。完成后运行 `pnpm run sync` 和 `pnpm run doctor --verbose`，分别报告实际安装、跳过和仍需授权的项目。独立安装的第三方工具不会随 Harness 卸载。

### 飞书完整技能集合

`install: "all"` 跟随当前飞书 CLI 的官方集合。用 `lark-cli skills list` 和本机 `~/.lark-cli/skills-state.json` 的 `official_skills` 核对安装结果。doctor 离线读取后者，检查 separate 布局下每个技能的 SKILL.md。缺少安装记录时先用官方更新器同步。上游移除的技能需核对来源后单独清理，脚本不会删除独立安装的文件。

### MCP 的安装和开关

1. 新增服务一律设置 `enabled = false`。脚本登记 Chrome DevTools、draw.io、腾讯文档和 Cloudflare API。前两者使用 stdio，启用时通过 npx 启动，可能下载依赖。后两者使用 HTTP。清单中的来源、传输类型及认证提示不会写进 Codex 的 TOML。
2. Jenkins 的地址由用户提供。AI 在受管区块外补充 `[mcp_servers.jenkins]`、实际 `url` 和 `enabled = false`。不能确定地址时报告缺项，不写入模板地址。
3. 按清单的认证提示在本机配置凭证，需自定义认证或审批字段时将整项作为独立本机配置，避免把密钥写入仓库或受管区块。可在首次 setup 之前配置。已受管的服务需要改为独立配置时，先预览并执行卸载，添加本机条目后重新 setup。
4. 在 Codex 的「插件 → MCP」中按需手动打开或关闭。用 `codex mcp list` 核对登记及开关。切换之后 setup、sync 和 doctor 均尊重已有选择。默认值只影响新条目。其他 IDE 由 AI 按各自的配置格式登记，无法设置禁用状态时先告知用户，不主动启动服务。

## 同步与检查

- 移动仓库或切换分支后，在目标仓库运行 `pnpm run sync --dry-run`，确认后运行 `pnpm run sync`。同一用户只使用一份活动副本。保持安装时的 HOME、CODEX_HOME 不变。
- `doctor` 对缺失的来源、命令、受管入口、同名差异或未缓存的插件返回非零状态。检查是离线的，不验证登录、远程服务、客户端实际加载效果或模型行为。
- [技能清单](../config/skills.json) 中的第三方技能优先复用已有安装。也可将完整技能目录放在 `~/.personal-ai-harness/sources/<name>/`，再同步。
- [插件清单](../config/plugins.json) 定义市场、启用状态和版本策略。`latest` 由 AI 安装时查询上游，doctor 只确认有可用的本地缓存。脚本不代替客户端下载安装第三方代码。
- 同名本机配置优先。受管区块允许通过 IDE 修改 MCP 开关，其他设置差异由 doctor 提示。不要在受管区块内添加密钥或修改启动参数。

## 卸载与故障恢复

```sh
pnpm run uninstall --dry-run
pnpm run uninstall
```

状态保存在 `~/.personal-ai-harness/state.json`，原入口保存在同级 backups 目录。不要在卸载前删除这些数据。普通执行错误会尝试逆序恢复。首次接入前就指向相同目标的链接会被保留。独立安装的技能、客户端及插件缓存保持原状。

如果入口被替换或 TOML 区块发生改动，先另存手工修改，依据 state.json 恢复登记的链接或受管区块后重试。异常中断留下 running 目录时，先确认没有运行中的脚本，核对备份和实际入口后再清除空锁目录。脚本不保证断电恢复。不要在脚本执行期间编辑客户端配置。
