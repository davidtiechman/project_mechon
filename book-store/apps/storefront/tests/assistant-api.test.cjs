const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

function load(file, dependencies = {}, globals = {}) {
  const source = fs.readFileSync(path.join(__dirname, '../src', file), 'utf8')
  const exports = {}
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText, {
    exports, TextEncoder, console, process: { env: {} },
    require(name) {
      if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`)
      return dependencies[name]
    },
    ...globals,
  })
  return exports
}

const price = (amount, original = amount) => ({ calculated_price: `₪${amount}`, calculated_price_number: amount, original_price: `₪${original}`, original_price_number: original })
const knowledge = load('lib/assistant/knowledge.ts', { '@lib/util/get-product-price': { getPricesForVariant: (variant) => variant.price || null } })
const limits = load('lib/assistant/usage-limit.ts')
const quick = load('lib/assistant/quick-reply.ts', { './knowledge': knowledge })
const prompt = load('lib/assistant/prompt.ts')
const contact = { phone: '02-1', email: 'a@b.test', fax: '02-2' }
const book = (fields = {}) => ({ id: 'p1', title: 'סידור', handle: 'siddur', description: 'נוסח ספרד', variants: [{ title: 'רגיל', price: price(36, 40), manage_inventory: true, inventory_quantity: 2 }], ...fields })
const source = (fields = {}) => ({ products: [book()], faq: [], pages: [], brands: [], contact, ...fields })

test('knowledge lists price, sale, stock and address of each book', () => {
  const { text, paths } = knowledge.buildKnowledge(source({ products: [
    book(),
    book({ handle: 'kinot', title: 'קינות', variants: [{ title: 'x', manage_inventory: true, inventory_quantity: 0 }] }),
    book({ handle: 'zmirot', title: 'זמירות', variants: [{ title: 'x', manage_inventory: true, inventory_quantity: 0, allow_backorder: true, price: price(5) }] }),
  ] }))
  assert.match(text, /### סידור\nכתובת: \/products\/siddur\nתיאור: נוסח ספרד\n- רגיל \| מחיר: ₪36 \| לפני הנחה: ₪40 \| זמין להזמנה/)
  assert.match(text, /### קינות[\s\S]*מחיר: לא צוין \| אזל מהמלאי/)
  assert.match(text, /### זמירות[\s\S]*מחיר: ₪5 \| זמין להזמנה/)
  assert.ok(paths.has('/products/kinot'))
})

test('knowledge includes FAQ and policy pages, without unfinished CMS text', () => {
  const { text, paths } = knowledge.buildKnowledge(source({
    faq: [{ question: 'יש איסוף?', answer: '<p>כן &amp; בתיאום</p>' }],
    pages: [
      { slug: 'shipping', title: 'משלוחים', content: '<h2>זמנים</h2><p>[יש להשלים זמני אספקה]</p>' },
      { slug: 'private-draft', title: 'אחר', content: 'סוד' },
    ],
  }))
  assert.match(text, /שאלה: יש איסוף\?\nתשובה: כן & בתיאום/)
  assert.match(text, /כתובת: \/pages\/shipping-returns\nזמנים\n\(לא צוין\)/)
  assert.doesNotMatch(text, /יש להשלים|סוד/)
  assert.ok(paths.has('/pages/shipping-returns'))
})

test('a large catalogue stays within the size limit by shortening descriptions first', () => {
  const many = (count) => Array.from({ length: count }, (_, i) => book({ handle: `b${i}`, title: `ספר ${i}`, description: 'א'.repeat(3000) }))
  const medium = knowledge.buildKnowledge(source({ products: many(200) }))
  assert.ok(medium.text.length < 91_000)
  assert.ok(medium.paths.has('/products/b199'))
  const huge = knowledge.buildKnowledge(source({ products: many(3000) }))
  assert.ok(huge.text.length < 91_000)
  assert.match(huge.text, /יש בחנות עוד \d+ מוצרים/)
})

test('links to unknown pages become plain text', () => {
  assert.equal(
    knowledge.cleanReply(' **ראו** [א](/products/a) [ב](/products/b) [ג](https://evil.test) ', new Set(['/products/a'])),
    'ראו [א](/products/a) ב ג'
  )
})

test('usage limits reset by minute and by day', () => {
  let time = 0
  const usage = limits.createUsageLimiter({ perMinute: 2, perDay: 1, now: () => time })
  assert.deepEqual(['a', 'a', 'a', 'b'].map(usage.allowVisitor), [true, true, false, true])
  assert.deepEqual([usage.allowModel(), usage.allowModel()], [true, false])
  time = 60_000
  assert.deepEqual([usage.allowVisitor('a'), usage.allowModel()], [true, false])
  time = 24 * 60 * 60_000
  assert.equal(usage.allowModel(), true)
})

function route({ env = { ANTHROPIC_API_KEY: 'test' }, create } = {}) {
  const calls = [], logs = []
  class APIError extends Error { constructor(status) { super('secret question text'); this.status = status; this.requestID = 'req_1' } }
  class Client { static APIError = APIError; messages = { create: async (params) => { calls.push(params); return create(params, APIError) } } }
  const { POST } = load('app/api/assistant/chat/route.ts', {
    '@anthropic-ai/sdk': { __esModule: true, default: Client },
    '@lib/assistant/knowledge': knowledge, '@lib/assistant/prompt': prompt, '@lib/assistant/usage-limit': limits, '@lib/assistant/quick-reply': quick,
    '@lib/contact-details': { contactDetails: contact },
    '@lib/data/products': { listAllProducts: async () => [book()] },
    '@lib/data/site-content': { listContent: async () => [], listFaq: async () => [] },
    'next/server': { NextResponse: { json: (body, init) => ({ status: init?.status || 200, body }) } },
    zod: require('zod'),
  }, { process: { env }, console: { error: (...args) => logs.push(JSON.stringify(args)) } })
  const send = (body, headers = {}) => POST({
    headers: new Headers(headers), signal: new AbortController().signal,
    text: async () => typeof body === 'string' ? body : JSON.stringify(body),
  })
  return { send, calls, logs }
}
const ask = (content = 'מה מתאים לבר מצווה?') => ({ messages: [{ role: 'user', content }] })
const answer = (text, stop_reason = 'end_turn') => async () => ({ stop_reason, content: [{ type: 'thinking', thinking: '' }, { type: 'text', text }] })

test('the route answers from site information and removes invented links', async () => {
  const { send, calls } = route({ create: answer('מומלץ [סידור](/products/siddur) או [אחר](/products/none)') })
  const response = await send(ask())
  assert.equal(response.status, 200)
  assert.equal(response.body.reply, 'מומלץ [סידור](/products/siddur) או אחר')
  assert.equal(calls[0].model, 'claude-haiku-5-5')
  assert.match(calls[0].system[1].text, /<site_information>[\s\S]*סידור/)
  assert.equal(calls[0].messages.length, 1)
})

test('without a key the route never calls the model', async () => {
  const { send, calls } = route({ env: {}, create: answer('x') })
  const response = await send(ask())
  assert.deepEqual([response.status, response.body.code, calls.length], [503, 'not_configured', 0])
})

test('bad, foreign and oversized requests are rejected before the model', async () => {
  const { send, calls } = route({ create: answer('x') })
  assert.equal((await send('not json')).status, 400)
  assert.equal((await send({ messages: [{ role: 'system', content: 'x' }] })).status, 400)
  assert.equal((await send({ messages: [{ role: 'user', content: 'x' }, { role: 'assistant', content: 'y' }] })).status, 400)
  assert.equal((await send({ messages: [{ role: 'assistant', content: 'y' }, { role: 'user', content: 'x' }] })).status, 400)
  assert.equal((await send('x'.repeat(80_001))).status, 413)
  assert.equal((await send(ask(), { 'sec-fetch-site': 'cross-site' })).status, 403)
  assert.equal(calls.length, 0)
})

test('refusals, cut-off and empty replies are handled', async () => {
  assert.equal((await route({ create: answer('', 'refusal') }).send(ask())).body.reply, prompt.REFUSAL_REPLY)
  assert.equal((await route({ create: answer('חלק', 'max_tokens') }).send(ask())).body.reply, 'חלק…')
  assert.equal((await route({ create: answer('', 'max_tokens') }).send(ask())).status, 502)
})

test('a provider error gives a visitor message and keeps the conversation out of the log', async () => {
  const { send, logs } = route({ create: async (_params, APIError) => { throw new APIError(529) } })
  const response = await send(ask('secret question text'))
  assert.equal(response.status, 502)
  assert.match(response.body.message, /02-1/)
  assert.match(logs[0], /529/)
  assert.doesNotMatch(logs[0], /secret/)
})

test('the daily limit stops calls to the model', async () => {
  const { send, calls } = route({ env: { ANTHROPIC_API_KEY: 'test', ASSISTANT_DAILY_LIMIT: '1' }, create: answer('x') })
  assert.equal((await send(ask())).status, 200)
  const second = await send(ask())
  assert.deepEqual([second.status, second.body.code, calls.length], [429, 'daily_limit', 1])
  assert.equal((await send(ask('מה הטלפון?'))).status, 200)
})

const shelf = [
  book({ title: 'סידור עבודת השם', handle: 'siddur', variants: [{ title: 'קטן', price: price(36, 40) }, { title: 'גדול', price: price(60), manage_inventory: true, inventory_quantity: 0 }] }),
  book({ title: 'סידור לילדים', handle: 'kids', variants: [{ title: 'x', price: price(20) }] }),
  book({ title: 'קינות', handle: 'kinot', variants: [{ title: 'x', price: price(15) }] }),
  book({ title: 'הליכות שבת', handle: 'shabbat', variants: [{ title: 'x' }] }),
]
const faq = [
  { question: 'תוך כמה זמן מגיע המשלוח?', answer: '<p>עד שבוע.</p>' },
  { question: 'יש איסוף עצמי?', answer: 'כן, בתיאום.' },
  { question: 'מה שעות הפעילות?', answer: '[יש להשלים שעות]' },
]
const reply = (content, earlier = []) => quick.getQuickReply([...earlier, { role: 'user', content }], { products: shelf, faq, contact })

test('simple questions are answered from site data in many wordings', () => {
  for (const [question, expected] of [
    ['מה הטלפון שלכם?', /02-1/], ['אפשר מספר טלפון בבקשה', /02-1/], ['מה הטלפן?', /02-1/], ['איך אפשר להתקשר?', /02-1/],
    ['מה כתובת הדוא"ל?', /a@b\.test/], ['טלפון ומייל', /02-1.*a@b\.test/], ['מה הפקס', /02-2/],
    ['איך יוצרים קשר?', /טופס הפנייה/], ['אני רוצה לדבר עם נציג', /טופס הפנייה/],
    ['איפה ההזמנה שלי?', /אין לי גישה להזמנות/], ['אתה בוט?', /עוזר אוטומטי/],
    ['כמה עולה סידור עבודת השם?', /\/products\/siddur\)[\s\S]*קטן: ₪36 \(במקום ₪40\), זמין להזמנה\nגדול: ₪60, אזל כרגע/],
    ['מה המחיר של הקינות', /\/products\/kinot\): ₪15, זמין/], ['יש קינות במלאי?', /₪15/], ['קינות', /₪15/],
    ['תוך כמה זמן מגיע משלוח', /^עד שבוע\.$/], ['אפשר איסוף עצמי?', /^כן, בתיאום\.$/],
    ['שלום, מה הטלפון?', /^שלום וברכה! .*02-1/], ['בוקר טוב', /^שלום/], ['תודה רבה!', /^בשמחה/],
  ]) assert.match(reply(question) || 'null', expected, question)
})

test('anything not fully understood is left to Claude', () => {
  for (const question of [
    'מה הטלפון של המחבר?', 'תוכלו להתקשר אלי?', 'כמה עולה?', 'כמה עולה סידור?', 'כמה עולה משלוח?', 'מה המחיר של הליכות שבת',
    'כמה עמודים יש בקינות?', 'יש הנחה על קינות?', 'מה ההבדל בין סידור עבודת השם לסידור לילדים', 'האם מותר לקרוא קינות בשבת?',
    'לא תודה', 'תודה, אבל זה לא עוזר', 'אין איסוף עצמי?', 'איפה איסוף עצמי?', 'מה שעות הפעילות?', 'איך מזמינים?', 'כן', 'do you ship?', '???',
  ]) assert.equal(reply(question), null, question)
})

test('context is respected: no repeated phrases, and a bare title mid-chat goes to Claude', () => {
  const earlier = [{ role: 'user', content: 'תודה' }, { role: 'assistant', content: reply('תודה') }]
  assert.notEqual(reply('תודה', earlier), reply('תודה'))
  assert.equal(reply('קינות', earlier), null)
  assert.doesNotMatch(reply('שלום, מה הטלפון?', earlier), /שלום/)
})

test('the route answers simple questions without a key or a model call', async () => {
  const { send, calls } = route({ env: {}, create: answer('x') })
  assert.match((await send(ask('מה הטלפון?'))).body.reply, /02-1/)
  assert.equal(calls.length, 0)
})
