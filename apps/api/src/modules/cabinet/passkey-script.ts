/** Адрес скрипта. CSP кабинета разрешает только его */
export const PASSKEY_SCRIPT_PATH = '/account/passkey.js'
/** Сюда скрипт шлёт запросы. CSP кабинета разрешает только этот раздел */
export const PASSKEY_REQUESTS_PATH = '/account/passkey/'

// Единственный скрипт кабинета: без него браузер не умеет говорить с устройством. Он только открывает
// окно ключа и передаёт ответ на сервер. Без JavaScript кнопок ключа не видно (они hidden), вход по
// коду работает как всегда. Кодировка base64url — руками: готовая (parseCreationOptionsFromJSON)
// есть только в свежих браузерах
export const passkeyScript = `(() => {
  'use strict'
  if (!window.PublicKeyCredential || !navigator.credentials) return

  const decode = (text) => {
    const base64 = text.replace(/-/g, '+').replace(/_/g, '/')
    return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
  }
  const encode = (buffer) =>
    btoa(String.fromCharCode(...new Uint8Array(buffer)))
      .replace(/\\+/g, '-')
      .replace(/\\//g, '_')
      .replace(/=+$/, '')
  const ids = (list) => (list || []).map((item) => ({ ...item, id: decode(item.id) }))

  async function send(path, credential) {
    const response = await fetch('${PASSKEY_REQUESTS_PATH}' + path, {
      method: 'POST',
      body: new URLSearchParams(credential ? { credential: JSON.stringify(credential) } : {}),
    })
    const answer = await response.json().catch(() => null)
    if (response.ok && answer) return answer
    throw Object.assign(new Error(), { text: answer && answer.error && answer.error.message })
  }

  const actions = {
    async login() {
      const options = await send('login-options')
      const key = await navigator.credentials.get({
        publicKey: {
          ...options,
          challenge: decode(options.challenge),
          allowCredentials: ids(options.allowCredentials),
        },
      })
      const { authenticatorData, clientDataJSON, signature, userHandle } = key.response
      return send('login', {
        id: key.id,
        rawId: encode(key.rawId),
        type: key.type,
        clientExtensionResults: {},
        response: {
          authenticatorData: encode(authenticatorData),
          clientDataJSON: encode(clientDataJSON),
          signature: encode(signature),
          ...(userHandle ? { userHandle: encode(userHandle) } : {}),
        },
      })
    },
    async add() {
      const options = await send('add-options')
      const key = await navigator.credentials.create({
        publicKey: {
          ...options,
          challenge: decode(options.challenge),
          user: { ...options.user, id: decode(options.user.id) },
          excludeCredentials: ids(options.excludeCredentials),
        },
      })
      const { attestationObject, clientDataJSON } = key.response
      return send('add', {
        id: key.id,
        rawId: encode(key.rawId),
        type: key.type,
        clientExtensionResults: {},
        response: {
          attestationObject: encode(attestationObject),
          clientDataJSON: encode(clientDataJSON),
          transports: key.response.getTransports ? key.response.getTransports() : [],
        },
      })
    },
  }
  const messages = {
    login: 'Не получилось войти. Попробуйте ещё раз или получите код на почту',
    add: 'Не получилось включить. Попробуйте ещё раз — или входите по коду, как сейчас',
  }

  for (const block of document.querySelectorAll('[data-passkey]')) {
    const action = block.dataset.passkey
    const button = block.querySelector('button')
    const error = block.querySelector('[role="alert"]')
    block.hidden = false
    button.addEventListener('click', async () => {
      button.disabled = true
      error.hidden = true
      try {
        await actions[action]()
        location.assign(block.dataset.next)
      } catch (problem) {
        // InvalidStateError — ключ этого устройства уже есть
        error.textContent =
          problem.name === 'InvalidStateError'
            ? 'Это устройство уже добавлено'
            : problem.text || messages[action]
        error.hidden = false
        button.disabled = false
      }
    })
  }

  // Устройство умеет отпечаток, лицо или PIN — после входа по коду предложим включить ключ
  const flags = document.querySelectorAll('input[name="passkey"]')
  if (flags.length > 0)
    PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().then((able) => {
      if (able) for (const flag of flags) flag.value = '1'
    }, () => {})
})()
`
