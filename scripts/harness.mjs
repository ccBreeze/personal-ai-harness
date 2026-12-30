import * as fs from 'node:fs'
import { join, dirname, resolve, delimiter } from 'node:path'
import { homedir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline/promises'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { load, planConfig } from './config.mjs'

const { positionals: [action, ...extra], values: flags } = parseArgs({
  allowPositionals: true,
  options: { 'dry-run': { type: 'boolean' }, yes: { type: 'boolean' }, verbose: { type: 'boolean' } }
})
const root = resolve(import.meta.dirname, '..')
const home = homedir()
const codex = resolve(process.env.CODEX_HOME || join(home, '.codex'))
const local = join(home, '.personal-ai-harness')
const statePath = join(local, 'state.json')
const configPath = join(codex, 'config.toml')
const skillDir = join(home, '.agents/skills')
const uninstall = action === 'uninstall'
const doctor = action === 'doctor'
const stat = path => fs.lstatSync(path, { throwIfNoEntry: false })
const read = path => fs.readFileSync(path, 'utf8')
const verbose = message => { if (flags.verbose) console.log(message) }
const warnings = new Set()
const warn = message => warnings.add(message)
const steps = []

function checkCommand(name) {
  const found = process.env.PATH.split(delimiter).some(dir => {
    try {
      fs.accessSync(join(dir, name), fs.constants.X_OK)
      return true
    } catch { return false }
  })
  if (!found) warn('缺少命令 ' + name)
}

function addSkill(links, name, source, optional = false) {
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(name)) throw new Error('非法技能名 ' + name)
  const dest = join(skillDir, name)
  if (links.has(dest)) throw new Error('技能重名 ' + name)
  const file = join(source, 'SKILL.md')
  if (!fs.existsSync(file) && optional) {
    warn('缺少第三方技能 ' + name)
    return
  }
  if (read(file).match(/^name:[ \t]*(.+)$/m)?.[1].trim() !== name) {
    throw new Error('技能名称与目录不一致 ' + name)
  }
  links.set(dest, source)
}

function skillNames(group) {
  if (group.install !== 'all') return group.names
  if (group.source !== 'https://github.com/larksuite/cli') throw new Error('未支持的技能集合 ' + group.source)
  // 读取官方更新器的离线清单，随 CLI 升级，不依赖固定的技能数量。
  const path = join(home, '.lark-cli/skills-state.json')
  if (!fs.existsSync(path)) {
    warn('缺少飞书技能安装记录，请按安装文档同步官方技能')
    return []
  }
  const { official_skills: names, layout } = JSON.parse(read(path))
  if (layout !== 'separate' || !Array.isArray(names) || !names.length ||
      !names.every(name => typeof name === 'string' && /^lark-[a-z0-9-]+$/.test(name))) {
    throw new Error('请核对飞书技能清单及 separate 布局')
  }
  verbose('飞书官方技能 ' + names.length)
  return names
}

function targets(previous) {
  const links = new Map()
  const rules = join(root, 'rules/global.md')
  if (!read(rules).trim()) throw new Error('全局规则为空')
  for (const path of [join(codex, 'AGENTS.md'), join(home, '.gemini/GEMINI.md')]) {
    if (fs.existsSync(dirname(path)) || previous[path]) links.set(path, rules)
    else console.log('跳过未检测到的客户端目录 ' + dirname(path))
  }
  if (fs.existsSync(join(codex, 'AGENTS.override.md'))) warn('Codex 存在全局覆盖规则')
  for (const entry of fs.readdirSync(join(root, 'skills'), { withFileTypes: true })) {
    if (entry.isDirectory()) addSkill(links, entry.name, join(root, 'skills', entry.name))
  }

  // 外部安装优先。只有用户预先放入 sources 的第三方技能才创建受管链接。
  const seen = new Set()
  for (const group of load('skills')) {
    for (const cmd of group.requires ?? []) checkCommand(cmd)
    for (const name of skillNames(group)) {
      const dest = join(skillDir, name)
      if (seen.has(name) || links.has(dest)) throw new Error('技能重名 ' + name)
      seen.add(name)
      if (previous[dest] && !fs.existsSync(join(local, 'sources', name, 'SKILL.md'))) {
        throw new Error('请恢复受管第三方技能来源或从清单中移除 ' + name)
      }
      if (stat(dest) && !previous[dest]) {
        if (!fs.existsSync(join(dest, 'SKILL.md'))) warn('已有第三方技能入口异常 ' + name)
        continue
      }
      addSkill(links, name, join(local, 'sources', name), true)
    }
  }
  return links
}

