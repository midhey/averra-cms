import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathEntry, posix } from './bash'

// Подделки для защиты SSH (averra.sh harden-ssh и шаг установщика): sshd, домашние папки с
// authorized_keys и ответ getent passwd. Настоящие sshd и /etc/ssh тесты не трогают: папку настроек
// задаёт AVERRA_SSHD_DIR, а sshd из подделок стоит в PATH первым

/** Кто ставит под sudo (SUDO_USER) */
export const SSH_USER = 'studio'
/** Ключ, которым можно войти */
export const SSH_KEY =
  'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl studio@laptop'
/** Заглушка cloud-init у root: ключ есть, но пускает только в команду «войдите как ubuntu» */
export const CLOUD_INIT_STUB = `no-port-forwarding,no-agent-forwarding,no-X11-forwarding,command="echo 'Please login as the user \\"ubuntu\\" rather than the user \\"root\\".';echo;sleep 10;exit 142" ${SSH_KEY}`

export type SshFakes = {
  /** Строки authorized_keys того, кто ставит; null — файла нет. По умолчанию — один ключ */
  keys?: string[] | null
  /** Строки authorized_keys root (запуск без sudo); по умолчанию файла нет */
  rootKeys?: string[]
  /** AuthorizedKeysFile, который отвечает sshd -T */
  authorizedKeysFile?: string
  /** sshd -t не принимает настройки, когда есть 00-averra-hardening.conf: что он печатает */
  rejectsDropin?: string
  /** sshd -t не принимает настройки и без нашего файла */
  brokenConfig?: string
  /** Файл, который читается раньше 00-averra-hardening.conf, оставляет вход по паролю */
  overridden?: boolean
}

export function fakeSsh(root: string, bin: string, fakes: SshFakes = {}) {
  const home = join(root, 'home', SSH_USER)
  const rootHome = join(root, 'home', 'root')
  const sshdDir = join(root, 'sshd_config.d')
  const log = join(root, 'sshd.log')
  for (const dir of [join(home, '.ssh'), join(rootHome, '.ssh'), sshdDir]) {
    mkdirSync(dir, { recursive: true })
  }
  // Файл хостера, ради которого наш — с номером 00
  writeFileSync(
    join(sshdDir, '50-cloud-init.conf'),
    'PasswordAuthentication yes\nPermitRootLogin yes\n',
  )
  if (fakes.keys !== null) {
    writeFileSync(
      join(home, '.ssh', 'authorized_keys'),
      `${(fakes.keys ?? [SSH_KEY]).join('\n')}\n`,
    )
  }
  if (fakes.rootKeys) {
    writeFileSync(join(rootHome, '.ssh', 'authorized_keys'), `${fakes.rootKeys.join('\n')}\n`)
  }
  const keysFile = fakes.authorizedKeysFile ?? '.ssh/authorized_keys .ssh/authorized_keys2'
  // sshd -T отвечает итоговыми значениями: из нашего файла, если он есть, иначе — как у хостера.
  // prohibit-password он печатает прежним именем without-password, как настоящий
  const rules = [
    fakes.overridden ? '' : `! grep -qx 'PasswordAuthentication no' "$conf" || password=no`,
    `! grep -qx 'KbdInteractiveAuthentication no' "$conf" || kbd=no`,
    `! grep -qx 'PermitRootLogin prohibit-password' "$conf" || rootlogin=without-password`,
  ]
  writeFileSync(
    join(bin, 'sshd'),
    `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "${posix(log)}"
conf="$AVERRA_SSHD_DIR/00-averra-hardening.conf"
case "$1" in
  -t)
    ${fakes.brokenConfig ? `echo '${fakes.brokenConfig}' >&2; exit 255` : ':'}
    ${fakes.rejectsDropin ? `[[ ! -f "$conf" ]] || { echo '${fakes.rejectsDropin}' >&2; exit 255; }` : ':'}
    ;;
  -T)
    password=yes kbd=yes rootlogin=yes
    if [[ -f "$conf" ]]; then
      ${rules.filter(Boolean).join('\n      ')}
    fi
    printf 'port 22\\nauthorizedkeysfile %s\\npasswordauthentication %s\\nkbdinteractiveauthentication %s\\npermitrootlogin %s\\n' '${keysFile}' "$password" "$kbd" "$rootlogin"
    ;;
  *) exit 1 ;;
esac
`,
    { mode: 0o755 },
  )
  return {
    home,
    sshdDir,
    /** Окружение запуска: кто ставит и папка настроек sshd */
    env: { SUDO_USER: SSH_USER, AVERRA_SSHD_DIR: posix(sshdDir) },
    /** Начало подделки getent: ответ на getent passwd <пользователь> */
    getentPasswd: `if [[ "$1" == passwd ]]; then
  case "$2" in
    ${SSH_USER}) echo '${SSH_USER}:x:1000:1000::${pathEntry(home)}:/bin/bash' ;;
    root) echo 'root:x:0:0:root:${pathEntry(rootHome)}:/bin/bash' ;;
    *) exit 2 ;;
  esac
  exit 0
fi`,
    /** С чем звали sshd */
    calls: () => (existsSync(log) ? readFileSync(log, 'utf8') : ''),
    /** Наш файл настроек; null — его нет */
    dropin: () =>
      existsSync(join(sshdDir, '00-averra-hardening.conf'))
        ? readFileSync(join(sshdDir, '00-averra-hardening.conf'), 'utf8')
        : null,
    /** Что лежит в папке настроек: временных файлов оставаться не должно */
    files: () => readdirSync(sshdDir).sort(),
  }
}
