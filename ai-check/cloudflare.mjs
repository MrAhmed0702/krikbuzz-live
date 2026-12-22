import { execFileSync } from 'node:child_process'
import { model } from './metrics.mjs'

// Keep the existing Wrangler login on this computer. Never log CLI output.
function wrangler(...args) {
  try {
    const output = execFileSync(process.execPath,[
      'node_modules/wrangler/bin/wrangler.js', ...args, '--json'
    ], {stdio:['ignore','pipe','pipe'], encoding:'utf8', timeout:30000,
      env:{...process.env, WRANGLER_SEND_METRICS:'false', WRANGLER_HIDE_BANNER:'true'}})
    return JSON.parse(output)
  } catch {
    throw Error('Check the project root and run npx.cmd wrangler whoami. Sign in locally with npx.cmd wrangler login if needed.')
  }
}
export function connect() {
  let account = process.env.CLOUDFLARE_ACCOUNT_ID
  if (!account) {
    const {accounts} = wrangler('whoami')
    if (accounts?.length!==1) throw Error('Select the free account using CLOUDFLARE_ACCOUNT_ID locally.')
    account = accounts[0].id
  }
  if (!/^[a-f0-9]{32}$/i.test(account)) throw Error('Check Cloudflare account ID.')
  const token = process.env.CLOUDFLARE_API_TOKEN || wrangler('auth','token').token
  if (!token) throw Error('Use Wrangler login or a local Workers AI token.')
  const url = 'https://api.cloudflare.com/client/v4/accounts/'+account+'/ai/v1/chat/completions'
  return async item => {
    const start = performance.now()
    const response = await fetch(url, {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(15000),
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({model, stream:false, messages:[
        {role:'system',content:item.instruction},
        {role:'user',content:item.input}
      ], temperature:0, max_tokens:item.max})
    })
    if (!response.ok) throw Error('Cloudflare HTTP '+response.status+' (401/403: check Workers AI access, 429: check quota and rate limit).')
    const body = await response.json()
    const ms = Math.round(performance.now()-start)
    if (!body || body.success === false || body.error) throw Error('Cloudflare rejected the request.')
    return parse(body.result ?? body, ms)
  }
}

// Describe only field types, never include response contents or credentials.
function kind(value) {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

export function parse(result, ms) {
  const inputTokens = result?.usage?.prompt_tokens
  const outputTokens = result?.usage?.completion_tokens
  if (!Number.isSafeInteger(inputTokens) || inputTokens<=0 ||
      !Number.isSafeInteger(outputTokens) || outputTokens<0) {
    throw Error('Token counts missing. Check dashboard and provider schema before continuing.')
  }

  const choice = result.choices?.[0]
  const content = choice?.message?.content
  const reason = choice?.finish_reason
  let text = content ?? choice?.text ?? result.response
  if (Array.isArray(text) && text.every(part=>part?.type==='text' && typeof part.text==='string')) {
    text = text.map(part=>part.text).join('')
  }
  // A length stop is a measured failure. Keep the visible synthetic text
  // for inspection only. Never pass it to a scorer as a complete answer.
  if (reason === 'length') {
    return {text:'', truncated:true, preview:typeof text==='string' ? text.slice(0,200) : '',
      inputTokens, outputTokens, ms}
  }
  if (typeof text !== 'string' || !text.trim() || (reason && reason !== 'stop')) {
    const finish = ['stop','length','content_filter','tool_calls'].includes(reason) ? reason : 'other'
    const detail = 'response='+kind(result.response)+', choices='+kind(result.choices)+
      ', content='+kind(content)+', finish='+finish
    const error = Error('Missing, incomplete or unsupported model text ('+detail+').')
    error.usage = {inputTokens, outputTokens, ms}
    throw error
  }
  return {text:text.trim(), inputTokens, outputTokens, ms}
}
