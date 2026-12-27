import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { parse, stringify } from 'smol-toml'

const marker = '# >>> personal-ai-harness'
const end = '# <<< personal-ai-harness'

export function load(name) {
  return JSON.parse(readFileSync(new URL('../config/' + name + '.json', import.meta.url)))
}

// 只增删自有区块，用户的注释、凭证、格式均不参与序列化。
export function planConfig({ text, previous, uninstall, codex, warn, checkCommand }) {
  let base = text
  if (previous) {
    const start = text.indexOf(previous)
    if (start === -1 || start !== text.lastIndexOf(previous)) {
      throw new Error('受管 TOML 区块已被修改，请先核对 config.toml 与 state.json')
    }
    base = text.slice(0, start) + text.slice(start + previous.length)
  }
  if (base.includes(marker) || base.includes(end)) throw new Error('存在未登记的 Harness 配置区块')
  if (previous && previous.startsWith('\n') && !text.endsWith(previous)) {
    // 原配置没有换行，后续追加的用户配置仍需与上一行隔开。
    base = text.replace(previous, '\n')
  }
  if (uninstall) {
    parse(base)
    return { text: base }
  }

  const existing = parse(base)
  const managed = {}
  function include(section, name, values) {
    const local = existing[section]?.[name]
    if (local === undefined) {
      managed[section] ??= Object.create(null)
      managed[section][name] = values
      return
    }
    for (const [key, value] of Object.entries(values)) {
      const actual = key === 'enabled' ? local[key] ?? true : local[key]
      if (!isDeepStrictEqual(actual, value)) warn('保留本机差异 ' + [section, name, key].join('.'))
    }
  }

  for (const [name, server] of Object.entries(load('mcp'))) {
    if (server.localOnly) {
      if (existing.mcp_servers?.[name] && (existing.mcp_servers[name].enabled ?? true) !== server.enabled) {
        warn('本机启用状态与清单不同 ' + name)
      }
      continue
    }
    include('mcp_servers', name, { enabled: true, ...server })
    if (server.enabled !== false) checkCommand(server.command)
  }

  for (const [name, plugin] of Object.entries(load('plugins'))) {
    const id = name + '@' + plugin.marketplace
    include('marketplaces', plugin.marketplace, { source_type: 'git', source: plugin.source })
    include('plugins', id, { enabled: plugin.enabled })
    const dir = join(codex, 'plugins/cache', plugin.marketplace, name)
    const versions = existsSync(dir) ? readdirSync(dir).filter(v =>
      existsSync(join(dir, v, '.codex-plugin/plugin.json'))) : []
    if (plugin.enabled && !versions.includes(plugin.version)) {
      warn(id + ' 期望 ' + plugin.version + '，本机 ' + (versions.join(', ') || '未缓存'))
    }
  }

  let block
  if (Object.keys(managed).length) {
    const prefix = base && !base.endsWith('\n') ? '\n' : ''
    block = prefix + marker + '\n' + stringify(managed) + '\n' + end + '\n'
  }
  const result = base + (block ?? '')
  const parsed = parse(result)
  for (const [section, entries] of Object.entries(managed)) {
    for (const [name, values] of Object.entries(entries)) {
      if (!isDeepStrictEqual({ ...parsed[section]?.[name] }, values)) throw new Error('配置校验失败 ' + name)
    }
  }
  return { text: result, block }
}
