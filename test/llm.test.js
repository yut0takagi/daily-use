import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'

// 本物の API は呼ばず、手元のサーバーに向ける
let server, llm, reply
let requests = []

before(async () => {
  server = http.createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    requests.push({ url: req.url, body: JSON.parse(body) })
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ choices: [reply] }))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  process.env.OPENAI_API_KEY = 'test'
  process.env.OPENAI_BASE_URL = `http://127.0.0.1:${server.address().port}/v1`
  delete process.env.OPENAI_LLM_MODEL
  delete process.env.OPENAI_TTS_MODEL
  delete process.env.OPENAI_TTS_VOICE
  llm = await import('../app/llm.js')
})

after(() => {
  server.close()
  server.closeAllConnections()
})

beforeEach(() => {
  requests = []
})

const paper = { title: 'T', summary: 'S', authors: ['A'], link: 'L', summaryJa: '要約' }

test('音声を Chat Completions で作り、mp3 のバイト列を返す', async () => {
  const mp3 = Buffer.from([0xff, 0xfb, 0x00, 0x80])
  reply = { finish_reason: 'stop', message: { audio: { data: mp3.toString('base64'), transcript: 'こんにちは' } } }
  assert.deepEqual(await llm.synthesizeTtsMp3('こんにちは'), mp3)
  const { url, body } = requests[0]
  assert.equal(url, '/v1/chat/completions')
  assert.equal(body.model, 'gpt-audio-1.5')
  assert.deepEqual(body.modalities, ['text', 'audio'])
  assert.deepEqual(body.audio, { voice: 'alloy', format: 'mp3' })
  assert.equal(body.messages.at(-1).content, 'こんにちは')
})

test('音声が無い応答はエラーにする', async () => {
  reply = { finish_reason: 'stop', message: { content: '読めません' } }
  await assert.rejects(llm.synthesizeTtsMp3('x'), /no audio/)
})

test('途中で切れた音声はエラーにする', async () => {
  reply = { finish_reason: 'length', message: { audio: { data: 'AAAA', transcript: '' } } }
  await assert.rejects(llm.synthesizeTtsMp3('x'), /incomplete audio/)
})

test('要約と台本は gpt-6-luna で作り、temperature を送らない', async () => {
  reply = { finish_reason: 'stop', message: { content: ' 本文 ' } }
  assert.equal(await llm.generateSummaryJa(paper), '本文')
  assert.equal(await llm.generatePodcastScriptJa(paper), '本文')
  assert.equal(requests.length, 2)
  for (const { body } of requests) {
    assert.equal(body.model, 'gpt-6-luna')
    assert.ok(!('temperature' in body))
  }
})
