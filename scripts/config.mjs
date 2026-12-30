import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { parse, stringify } from 'smol-toml'

const marker = '# >>> personal-ai-harness'
const end = '# <<< personal-ai-harness'

export function load(name) {
  return JSON.parse(readFileSync(new URL('../config/' + name + '.json', import.meta.url)))
}

// IDE 可以改变开关。其他变动仍需人工核对，避免同步时覆盖凭证或自定义参数。
function splitBlock(text, previous) {
  if (!previous) {
    if (text.includes(marker) || text.includes(end)) throw new Error('存在未登记的 Harness 配置区块')
    return { base: text, switches: {} }
  }
  const start = text.indexOf(marker)
  const stop = text.indexOf(end)
  if (start < 0 || stop < start || start !== text.lastIndexOf(marker) || stop !== text.lastIndexOf(end)) {
    throw new Error('受管配置标记缺失或重复，请核对 config.toml')
  }
  const expected = parse(previous)
  const actual = parse(text.slice(start, stop))
  const switches = Object.create(null)
  for (const [name, server] of Object.entries(actual.mcp_servers ?? {})) {
    if (!expected.mcp_servers?.[name]) continue
    switches[name] = server.enabled ?? true
    if (typeof switches[name] !== 'boolean') throw new Error('无效的 MCP 开关 ' + name)
    server.enabled = expected.mcp_servers[name].enabled
  }
  if (!isDeepStrictEqual(expected, actual)) throw new Error('受管配置已修改，请核对 config.toml 与 state.json')
  let head = text.slice(0, start)
  const tail = text.slice(stop + end.length).replace(/^\r?\n/, '')
  if (!tail && previous.startsWith('\n')) head = head.replace(/\n$/, '')
  return { base: head + tail, switches }
}

export function planConfig({ text, previous, uninstall, codex, warn, checkCommand }) {
  const { base, switches } = splitBlock(text, previous)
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
    const local = existing.mcp_servers?.[name]
    const enabled = local ? local.enabled ?? true : switches[name] ?? server.enabled
    if (typeof enabled !== 'boolean') throw new Error('缺少有效的 MCP 开关 ' + name)
    // 只向客户端传递运行参数，来源和认证说明留在清单中。
    if (server.transport === 'stdio') {
      include('mcp_servers', name, { enabled, command: server.command, args: server.args })
      checkCommand(server.command)
    } else if (server.transport === 'http') {
      if (server.url) include('mcp_servers', name, { enabled, url: server.url })
      else if (!local?.url) warn('待提供本机服务地址 ' + name)
    } else {
      throw new Error('不支持的 MCP 传输方式 ' + name)
    }
  }

  for (const [name, plugin] of Object.entries(load('plugins'))) {
    const id = name + '@' + plugin.marketplace
    include('marketplaces', plugin.marketplace, { source_type: 'git', source: plugin.source })
    include('plugins', id, { enabled: plugin.enabled })
    const dir = join(codex, 'plugins/cache', plugin.marketplace, name)
    const manifests = ['.codex-plugin/plugin.json', '.claude-plugin/plugin.json']
    const versions = existsSync(dir) ? readdirSync(dir).filter(v =>
      manifests.some(file => existsSync(join(dir, v, file)))) : []
    const installed = plugin.version === 'latest' ? versions.length > 0 : versions.includes(plugin.version)
    if (plugin.enabled && !installed) {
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
  // 仅切换开关或格式化时保留本机原文，doctor 不产生待同步变更。
  if (previous && block && isDeepStrictEqual(parsed, parse(text))) return { text, block: previous }
  return { text: result, block }
}
