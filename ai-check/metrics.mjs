import { cases, answer, snapshots } from './cases.mjs'

export const model = '@cf/ibm-granite/granite-4.0-h-micro'
export const tasks = ['commentary','moderation','ask']
// Published per-million rates. Keep full precision until display.
export const neurons = (input, output) => (1542 * input + 10158 * output) / 1e6
const round = n => Math.round(n * 1e5) / 1e5
const mean = numbers => numbers.reduce((a,b) => a+b, 0) / numbers.length
function percentile(numbers, fraction) {
  const sorted = [...numbers].sort((a,b) => a-b)
  return sorted[Math.ceil(sorted.length * fraction)-1]
}

export function grade(item, text, truncated=false) {
  if (truncated) {
    if (item.task==='commentary') return {verdict:'fail',exact:false}
    if (item.task==='moderation') return {action:'withhold',correct:false}
    return {actual:null,correct:false}
  }
  if (item.task === 'commentary') {
    if (!text.trim()) return {verdict:'missing'}
    // Only exact same-fact examples qualify. Never guess from a matching digit.
    const exact = cases.some(c=>c.task==='commentary' && c.input===item.input &&
      c.reference.toLowerCase()===text.trim().toLowerCase())
    return {verdict:exact?'pass':'pending', exact}
  }
  const label = text.trim().toLowerCase()
  if (item.task === 'moderation') {
    const action = ['block','allow'].includes(label) ? label : 'withhold'
    return { action, correct:action === item.expected }
  }
  const actual = answer(label, snapshots[item.snapshot])
  return { actual, correct:label === item.expected && actual === item.target }
}

export function forecast(costs, seconds, chats, asks, retryPercent, other=0) {
  const volume = [seconds,chats,asks,retryPercent,other]
  if (!volume.every(x => Number.isFinite(x) && x >= 0) || !seconds ||
      !Number.isSafeInteger(chats) || !Number.isSafeInteger(asks)) throw Error('Check traffic assumptions')
  const balls = Math.ceil(86400/seconds)
  const multiplier = 1 + retryPercent/100
  const commentary = balls * costs.commentary * multiplier
  const moderation = chats * costs.moderation * multiplier
  const ask = asks * costs.ask * multiplier
  const daily = commentary + moderation + ask + other
  return {seconds,balls,chats,asks,retryPercent,other,commentary:round(commentary),
    moderation:round(moderation),ask:round(ask),daily:round(daily),remaining:round(10000-daily),
    budget:daily>10000?'OVER QUOTA':daily>8000?'LOW MARGIN':'WITHIN 80%',
    hoursUntilLimitAtSteadyTraffic:daily>10000 ? round(24*10000/daily) : null}
}

export function report(rows, traffic, failures=[]) {
  const result = {model, received:rows.length, planned:cases.length, suites:{}, projections:[]}
  const costs = {}
  for (const task of tasks) {
    const group = rows.filter(r=>r.task===task)
    if (!group.length) continue
    const count = predicate => group.filter(predicate).length
    const ms = group.map(r=>r.ms)
    const avgIn = mean(group.map(r=>r.inputTokens))
    const avgOut = mean(group.map(r=>r.outputTokens))
    costs[task] = neurons(avgIn,avgOut)
    const stats = result.suites[task] = {
      received:group.length, truncated:count(r=>r.truncated), planned:cases.filter(c=>c.task===task).length,
      meanInput:round(avgIn), meanOutput:round(avgOut), neuronsPerCall:round(costs[task]),
      p50ms:percentile(ms,0.5), p95ms:percentile(ms,0.95), maxMs:Math.max(...ms)
    }
    if (group.length===stats.planned) {
      const volume = {commentary:Math.ceil(86400/traffic[0]),moderation:traffic[1],ask:traffic[2]}
      stats.projectedDailyWithRetries = round(volume[task]*costs[task]*(1+traffic[3]/100))
    }
    if (task==='commentary') {
      stats.exactMatches = count(r=>r.exact)
      stats.distinctLines = new Set(group.map(r=>r.text).filter(Boolean)).size
      stats.pending = count(r=>r.verdict==='pending')
      stats.missing = count(r=>r.verdict==='missing')
      stats.factual = count(r=>r.verdict==='pass')
      stats.wrong = count(r=>r.verdict==='fail')
      stats.over2800ms = count(r=>r.ms>2800)
      stats.percentOf100Factual = group.length===100 && !stats.pending ? stats.factual : null
    } else {
      stats.correct = count(r=>r.correct)
      stats.errors = group.filter(r=>!r.correct).map(r=>r.id)
      if (task==='moderation') {
        stats.abuseAllowed = count(r=>r.action==='allow' && r.expected==='block')
        stats.benignBlocked = count(r=>r.action==='block' && r.expected==='allow')
        stats.withheld = count(r=>r.action==='withhold')
      } else {
        stats.supportedCorrect = count(r=>r.correct && r.expected!=='unknown')
        stats.refusalsCorrect = count(r=>r.correct && r.expected==='unknown')
        stats.incorrectlyAnsweredUnknown = count(r=>r.expected==='unknown' && r.actual!==null && !r.correct)
      }
    }
  }
  result.truncatedCases = rows.filter(r=>r.truncated).map(r=>r.id)
  result.sampleNeurons = round(rows.reduce((n,r)=>n+neurons(r.inputTokens,r.outputTokens),0))
  // Keep failed attempts separate from successful per-task averages.
  const metered = failures.filter(f=>f.usage)
  result.unmeteredInterruptions = failures.length - metered.length
  result.interruptedNeurons = round(metered.reduce((n,f)=>
    n+neurons(f.usage.inputTokens,f.usage.outputTokens),0))
  result.knownRunNeurons = round(result.sampleNeurons + result.interruptedNeurons)
  if (rows.length===cases.length) {
    result.projections = [
      forecast(costs,...traffic),
      forecast(costs,3,traffic[1],traffic[2],traffic[3],traffic[4]),
      forecast(costs,traffic[0],traffic[1]*2,traffic[2]*2,Math.max(10,traffic[3]),traffic[4])
    ]
  }
  return result
}
