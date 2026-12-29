const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

function load(file, dependencies = {}, globals = {}) {
  const source = fs.readFileSync(path.join(__dirname, '../src/modules/assistant', file), 'utf8')
  const exports = {}
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, {
    exports, AbortController, DOMException, setTimeout, clearTimeout,
    require(name) {
      if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`)
      return dependencies[name]
    },
    ...globals,
  })
  return exports
}

function hook(provider) {
  const states = [], refs = [], cleanup = []
  let stateIndex = 0, refIndex = 0
  const react = {
    useState(initial) {
      const index = stateIndex++
      if (!(index in states)) states[index] = initial
      return [states[index], value => { states[index] = typeof value === 'function' ? value(states[index]) : value }]
    },
    useRef(initial) { const index = refIndex++; return refs[index] ||= { current: initial } },
    useEffect(effect) { if (!cleanup.length) cleanup.push(effect()) },
  }
  const { useAssistantChat } = load('hooks/use-assistant-chat.ts', { react, '../lib/reply': { getAssistantReply: provider } })
  return {
    render() { stateIndex = 0; refIndex = 0; return useAssistantChat() },
    unmount() { cleanup.forEach(fn => fn?.()) },
  }
}

const expected = 'על השאלה הזאת עדיין אין לי תשובה. אפשר לכתוב לי שם של ספר ולשאול על המחיר, או לפנות אלינו דרך [טופס הפנייה](/pages/contact).'

const json = (status, body) => ({ ok: status < 400, status, json: async () => body })

test('the provider posts only recent text, starting with the visitor, and returns the reply', async () => {
  let call
  const { getAssistantReply } = load('lib/reply.ts', {}, { fetch: async (url, init) => { call = { url, init }; return json(200, { reply: 'תשובה' }) } })
  const { signal } = new AbortController()
  const messages = Array.from({ length: 13 }, (_, i) => ({ id: String(i), role: i % 2 ? 'assistant' : 'user', content: i === 11 ? 'א'.repeat(7000) : `m${i}` }))
  assert.equal(await getAssistantReply(messages, { signal }), 'תשובה')
  assert.equal(call.url, '/api/assistant/chat')
  assert.equal(call.init.signal, signal)
  const sent = JSON.parse(call.init.body).messages
  assert.equal(sent.length, 11)
  assert.deepEqual(sent[0], { role: 'user', content: 'm2' })
  assert.equal(sent[9].content.length, 6000)
})

test('before the service is configured the visitor sees the placeholder reply', async () => {
  const { getAssistantReply } = load('lib/reply.ts', {}, { fetch: async () => json(503, { code: 'not_configured' }) })
  assert.equal(await getAssistantReply([{ role: 'user', content: 'שלום' }], { signal: new AbortController().signal }), expected)
})

test('a server message for the visitor is shown, and a broken response is an error', async () => {
  const messages = [{ role: 'user', content: 'שלום' }]
  const limited = load('lib/reply.ts', {}, { fetch: async () => json(429, { code: 'visitor_limit', message: 'נסו בעוד דקה' }) }).getAssistantReply
  const h = hook(limited)
  await h.render().send('שלום')
  assert.equal(h.render().error, 'נסו בעוד דקה')
  const broken = load('lib/reply.ts', {}, { fetch: async () => ({ ok: true, json: async () => { throw new Error('html') } }) }).getAssistantReply
  await assert.rejects(broken(messages, { signal: new AbortController().signal }), { message: 'Assistant request failed' })
})

test('replies are split into text and links to this site only', () => {
  const { splitReply } = load('lib/reply.ts')
  assert.deepEqual(JSON.parse(JSON.stringify(splitReply('ראו [סידור](/products/siddur) וגם [x](https://evil.test) [y](//evil.test)'))), [
    { text: 'ראו ' }, { text: 'סידור', href: '/products/siddur' }, { text: ' וגם [x](https://evil.test) [y](//evil.test)' },
  ])
})

test('messages appear immediately; duplicate sends are blocked until the reply arrives', async () => {
  let complete, request, calls = 0
  const h = hook((messages) => { calls++; request = messages; return new Promise(resolve => { complete = resolve }) })
  const chat = h.render()
  await chat.send('   ')
  assert.equal(calls, 0)
  const first = chat.send('  שלום  ')
  assert.equal(h.render().messages[0].content, 'שלום')
  assert.equal(h.render().isTyping, true)
  await chat.send('duplicate')
  assert.equal(calls, 1)
  assert.equal(request[0].role, 'user')
  complete(expected)
  await first
  assert.equal(h.render().isTyping, false)
  assert.equal(h.render().messages[1].content, expected)
  const second = h.render().send('עוד שאלה')
  assert.equal(request.length, 3)
  complete(expected)
  await second
  assert.equal(h.render().messages.length, 4)
  assert.equal(new Set(h.render().messages.map(m => m.id)).size, 4)
})

test('unmount aborts the provider and ignores late results', async () => {
  let complete, signal
  const h = hook((_messages, options) => { signal = options.signal; return new Promise(resolve => { complete = resolve }) })
  const pending = h.render().send('שלום')
  h.unmount()
  assert.equal(signal.aborted, true)
  complete(expected)
  await pending
  assert.equal(h.render().messages.length, 1)
})

test('a future provider error is surfaced and releases the send lock', async () => {
  const h = hook(async () => { throw new Error('unavailable') })
  await h.render().send('שלום')
  assert.ok(h.render().error)
  assert.equal(h.render().isTyping, false)
  await h.render().send('ניסיון נוסף')
  assert.equal(h.render().messages.length, 2)
})

test('email addresses are separated from the punctuation around them', () => {
  const { splitReply } = load('lib/reply.ts')
  assert.deepEqual(JSON.parse(JSON.stringify(splitReply('בטלפון 02-5386591 או בדוא״ל 5386591@gmail.com.'))), [
    { text: 'בטלפון ' }, { text: '02-5386591', phone: true }, { text: ' או בדוא״ל ' }, { text: '5386591@gmail.com', email: true }, { text: '.' },
  ])
  for (const plain of ['בפקס 02-5386379', 'פקס: 02-5386379', 'מיקוד 9447607, ח.פ. 514692946, ₪60.00', '978-965-0000-12-3'])
    assert.ok(splitReply(plain).every((part) => !part.phone), plain)
  assert.equal(splitReply('פקס 02-5386379, טלפון 02-5386591').filter((part) => part.phone).length, 1)
})

test('an instant answer waits briefly, and closing the chat ends the wait', async () => {
  const waits = []
  const globals = { fetch: async () => json(200, { reply: 'תשובה' }), Date: { now: () => 0 }, clearTimeout() {} }
  const quick = load('lib/reply.ts', {}, { ...globals, setTimeout: (fn, ms) => { waits.push(ms); fn() } })
  assert.equal(await quick.getAssistantReply([{ role: 'user', content: 'שלום' }], { signal: new AbortController().signal }), 'תשובה')
  assert.deepEqual(waits, [900])
  const controller = new AbortController()
  const stuck = load('lib/reply.ts', {}, { ...globals, setTimeout: () => { queueMicrotask(() => controller.abort()) } })
  await stuck.getAssistantReply([{ role: 'user', content: 'שלום' }], { signal: controller.signal })
})