function planLinks(before, wanted) {
  const next = {}
  for (const dest of new Set([...wanted.keys(), ...Object.keys(before)])) {
    const old = before[dest]
    const target = wanted.get(dest)
    const existing = stat(dest)
    const current = existing?.isSymbolicLink() ? fs.readlinkSync(dest) : undefined
    if (old && existing && current !== old.target) {
      throw new Error('入口已被手动替换，保留现场 ' + dest)
    }
    if (old?.backup && !stat(old.backup)) throw new Error('缺少备份 ' + old.backup)
    if (target) {
      const record = old ? { ...old, target } : { target }
      if (!old && existing) {
        if (current === target) record.originalLink = true
        else record.backup = join(local, 'backups', randomUUID())
      }
      next[dest] = record
      if (current === target) {
        verbose('正常 ' + dest)
        continue
      }
      steps.push({
        label: (!old && existing ? '备份并链接 ' : '链接 ') + dest + ' → ' + target,
        run(undo) {
          if (stat(dest)?.ino !== existing?.ino) throw new Error('入口发生变化 ' + dest)
          fs.mkdirSync(dirname(dest), { recursive: true })
          if (!old && record.backup) {
            fs.renameSync(dest, record.backup)
            undo.push(() => fs.renameSync(record.backup, dest))
          } else if (existing) {
            fs.unlinkSync(dest)
            undo.push(() => fs.symlinkSync(current, dest))
          }
          fs.symlinkSync(target, dest)
          undo.push(() => fs.unlinkSync(dest))
        }
      })
      continue
    }
    if (old.originalLink && uninstall && existing) continue
    if (old.originalLink && uninstall && !existing) {
      steps.push({
        label: '恢复原链接 ' + dest,
        run(undo) {
          fs.symlinkSync(old.target, dest)
          undo.push(() => fs.unlinkSync(dest))
        }
      })
      continue
    }
    steps.push({
      label: (old.backup ? '恢复备份 ' : '解除链接 ') + dest,
      run(undo) {
        if (existing) {
          if (fs.readlinkSync(dest) !== old.target) throw new Error('链接发生变化 ' + dest)
          fs.unlinkSync(dest)
          undo.push(() => fs.symlinkSync(old.target, dest))
        }
        if (old.backup) {
          if (stat(dest)) throw new Error('目标已存在 ' + dest)
          fs.renameSync(old.backup, dest)
          undo.push(() => fs.renameSync(dest, old.backup))
        }
      }
    })
  }
  return next
}

function atomic(path, text) {
  const temp = path + '.' + randomUUID()
  fs.writeFileSync(temp, text, { mode: 0o600, flag: 'wx' })
  fs.renameSync(temp, path)
}

function planToml(before, next) {
  if (uninstall && !before.block) return
  if (!fs.existsSync(codex) && !before.block) return
  const info = stat(configPath)
  const text = info ? read(configPath) : ''
  const result = planConfig({ text, previous: before.block, uninstall, codex, warn, checkCommand })
  if (result.block) {
    next.block = result.block
    next.createdConfig = before.createdConfig ?? !info
  }
  if (result.text === text) return
  if (info && !info.isFile()) throw new Error('不改写外部链接配置 ' + configPath)
  steps.push({
    label: '更新受管区块 ' + configPath,
    run(undo) {
      if (info ? read(configPath) !== text : stat(configPath)) throw new Error('配置发生变化')
      if (!result.text && before.createdConfig) fs.unlinkSync(configPath)
      else atomic(configPath, result.text)
      undo.push(() => info ? atomic(configPath, text) : fs.unlinkSync(configPath))
    }
  })
}

function apply(next, snapshot) {
  fs.mkdirSync(join(local, 'backups'), { recursive: true, mode: 0o700 })
  const lock = join(local, 'running')
  fs.mkdirSync(lock)
  const undo = []
  try {
    if ((stat(statePath) ? read(statePath) : null) !== snapshot) throw new Error('状态已变化，请重试')
    for (const step of steps) step.run(undo)
    if (uninstall) fs.unlinkSync(statePath)
    else atomic(statePath, JSON.stringify(next, null, 2) + '\n')
  } catch (error) {
    for (const restore of undo.reverse()) {
      try { restore() } catch (e) { console.error('回滚失败', e.message) }
    }
    throw error
  } finally {
    fs.rmdirSync(lock)
  }
}

async function main() {
  if (!['setup', 'sync', 'doctor', 'uninstall'].includes(action) || extra.length) {
    throw new Error('请使用 setup、sync、doctor 或 uninstall')
  }
  const snapshot = stat(statePath) ? read(statePath) : null
  if (!snapshot && uninstall) return console.log('无需卸载')
  if (!snapshot && action === 'sync') throw new Error('请先执行 pnpm run setup')
  const before = snapshot ? JSON.parse(snapshot) : { links: {} }
  if (snapshot && before.codex !== codex) throw new Error('CODEX_HOME 与安装时不同')
  if (!uninstall) {
    checkCommand('pnpm')
    for (const [command, tool] of Object.entries(load('cli'))) {
      for (const dependency of tool.requires ?? []) checkCommand(dependency)
      checkCommand(command)
    }
  }
  if (doctor && !snapshot) warn('尚未执行 setup')
  const wanted = uninstall ? new Map() : targets(before.links)
  const next = { codex, links: planLinks(before.links, wanted) }
  planToml(before, next)
  for (const message of warnings) console.warn('提示 ' + message)
  for (const step of steps) console.log(step.label)
  const changed = uninstall || steps.length || !isDeepStrictEqual(before, next)
  console.log('入口 ' + wanted.size + '，文件操作 ' + steps.length + '，提示 ' + warnings.size)
  if (doctor) {
    if (changed || warnings.size) process.exitCode = 1
    return
  }
  if (!changed || flags['dry-run']) return
  if (!flags.yes) {
    if (!process.stdin.isTTY) throw new Error('非交互执行请指定 --yes')
    const input = createInterface({ input: process.stdin, output: process.stdout })
    try {
      if ((await input.question('应用以上变更？[y/N] ')).toLowerCase() !== 'y') return
    } finally { input.close() }
  }
  apply(next, snapshot)
  console.log('完成 ' + action)
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
