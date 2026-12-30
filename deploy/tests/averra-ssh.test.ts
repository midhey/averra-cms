import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { bash, pathEntry, posix, systemBin, tempDir } from './bash'
import { CLOUD_INIT_STUB, fakeSsh, SSH_KEY, type SshFakes } from './fake-ssh'

// Защита сервера в deploy/averra.sh: harden-ssh (вход по SSH только по ключу) и
// disable-qemu-agent. sshd, getent, id и systemctl — подделки первыми в PATH: настоящие /etc/ssh и
// systemd машины тесты не трогают. Настоящий sshd на VPS — чек-лист живой проверки

const script = posix(fileURLToPath(new URL('../averra.sh', import.meta.url)))

const DROPIN = `# Averra: вход по SSH только по ключу. Ведёт averra.sh harden-ssh (его зовёт и install.sh).
# Номер 00 — чтобы этот файл читался первым: sshd берёт первое значение, и файл хостера
# 50-cloud-init.conf с PasswordAuthentication yes его не перебьёт.
# Вернуть вход по паролю: удалить файл, затем systemctl reload ssh
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
`

function setup(fakes: SshFakes & { maskFails?: boolean } = {}) {
  const root = tempDir('averra-ssh')
  const bin = join(root, 'bin')
  mkdirSync(bin)
  const ssh = fakeSsh(root, bin, fakes)
  const systemctlLog = join(root, 'systemctl.log')
  const write = (name: string, body: string) =>
    writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 })
  write('getent', `${ssh.getentPasswd}\nexit 2`)
  // Без sudo скрипт берёт пользователя из id -un: как у root
  write('id', `[[ "$*" != -un ]] || { echo root; exit 0; }\nexec ${systemBin}/id "$@"`)
  write(
    'systemctl',
    `printf '%s\\n' "$*" >> "${posix(systemctlLog)}"
${fakes.maskFails ? '[[ "$1" != mask ]] || { echo "Failed to mask unit: Access denied" >&2; exit 1; }' : ''}`,
  )
  function run(args: string[], env: Record<string, string> = {}) {
    const result = spawnSync(
      bash,
      ['-c', 'PATH="$AVERRA_FAKE_BIN:$PATH" exec bash "$@"', 'bash', script, ...args],
      {
        encoding: 'utf8',
        env: { ...process.env, AVERRA_FAKE_BIN: pathEntry(bin), ...ssh.env, ...env },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    )
    return {
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
      output: result.stdout + result.stderr,
    }
  }
  const systemctl = () => (existsSync(systemctlLog) ? readFileSync(systemctlLog, 'utf8') : '')
  return { run, ssh, systemctl }
}

