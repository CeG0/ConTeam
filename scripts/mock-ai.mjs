import http from 'node:http'

const PORT = Number(process.env.MOCK_AI_PORT || 8787)
const MODEL = 'mock-conteam'
const MODELS = [MODEL, 'glm-4.7-flash', 'mock-partial-length', 'mock-history']
const API_PREFIXES = ['/v1', '/api/paas/v4']

const ANALYSES = {
  daily:
    '1）储蓄：当前储蓄以活期与定期为主，银行分布较集中，建议补充明确的到期提醒。\n2）理财：今日理财市值随行情波动，贡献了主要资产变化；未填写份额的资产只展示涨跌，不计入自动市值。\n3）今日收支：支出集中在日常类别，未发现异常大额消费。\n4）建议：保持记录频率；检查高集中度资产；为定期存款设置到期提醒。',
  charts:
    '近端快照显示总资产以理财波动为主，储蓄基本稳定，不动产未发生变更。主要变化来自行情价格与汇率折算，未见新增或删除资产造成的跳变。建议继续观察一周，避免用短期波动做判断。',
  details:
    '储蓄集中在少数银行，流动性较好；理财市值波动较明显，建议关注单一持仓占比。行情来自公开接口，可能有延迟；手动市值资产不会随行情自动变动。整体结构暂无异常。',
  chat:
    '从你当前的资产与今日记录看，整体结构以储蓄和理财为主。今天没有异常大额支出，建议保持记账频率，并留意理财集中度与定期存款到期时间。如果你愿意，我可以进一步按类别拆解。'
}

