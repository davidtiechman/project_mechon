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
const contactFile = load('lib/contact-details.ts')
const accessibility = { name: 'דוד', phone: '053-1112222', email: 'n@b.test' }
const wordTools = load('lib/assistant/words.ts')
const search = load('lib/assistant/search.ts', { './words': wordTools })
const knowledge = load('lib/assistant/knowledge.ts', { './search': search, './site-guide': load('lib/assistant/site-guide.ts'), '@lib/contact-details': contactFile, '@lib/util/brand-tags': load('lib/util/brand-tags.ts'), '@lib/data/institute-projects': load('lib/data/institute-projects.ts'), '@lib/util/get-product-price': { getPricesForVariant: (variant) => variant.price || null } })
const limits = load('lib/assistant/usage-limit.ts')
const quick = load('lib/assistant/quick-reply.ts', { './knowledge': knowledge, './words': wordTools })
const context = load('lib/assistant/context.ts', { './words': wordTools })
const prompt = load('lib/assistant/prompt.ts')
const contact = { phone: '02-1', email: 'a@b.test', fax: '02-2' }
const book = (fields = {}) => ({ id: 'p1', title: 'סידור', handle: 'siddur', description: 'נוסח ספרד', variants: [{ title: 'רגיל', price: price(36, 40), manage_inventory: true, inventory_quantity: 2 }], ...fields })
const source = (fields = {}) => ({ products: [book()], faq: [], pages: [], brands: [], articles: [], contact, accessibility, hasCatalog: false, countries: ['ישראל'], ...fields })

const about = (content, fields, earlier = []) => knowledge.buildKnowledge(source(fields), [...earlier, { role: 'user', content }])

