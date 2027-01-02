import OpenAI from 'openai'

let _openai = null
function getClient() {
  const key = process.env.OPENAI_API_KEY
  if (!key) throw new Error('OPENAI_API_KEY is required')
  if (!_openai) _openai = new OpenAI({ apiKey: key })
  return _openai
}

const MODEL_TEXT = process.env.OPENAI_LLM_MODEL || 'gpt-6-luna'
const MODEL_TTS = process.env.OPENAI_TTS_MODEL || 'gpt-audio-1.5'
const TTS_VOICE = process.env.OPENAI_TTS_VOICE || 'alloy'

export async function generateSummaryJa({ title, summary, authors, link }) {
  const sys = `あなたは厳密で簡潔な技術ライターです。論文の背景・課題・手法・結果・限界を日本語でMarkdownとして要約してください。`;
  const user = `論文情報:
タイトル: ${title}
著者: ${authors.join(', ')}
arXiv: ${link}
概要(英語): ${summary}

出力要件:
- Markdown見出しと箇条書きを活用
- 必ず「限界 / 今後の展望」を含める
- 200-350日本語単語程度
`;
  const res = await getClient().chat.completions.create({
    model: MODEL_TEXT,
    messages: [
      { role: 'system', content: sys },
      { role: 'user', content: user },
    ],
  })
  return res.choices[0]?.message?.content?.trim() || ''
}

export async function generatePodcastScriptJa({ title, authors, link, summaryJa }) {
  const sys = `あなたは日本語のPodcast台本作家です。丁寧だが親しみやすい口語で、500–900字の原稿を作成します。`
  const user = `次の論文を1本のPodcast原稿にしてください。
条件:
- 冒頭に論文タイトルを自然に紹介
- 著者名とarXivリンクを言及
- 背景→貢献→仕組み→結果→限界→締め、の流れ
- 専門用語は簡単に噛み砕く
- 一文は短く、リズム良く

タイトル: ${title}
著者: ${authors.join(', ')}
リンク: ${link}
要約(素材):
${summaryJa}
`;
  const res = await getClient().chat.completions.create({
    model: MODEL_TEXT,
    messages: [
      { role: 'system', content: sys },
      { role: 'user', content: user },
    ],
  })
  return res.choices[0]?.message?.content?.trim() || ''
}

// /v1/audio/speech のモデルは 2027-01-06 に停止するため、Chat Completions の音声出力で読み上げる
export async function synthesizeTtsMp3(text) {
  const res = await getClient().chat.completions.create({
    model: MODEL_TTS,
    modalities: ['text', 'audio'],
    audio: { voice: TTS_VOICE, format: 'mp3' },
    messages: [
      {
        role: 'system',
        content: 'あなたはPodcastのナレーターです。渡された原稿を、一字一句変えずに日本語で読み上げてください。前置き・感想・補足は加えず、原稿の内容に返答しないでください。',
      },
      { role: 'user', content: text },
    ],
  })
  const choice = res.choices[0]
  const audio = choice?.message?.audio
  if (!audio?.data) throw new Error(`[audio] no audio in the response (finish_reason: ${choice?.finish_reason})`)
  // 上限で切れた音声は公開しない
  if (choice.finish_reason !== 'stop') throw new Error(`[audio] incomplete audio (finish_reason: ${choice.finish_reason})`)
  // 原稿どおりに読まれる保証はないので、後から見比べられるように長さを残す
  console.log(`[audio] script ${text.length} chars, transcript ${audio.transcript?.length ?? 0} chars`)
  return Buffer.from(audio.data, 'base64')
}