describe('harden-ssh: вход по SSH только по ключу', () => {
  it('ключ есть — 00-averra-hardening.conf, sshd -t до и после записи, проверка итога, перезагрузка ssh', () => {
    const { run, ssh, systemctl } = setup()
    const result = run(['harden-ssh'])
    expect(result.status, result.output).toBe(0)
    expect(ssh.dropin()).toBe(DROPIN)
    // Номер 00 — раньше файла хостера: sshd берёт первое значение
    expect(ssh.files()).toEqual(['00-averra-hardening.conf', '50-cloud-init.conf'])
    // Ключи ищутся там, куда смотрит sshd; итог проверяется для входа root
    expect(ssh.calls()).toBe(
      [
        '-T -C user=studio,host=localhost,addr=127.0.0.1',
        '-t',
        '-t',
        '-T -C user=root,host=localhost,addr=127.0.0.1',
        '',
      ].join('\n'),
    )
    expect(systemctl()).toBe('try-reload-or-restart ssh.service\n')
    expect(result.stdout).toContain('ключей у studio — 1')
    expect(result.stdout).toContain('Вход по SSH — только по ключу')
    expect(result.stdout).toContain(
      'Не закрывайте её, пока в новом окне не проверите вход по ключу',
    )
  })

  it('повторный запуск — тот же файл и тот же итог, временных файлов не остаётся', () => {
    const { run, ssh, systemctl } = setup()
    expect(run(['harden-ssh']).status).toBe(0)
    const again = run(['harden-ssh'])
    expect(again.status, again.output).toBe(0)
    expect(again.stdout).toContain('00-averra-hardening.conf уже на месте')
    expect(ssh.dropin()).toBe(DROPIN)
    expect(ssh.files()).toEqual(['00-averra-hardening.conf', '50-cloud-init.conf'])
    expect(systemctl()).toBe(
      'try-reload-or-restart ssh.service\ntry-reload-or-restart ssh.service\n',
    )
  })

  it('сервер, закрытый вручную тем же файлом, — файл заменяется нашим и остаётся один', () => {
    // Так закрывали сервер руками до этой команды: те же три строки без комментариев
    const { run, ssh } = setup()
    writeFileSync(
      join(ssh.sshdDir, '00-averra-hardening.conf'),
      'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin prohibit-password\n',
    )
    const result = run(['harden-ssh'])
    expect(result.status, result.output).toBe(0)
    expect(result.stdout).toContain('Записал')
    expect(ssh.dropin()).toBe(DROPIN)
    expect(ssh.files()).toEqual(['00-averra-hardening.conf', '50-cloud-init.conf'])
    // Прежний файл другой версии — тоже целиком
    writeFileSync(join(ssh.sshdDir, '00-averra-hardening.conf'), 'PasswordAuthentication no\n')
    expect(run(['harden-ssh']).status).toBe(0)
    expect(ssh.dropin()).toBe(DROPIN)
    expect(ssh.files()).toEqual(['00-averra-hardening.conf', '50-cloud-init.conf'])
  })

  it('ключа нет — отказ по-русски, файла нет, sshd не перезагружается', () => {
    const cases: { name: string; keys: string[] | null }[] = [
      { name: 'нет файла', keys: null },
      { name: 'пустой файл', keys: [] },
      { name: 'только комментарии', keys: [`# ${SSH_KEY}`, '   '] },
      // Заглушка cloud-init: ключ есть, а в оболочку не пускает
      { name: 'только ключ с command=', keys: [CLOUD_INIT_STUB] },
      { name: 'не ключ', keys: ['ssh-ed25519 короткий'] },
    ]
    for (const { name, keys } of cases) {
      const { run, ssh, systemctl } = setup({ keys })
      const result = run(['harden-ssh'])
      expect(result.status, name).toBe(1)
      expect(result.stderr, name).toContain('у studio нет ни одного ключа SSH (')
      expect(result.stderr, name).toContain('/home/studio/.ssh/authorized_keys ')
      expect(result.stderr, name).toContain('на сервер будет не войти')
      expect(result.stderr, name).toContain('ssh-copy-id studio@<сервер>')
      expect(ssh.dropin(), name).toBeNull()
      expect(ssh.calls(), name).not.toMatch(/^-t$/m)
      expect(systemctl(), name).toBe('')
    }
  })

  it('ключ рядом с заглушкой и комментариями считается; ключи из authorized_keys2 тоже', () => {
    const mixed = setup({ keys: ['# мой ключ', CLOUD_INIT_STUB, `from="10.0.0.1" ${SSH_KEY}`] })
    expect(mixed.run(['harden-ssh']).stdout).toContain('ключей у studio — 1')
    const second = setup({ keys: null })
    writeFileSync(join(second.ssh.home, '.ssh', 'authorized_keys2'), `${SSH_KEY}\n`)
    expect(second.run(['harden-ssh']).status).toBe(0)
  })

  it('без sudo — ключи самого root; под sudo — ключи SUDO_USER, а не root', () => {
    const asRoot = setup({ keys: null, rootKeys: [SSH_KEY] })
    const root = asRoot.run(['harden-ssh'], { SUDO_USER: '' })
    expect(root.status, root.output).toBe(0)
    expect(root.stdout).toContain('ключей у root — 1')
    // Под sudo у studio ключа нет — ключ root его не спасёт: войти он сможет только паролем
    const viaSudo = setup({ keys: null, rootKeys: [SSH_KEY] })
    expect(viaSudo.run(['harden-ssh']).stderr).toContain('у studio нет ни одного ключа SSH')
  })

  it('AuthorizedKeysFile из настроек sshd: %h и %u, путь от корня и от домашней папки', () => {
    const custom = setup({ keys: null, authorizedKeysFile: '%h/.ssh/keys-%u none' })
    writeFileSync(join(custom.ssh.home, '.ssh', 'keys-studio'), `${SSH_KEY}\n`)
    expect(custom.run(['harden-ssh']).status).toBe(0)
    // Ключ лежит в обычном файле, но sshd его не читает — значит, войти им нельзя
    const elsewhere = setup({ authorizedKeysFile: '.ssh/other' })
    const result = elsewhere.run(['harden-ssh'])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('/home/studio/.ssh/other)')
  })

  it('sshd -t не принял файл — прежнее состояние вернулось, sshd не перезагружался', () => {
    const fresh = setup({ rejectsDropin: 'Bad configuration option: KbdInteractiveAuthentication' })
    const result = fresh.run(['harden-ssh'])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(
      'sshd не принял настройки (sshd -t): Bad configuration option: KbdInteractiveAuthentication',
    )
    expect(result.stderr).toContain('sshd не перезагружал: вход прежний')
    expect(fresh.ssh.dropin()).toBeNull()
    expect(fresh.ssh.files()).toEqual(['50-cloud-init.conf'])
    expect(fresh.systemctl()).toBe('')
    // Прежний файл другой версии возвращается как был
    const previous = setup({
      rejectsDropin: 'Bad configuration option: KbdInteractiveAuthentication',
    })
    writeFileSync(join(previous.ssh.sshdDir, '00-averra-hardening.conf'), 'PermitRootLogin no\n')
    expect(previous.run(['harden-ssh']).status).toBe(1)
    expect(previous.ssh.dropin()).toBe('PermitRootLogin no\n')
    expect(previous.ssh.files()).toEqual(['00-averra-hardening.conf', '50-cloud-init.conf'])
  })

  it('настройки sshd сломаны и без нас — отказ до записи, с причиной из sshd -t', () => {
    const { run, ssh, systemctl } = setup({
      brokenConfig: 'line 12: Bad configuration option: Foo',
    })
    const result = run(['harden-ssh'])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(
      'настройки sshd уже с ошибкой (sshd -t): line 12: Bad configuration option: Foo',
    )
    expect(ssh.dropin()).toBeNull()
    expect(systemctl()).toBe('')
  })

  it('другой файл перебил наш — sshd перезагружен, но отказ называет, что осталось открытым', () => {
    const { run, ssh, systemctl } = setup({ overridden: true })
    const result = run(['harden-ssh'])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(
      'sshd всё равно берёт для входа root: PasswordAuthentication yes.',
    )
    expect(result.stderr).toContain('читается раньше 00-averra-hardening.conf')
    // Файл только закрывает — он остаётся, и перезагрузка не хуже, чем без неё
    expect(ssh.dropin()).toBe(DROPIN)
    expect(systemctl()).toBe('try-reload-or-restart ssh.service\n')
  })

  it('--check только проверяет: без записи и перезагрузки; без ключа — тот же отказ', () => {
    const ok = setup()
    const result = ok.run(['harden-ssh', '--check'])
    expect(result.status, result.output).toBe(0)
    expect(result.stdout).toBe('  SSH: ключей у studio — 1, вход по паролю можно закрыть\n')
    expect(ok.ssh.dropin()).toBeNull()
    expect(ok.ssh.calls()).not.toMatch(/^-t$/m)
    expect(ok.systemctl()).toBe('')
    const noKey = setup({ keys: null })
    expect(noKey.run(['harden-ssh', '--check']).stderr).toContain('нет ни одного ключа SSH')
  })

  it('непонятный аргумент — ошибка', () => {
    const { run, ssh } = setup()
    const result = run(['harden-ssh', '--force'])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('непонятный аргумент: --force')
    expect(ssh.dropin()).toBeNull()
  })
})

describe('disable-qemu-agent', () => {
  it('выключает, останавливает и маскирует агент; повторный запуск — то же самое', () => {
    const { run, systemctl } = setup()
    const result = run(['disable-qemu-agent'])
    expect(result.status, result.output).toBe(0)
    // mask обязателен: агент запускает udev, disable его не остановит
    expect(systemctl()).toBe(
      'disable --now qemu-guest-agent.service\nmask --now qemu-guest-agent.service\n',
    )
    expect(result.stdout).toContain('«сбросить пароль» и «добавить ключ SSH» в панели')
    expect(result.stdout).toContain('Вернуть: systemctl unmask qemu-guest-agent')
    expect(run(['disable-qemu-agent']).status).toBe(0)
  })

  it('mask не прошёл — отказ', () => {
    const { run } = setup({ maskFails: true })
    const result = run(['disable-qemu-agent'])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('qemu-guest-agent не замаскирован')
  })
})