function pickReply(messages) {
  const text = (messages || [])
    .map((message) => String(message.content || ''))
    .join('\n')
  if (text.includes('按四部分输出') || text.includes('生成今天的资产变化分析')) return ANALYSES.daily
  if (text.includes('资产波动分析助手') || text.includes('快照序列')) return ANALYSES.charts
  if (text.includes('实时资产明细整理助手') || text.includes('实时资产详情')) return ANALYSES.details
  if (text.includes('波动') || text.includes('快照')) return ANALYSES.charts
  if (text.includes('实时明细') || text.includes('明细整理')) return ANALYSES.details
  return ANALYSES.chat
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = []
    request.on('data', (chunk) => chunks.push(chunk))
    request.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'))
      } catch (error) {
        reject(error)
      }
    })
    request.on('error', reject)
  })
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url || '/', `http://127.0.0.1:${PORT}`)
  response.setHeader('Access-Control-Allow-Origin', '*')

  const prefix = API_PREFIXES.find(
    (item) =>
      url.pathname === `${item}/models` || url.pathname === `${item}/chat/completions`
  )

  if (request.method === 'GET' && prefix && url.pathname === `${prefix}/models`) {
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ data: MODELS.map((id) => ({ id })) }))
    return
  }

  if (request.method === 'POST' && prefix && url.pathname === `${prefix}/chat/completions`) {
    try {
      const body = await readBody(request)
      const mode = String(body.model || MODEL)
      const historyCount = Array.isArray(body.messages) ? body.messages.length : 0
      const lastHistory = Array.isArray(body.messages)
        ? [...body.messages].reverse().find((item) => item.role === 'assistant')?.content || '无'
        : '无'
      const reply =
        mode === 'mock-partial-length'
          ? '这是 mock-partial-length 的完整非流式回退正文。'
          : mode === 'mock-history'
            ? `收到 ${historyCount} 条消息；上一轮助手内容：${String(lastHistory).slice(0, 80)}`
            : mode === 'mock-reasoning'
              ? '这是 mock 的非流式回退正文，用于验证 reasoning-only 自动回退。'
              : pickReply(body.messages)

      if (mode === 'mock-html') {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        response.end('<!doctype html><html><body>mock gateway login page</body></html>')
        return
      }
      if (mode === 'mock-json-error') {
        response.writeHead(200, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify({ error: { code: 'mock-error', message: 'mock provider error' } }))
        return
      }
      if (mode === 'mock-sse-error' && body.stream) {
        response.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive'
        })
        response.write(
          `data: ${JSON.stringify({ error: { code: 'mock-sse', message: 'mock SSE error' } })}\n\n`
        )
        response.end()
        return
      }

      if (body.stream) {
        response.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive'
        })
        if (mode === 'mock-partial-length') {
          const reasoning = '先分析问题，再给出答案；这里是模拟思考内容。'
          for (const part of reasoning.match(/[\s\S]{1,8}/g) || [reasoning]) {
            response.write(
              `data: ${JSON.stringify({
                id: `chatcmpl-mock-${Date.now()}`,
                model: mode,
                choices: [{ index: 0, delta: { reasoning_content: part } }]
              })}\n\n`
            )
            await new Promise((resolve) => setTimeout(resolve, 15))
          }
          response.write(
            `data: ${JSON.stringify({
              id: `chatcmpl-mock-${Date.now()}`,
              model: mode,
              choices: [{ index: 0, delta: { content: '一' } }]
            })}\n\n`
          )
          response.write(
            `data: ${JSON.stringify({
              choices: [{ index: 0, delta: {}, finish_reason: 'length' }],
              usage: {
                prompt_tokens: 10,
                completion_tokens: 900,
                total_tokens: 910,
                completion_tokens_details: { reasoning_tokens: 899 }
              }
            })}\n\n`
          )
          response.write('data: [DONE]\n\n')
          response.end()
          return
        }
        if (mode === 'mock-reasoning') {
          const reasoning = '我先分析用户的问题，再决定如何回答；这里是模拟的思考内容。'
          for (const part of reasoning.match(/[\s\S]{1,8}/g) || [reasoning]) {
            response.write(
              `data: ${JSON.stringify({
                id: `chatcmpl-mock-${Date.now()}`,
                model: mode,
                choices: [{ index: 0, delta: { reasoning_content: part } }]
              })}\n\n`
            )
            await new Promise((resolve) => setTimeout(resolve, 20))
          }
          response.write(
            `data: ${JSON.stringify({
              choices: [{ index: 0, delta: {}, finish_reason: 'length' }],
              usage: {
                prompt_tokens: 10,
                completion_tokens: 32,
                total_tokens: 42,
                completion_tokens_details: { reasoning_tokens: 32 }
              }
            })}\n\n`
          )
          response.write('data: [DONE]\n\n')
          response.end()
          return
        }
        if (mode === 'mock-sse-error') {
          response.write(
            `data: ${JSON.stringify({ error: { code: 'mock-sse', message: 'mock SSE error' } })}\n\n`
          )
          response.end()
          return
        }
        const parts = reply.match(/[\s\S]{1,18}/g) || [reply]
        for (const part of parts) {
          response.write(
            `data: ${JSON.stringify({
              id: `chatcmpl-mock-${Date.now()}`,
              model: mode,
              choices: [{ index: 0, delta: { content: part } }]
            })}\n\n`
          )
          await new Promise((resolve) => setTimeout(resolve, 35))
        }
        response.write(
          `data: ${JSON.stringify({
            choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
            usage: {
              prompt_tokens: 10,
              completion_tokens: 20,
              total_tokens: 30,
              completion_tokens_details: { reasoning_tokens: 0 }
            }
          })}\n\n`
        )
        response.write('data: [DONE]\n\n')
        response.end()
      } else {
        response.writeHead(200, { 'Content-Type': 'application/json' })
        response.end(
          JSON.stringify({
            id: `chatcmpl-mock-${Date.now()}`,
            object: 'chat.completion',
            model: mode,
            choices: [
              {
                index: 0,
                message: { role: 'assistant', content: reply },
                finish_reason: 'stop'
              }
            ],
            usage: {
              prompt_tokens: 10,
              completion_tokens: 20,
              total_tokens: 30,
              completion_tokens_details: { reasoning_tokens: 0 }
            }
          })
        )
      }
    } catch (error) {
      response.writeHead(400, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify({ error: { message: String(error) } }))
    }
    return
  }

  response.writeHead(404, { 'Content-Type': 'application/json' })
  response.end(JSON.stringify({ error: { message: 'Not found' } }))
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Mock OpenAI-compatible server: http://127.0.0.1:${PORT}/v1`)
  console.log(`Zhipu-style path also available: http://127.0.0.1:${PORT}/api/paas/v4`)
  console.log(`Base URL in ConTeam: http://127.0.0.1:${PORT}/v1 · model: ${MODEL}`)
  console.log('API key can be any non-empty string.')
})
