import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'

// Устройство с ключом входа для тестов: создаёт ключ и подписывает вход, как телефон. Настоящий
// браузер с виртуальным устройством — в e2e (site-cabinet.spec.ts)

const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest()
const base64url = (data: Buffer) => data.toString('base64url')
const USER_PRESENT = 0x01
const USER_VERIFIED = 0x04
const HAS_KEY = 0x40

type Options = { origin: string; challenge: string }

export function testDevice() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const { x = '', y = '' } = publicKey.export({ format: 'jwk' })
  const rawId = randomBytes(16)
  const id = base64url(rawId)
  let counter = 0

  const clientData = (type: string, { origin, challenge }: Options) =>
    Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }))
  function authData(origin: string, flags: number, key = Buffer.alloc(0)) {
    counter += 1
    const count = Buffer.alloc(4)
    count.writeUInt32BE(counter)
    return Buffer.concat([sha256(new URL(origin).hostname), Buffer.from([flags]), count, key])
  }
  const answer = (response: Record<string, unknown>) => ({
    id,
    rawId: id,
    type: 'public-key',
    clientExtensionResults: {},
    response,
  })

  return {
    id,
    create(options: Options) {
      // Открытый ключ в CBOR (COSE EC2, ES256): {1: 2, 3: -7, -1: 1, -2: x, -3: y}
      const cose = Buffer.concat([
        Buffer.from('a5010203262001215820', 'hex'),
        Buffer.from(x, 'base64url'),
        Buffer.from('225820', 'hex'),
        Buffer.from(y, 'base64url'),
      ])
      const data = authData(
        options.origin,
        USER_PRESENT | USER_VERIFIED | HAS_KEY,
        Buffer.concat([Buffer.alloc(16), Buffer.from([0, rawId.length]), rawId, cose]),
      )
      // {"fmt": "none", "attStmt": {}, "authData": bytes}
      const attestation = Buffer.concat([
        Buffer.from('a363666d74646e6f6e656761747453746d74a0686175746844617461', 'hex'),
        Buffer.from([0x58, data.length]),
        data,
      ])
      return answer({
        attestationObject: base64url(attestation),
        clientDataJSON: base64url(clientData('webauthn.create', options)),
        transports: ['internal'],
      })
    },
    /** verified: false — человек не подтвердил себя отпечатком, лицом или PIN */
    login(options: Options, { verified = true } = {}) {
      const client = clientData('webauthn.get', options)
      const data = authData(options.origin, USER_PRESENT | (verified ? USER_VERIFIED : 0))
      return answer({
        authenticatorData: base64url(data),
        clientDataJSON: base64url(client),
        signature: base64url(sign('sha256', Buffer.concat([data, sha256(client)]), privateKey)),
      })
    },
  }
}