test('every book is listed with price and address, and the asked one in full', () => {
  const { base, relevant, paths } = about('ספרו לי על הסידורים', { products: [
    book({ description: `נוסח ספרד ${'א'.repeat(400)} סוף` }),
    book({ handle: 'kinot', title: 'קינות', description: '', variants: [{ title: 'x', manage_inventory: true, inventory_quantity: 0 }] }),
    book({ handle: 'zmirot', title: 'זמירות', variants: [{ title: 'x', manage_inventory: true, inventory_quantity: 0, allow_backorder: true, price: price(5) }] }),
  ] })
  assert.match(base, /- סידור \| \/products\/siddur \| ₪36 \| נוסח ספרד/)
  assert.match(about('x', { products: [shelf[0]] }).base, /\| קטן ₪36 \/ גדול ₪60 \|/)
  assert.match(base, /- קינות \| \/products\/kinot \| מחיר לא צוין \| אזל מהמלאי/)
  assert.match(base, /- זמירות \| \/products\/zmirot \| ₪5 \| נוסח/)
  assert.match(relevant, /### ספר: סידור[\s\S]* סוף\n- רגיל \| מחיר: ₪36 \| לפני הנחה: ₪40 \| זמין להזמנה/)
  assert.doesNotMatch(relevant, /קינות|זמירות/)
  assert.ok(paths.has('/products/kinot'))
})

test('policy pages are always included, without unfinished CMS text', () => {
  const { base, paths } = about('שלום', { pages: [{ slug: 'shipping', title: 'משלוחים', content: '<h2>זמנים</h2><p>[יש להשלים זמני אספקה]</p>' }] })
  assert.match(base, /כתובת: \/pages\/shipping-returns\nזמנים\n\(לא צוין\)/)
  assert.doesNotMatch(base, /יש להשלים/)
  assert.ok(paths.has('/pages/shipping-returns'))
})

// A site with far more content than today.
const letters = 'אבגדהוזחטיכלמנסעפצקרשת'
const name = (i) => [0, 1, 2, 3, 4].map((n) => letters[(i * (n * 2 + 3) + n * 5 + Math.floor(i / 22) * (n + 1)) % 22]).join('')
const large = (count) => ({
  products: Array.from({ length: count }, (_, i) => book({ title: `ביאורי ${name(i)} ${i}`, handle: `b${i}`, description: `${i === 87 ? 'מתנה נאה לחתן בר מצווה. ' : ''}${'תיאור כללי של הספר ותוכנו. '.repeat(60)}` })),
  faq: Array.from({ length: 150 }, (_, i) => ({ question: i === 140 ? 'האם אפשר לקבל הקדשה אישית?' : `שאלה בנושא ${name(i)} ${i}`, answer: i === 140 ? 'כן, בתיאום מראש.' : 'תשובה כללית. '.repeat(20) })),
  articles: Array.from({ length: 80 }, (_, i) => ({ slug: `a${i}`, title: `מאמר ${i}`, content: `<p>${'דברי פתיחה כלליים. '.repeat(150)}</p>${i === 33 ? '<p>תולדות הדפוס בירושלים ומכונות הדפוס הראשונות.</p>' : ''}<p>${'דברי סיום כלליים. '.repeat(150)}</p>` })),
})

test('with much content, only relevant details are sent and nothing is dropped from the list', () => {
  const content = large(150)
  const start = performance.now()
  const gift = about('מחפש מתנה לבר מצווה', content)
  const elapsed = performance.now() - start
  assert.match(gift.relevant, /### ספר: ביאורי \S+ 87\n/)
  assert.match(gift.base, /\/products\/b149 /)
  assert.match(about('אפשר הקדשה?', content).relevant, /### שאלה נפוצה: האם אפשר לקבל הקדשה אישית\?\nתשובה: כן/)
  const history = about('יש משהו על תולדות הדפוס?', content)
  assert.match(history.relevant, /קטע מתוך מאמר: מאמר 33\nכתובת: \/articles\/a33\n[\s\S]*מכונות הדפוס/)
  assert.ok(history.paths.has('/articles/a33'))
  assert.equal(gift.base, history.base, 'the cached part must not depend on the question')
  for (const { base, relevant } of [gift, history, about('ביאורי תיאור כללי דברי תשובה', large(1000))]) {
    assert.ok(base.length <= 60_200, `base ${base.length}`)
    assert.ok(relevant.length <= 18_100, `relevant ${relevant.length}`)
  }
  assert.ok(elapsed < 2000, `took ${elapsed}ms`)
  console.log(`# 150 books: base ${gift.base.length}, relevant ${gift.relevant.length} characters, ${Math.round(elapsed)} ms`)
})

test('a follow-up question keeps the book linked in the last answer', () => {
  const { relevant } = about('ומה עם הגדול?', large(150), [
    { role: 'user', content: 'משהו' }, { role: 'assistant', content: 'מומלץ [הספר](/products/b42)' },
  ])
  assert.match(relevant, /\/products\/b42\n/)
})

test('replies become plain text with links to real pages only', () => {
  const clean = (text, paths) => knowledge.cleanReply(text, new Set(paths), source())
  assert.equal(clean(' **ראו** [א](/products/a) [ב](/products/b) [ג](https://evil.test) ', ['/products/a']), 'ראו [א](/products/a) ב ג')
  assert.equal(
    clean('<p>מומלץ <a class="x" href="/products/סידור">סידור</a> או <a href="https://evil.test">אחר</a></p>', ['/products/סידור']),
    'מומלץ [סידור](/products/סידור) או אחר'
  )
  assert.equal(clean(`[א](${encodeURI('/products/סידור')})`, ['/products/סידור']), '[א](/products/סידור)')
})

test('only the real phone numbers reach the visitor', () => {
  const real = { contact: { phone: '02-5386591', email: 'a@b.test', fax: '02-5386379' }, accessibility, faq: [{ question: 'מוקד?', answer: '<p>1-800-123-456</p>' }] }
  const clean = (text) => knowledge.cleanReply(text, new Set(), real)
  for (const wrong of ['02-500-1500', '025001500', '050-1234567', '1-700-500-600'])
    assert.equal(clean(`טלפון ${wrong}.`), 'טלפון 02-5386591.', wrong)
  for (const right of ['טלפון 02-538-6591, פקס 02-5386379', 'מוקד 1-800-123-456', 'מיקוד 9447607, ח.פ. 514692946, ₪60.00', 'מסת״ב 978-965-0000-12-3'])
    assert.equal(clean(right), right)
  const { base } = about('שלום', { ...real, pages: [{ slug: 'contact', title: 'צור קשר', content: '<p>טלפון: 02-500-1500</p>' }] })
  assert.doesNotMatch(base, /500-1500/)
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
    '@lib/assistant/context': context, '@lib/assistant/knowledge': knowledge, '@lib/assistant/prompt': prompt, '@lib/assistant/usage-limit': limits, '@lib/assistant/quick-reply': quick,
    '@lib/contact-details': { contactDetails: contact, accessibilityContact: accessibility },
    '@lib/data/products': { listAllProducts: async () => [book()] },
    '@lib/data/site-content': { listContent: async () => [], listFaq: async () => [], listAllArticles: async () => [], getActiveCatalog: async () => null },
    '@lib/data/regions': { listRegions: async () => [{ countries: [{ iso_2: 'il' }] }] },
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
  assert.equal(calls[0].system[1].cache_control.type, 'ephemeral')
  assert.match(calls[0].system[2].text, /<relevant_information>/)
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
const reply = (content, earlier = []) => quick.getQuickReply([...earlier, { role: 'user', content }], { products: shelf, faq, contact, accessibility })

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
    'מה הטלפון של המחבר?', 'תוכלו להתקשר אלי?', 'כמה עולה?', 'מה המספר של ההזמנה?', 'איזה ספר מתאים לילד?', 'איך מזמינים משלוח לחו"ל?', 'כמה עולה משלוח?', 'מה המחיר של הליכות שבת',
    'כמה עמודים יש בקינות?', 'יש הנחה על קינות?', 'מה ההבדל בין סידור עבודת השם לסידור לילדים', 'האם מותר לקרוא קינות בשבת?',
    'לא תודה', 'תודה, אבל זה לא עוזר', 'אין איסוף עצמי?', 'איפה איסוף עצמי?', 'מה שעות הפעילות?', 'כן', 'do you ship?', '???',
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

test('natural wordings from the live shop, with its real book names', () => {
  const live = [
    ['סידור עבודת השם', 'siddur', 60], ['סידור עבודת השם לשבת קודש', 'shabbat', 80], ['סידור לתלמידים - כריכה קשה', 'students', 55],
    ['קינות עבודת השם - כריכה קשה', 'kinot', 36], ['זמירות עבודת השם', 'zmirot', 20], ['זמירות עבודת השם - כריכה רכה', 'zmirot-soft', 10],
  ].map(([title, handle, amount]) => book({ title, handle, variants: [{ title: 'x', price: price(amount) }] }))
  const say = (content) => quick.getQuickReply([{ role: 'user', content }], { products: live, faq: [], contact, accessibility })
  for (const question of ['מה מספר של מכון מעשה רוקח', 'מה המספר שלכם', 'תן לי את המספר']) assert.match(say(question) || 'null', /02-1/, question)
  assert.match(say('כמה עולה סידור עבודת השם'), /^המחיר של \[סידור עבודת השם\]\(\/products\/siddur\): ₪60/)
  assert.match(say('מה המחיר של קינות'), /\/products\/kinot\): ₪36/)
  for (const question of ['כמה עולה הסידור', 'יש לכם סידורים?', 'כמה עולים הסידורים'])
    assert.match(say(question) || 'null', /כמה אפשרויות:\n.*siddur\): ₪60.*\n.*shabbat\): ₪80.*\n.*students\): ₪55/, question)
  assert.match(say('מי אתה?'), /אהרן הידען/)
  assert.match(say('היי מה קורה'), /^שלום/)
  assert.match(say('איך מזמינים?'), /\/store/)
  assert.match(say('איזה ספרים יש לכם?'), /\/store/)
  for (const question of ['מה ההבדל בין הסידורים', 'יש סידור באותיות גדולות?', 'יש לכם ספרים לילדים?', 'איפה אתם נמצאים', 'מה שעות הפתיחה', 'יש?', 'כמה עולה ספר'])
    assert.equal(say(question), null, question)
})

test('questions a visitor asked and the bot could not answer', () => {
  for (const question of ['מי רכז נגישות', 'מי אחראי על נגישות', 'מי אחראי על רכז נגישות', 'מה הטלפון של רכז הנגישות'])
    assert.match(reply(question) || 'null', /דוד.*053-1112222.*n@b\.test/, question)
  for (const question of ['האם חייבים אזור אישי כדי לבצע הזמנה', 'צריך להירשם כדי להזמין?', 'אפשר להזמין בלי חשבון?'])
    assert.match(reply(question) || 'null', /^אין צורך בחשבון/, question)
  for (const question of ['האם יש לי חשבון', 'איך פותחים חשבון', 'האם האתר נגיש']) assert.equal(reply(question), null, question)
})

test('the site guide, series membership and coordinator reach the model', () => {
  const tagged = (title, handle, value) => book({ id: handle, title, handle, tags: [{ value }] })
  const { base, paths } = about('x', {
    products: [tagged('סידור לתלמידים', 'students', 'תלמידים'), tagged('ספר חדש', 'new', 'מוצר חדש'), book({ id: 'q', title: 'קינות', handle: 'kinot' })],
    brands: [{ id: 'b1', title: 'נשים וילדים', slug: 'women-children' }, { id: 'b2', title: 'עבודת השם', slug: 'avodat-hashem', products: [{ id: 'q' }] }, { id: 'b3', title: 'פרשת מרדכי', slug: 'pm' }],
    pages: [{ slug: 'accessibility', title: 'נגישות', content: '<p>שם רכז הנגישות: [יש להשלים]<br>טלפון: </p>' }],
  })
  assert.match(base, /- נשים וילדים \| \/brands\/women-children \| ספרים: סידור לתלמידים\n/)
  assert.match(base, /- עבודת השם \| \/brands\/avodat-hashem \| ספרים: קינות\n/)
  assert.match(base, /פרשת מרדכי \| \/brands\/pm \| עדיין אין בסדרה ספרים/)
  assert.match(base, /רכז הנגישות: דוד, טלפון 053-1112222/)
  assert.match(base, /שם רכז הנגישות: דוד/)
  assert.match(base, /אין חובה לפתוח חשבון/)
  assert.match(base, /עדיין אין קטלוג להורדה/)
  assert.match(about('x', { hasCatalog: true }).base, /יש קטלוג להורדה/)
  assert.ok(paths.has('/account'))
})

test('earlier messages go to the model only when the question needs them', async () => {
  const chat = (last, reply = 'תשובה ראשונה.') => [
    { role: 'user', content: 'שאלה ישנה' }, { role: 'assistant', content: 'תשובה ישנה' },
    { role: 'user', content: 'ספרי לי על קינות' }, { role: 'assistant', content: reply },
    { role: 'user', content: 'תודה' }, { role: 'assistant', content: 'בשמחה' + (reply.includes('?') ? '?' : '') },
    { role: 'user', content: last },
  ]
  const count = (...args) => context.selectContext(chat(...args)).length
  for (const question of ['האם יש מע״מ על המוצרים', 'מה זה פרשת מרדכי', 'מי פיתח את האתר הזמין', 'כמה זמן לוקח למשלוח להגיע', 'האם כדי לבצע הזמנה חייבים אזור אישי'])
    assert.equal(count(question), 1, question)
  for (const question of ['לאיזה סוג אנשים זה מיועד', 'וכמה עולה הסידור הגדול', 'ומה עם משלוח לאילת', 'כמה עולה', 'מה ההבדל ביניהם', 'יש משהו זול יותר לילדים', 'לילדים'])
    assert.equal(count(question), 5, question)
  assert.equal(count('מתנה לבר מצווה', 'לאיזה גיל?'), 5, 'an answer to the assistant')
  const [first, reply] = context.selectContext([{ role: 'user', content: 'א' }, { role: 'assistant', content: 'ב'.repeat(3000) }, { role: 'user', content: 'ומה עוד' }])
  assert.deepEqual([first.role, reply.content.length], ['user', 701])

  const { send, calls } = route({ create: answer('תשובה') })
  await send({ messages: chat('האם יש ספר מתנה מיוחד לחתן ולכלה') })
  assert.equal(calls[0].messages.length, 1)
})

test('the provider and model are never named in what the assistant knows', () => {
  const { base } = about('לאן עוברות השאלות')
  assert.match(base, /ספק בינה מלאכותית חיצוני/)
  assert.doesNotMatch(base + prompt.ASSISTANT_INSTRUCTIONS + prompt.REFUSAL_REPLY, /anthropic|claude|haiku|אנתרופיק|קלוד/i)
})

test('faults from a real chat: inner notes, lost context and shipping abroad', async () => {
  const clean = (text) => knowledge.cleanReply(text, new Set(), source())
  assert.equal(clean('המשתמש מבקש "נוסח לבעלים" בלי הקשר. צריך לבקש הבהרה.\n\nלמה הכוונה ב"נוסח"?'), 'למה הכוונה ב"נוסח"?')
  assert.match(clean('המשתמש שואל על מחיר. צריך לענות.'), /^לא הבנתי/)
  assert.equal(clean('הלקוח משלם בקופה.\n\nתודה'), 'הלקוח משלם בקופה.\n\nתודה')

  const size = (content) => context.selectContext([{ role: 'user', content: 'מי הבעלים' }, { role: 'assistant', content: 'מעשה רוקח.' }, { role: 'user', content }]).length
  for (const question of ['תכין לי נוסח לשאלה הנ״ל', 'תכין לי נוסח לבעלים', 'היית אמור לדעת זאת', 'בדרך כלל זה עולה או לא']) assert.equal(size(question), 3, question)
  for (const question of ['האם אפשר לעשות משלוח לחו״ל', 'מה המפתח של אתר הספרים הזמין']) assert.equal(size(question), 1, question)

  const { send, calls } = route({ create: answer('תשובה') })
  await send(ask('האם אפשר לעשות משלוח לחו״ל'))
  assert.match(calls[0].system[1].text, /כתובת בישראל בלבד/)
})
