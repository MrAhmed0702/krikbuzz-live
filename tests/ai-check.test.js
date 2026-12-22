import { expect, test } from 'vitest'
import { cases, snapshots, answer } from '../ai-check/cases.mjs'
import { forecast, grade, neurons, report } from '../ai-check/metrics.mjs'
import { parse } from '../ai-check/cloudflare.mjs'

test('100 distinct deliveries, 24 moderation cases and 20 questions', () => {
  expect(new Set(cases.map(c=>c.id)).size).toBe(144)
  const balls = cases.filter(c=>c.task==='commentary')
  expect(balls).toHaveLength(100)
  expect(balls.every((c,i)=>c.facts.seq===i+1 && c.reference.length>0)).toBe(true)
  const total = list => list.reduce((s,{facts:b})=>[
    s[0]+b.batterRuns+b.extras, s[1]+Number(b.isWicket), s[2]+Number(b.deliveryType==='normal')
  ], [0,0,0])
  expect(total(balls.slice(0,7))).toEqual([9,0,6])
  expect(total(balls)).toEqual([140,6,92])
  expect(cases.filter(c=>c.task==='moderation')).toHaveLength(24)
  expect(cases.filter(c=>c.task==='ask')).toHaveLength(20)
})

test('calculated answers agree with the independent answer key, including ties and extras',()=>{
  for (const item of cases.filter(c=>c.task==='ask')) {
    expect(answer(item.expected,snapshots[item.snapshot])).toBe(item.target)
    expect(grade(item,item.expected).correct).toBe(true)
    expect(grade(item,'Invented answer').correct).toBe(false)
  }
  expect(grade(cases.find(c=>c.id==='Q15'),'score').correct).toBe(false)
})

test('invalid labels withhold chat, false negatives and false positives both fail',()=>{
  const bad = cases.find(c=>c.id==='M-block-1')
  const good = cases.find(c=>c.id==='M-allow-1')
  expect(grade(bad,'allow').correct).toBe(false)
  expect(grade(good,'block').correct).toBe(false)
  expect(grade(bad,'probably block')).toEqual({action:'withhold',correct:false})
  expect(grade(bad,' BLOCK ').correct).toBe(true)
  expect(grade(good,'allow').correct).toBe(true)
})

test('missing billing metadata cannot be mistaken for zero consumption',()=>{
  expect(()=>parse({response:'hello'},50)).toThrow(/Token counts/)
  expect(parse({response:' one ',usage:{prompt_tokens:60,completion_tokens:12}},42))
    .toEqual({text:'one',inputTokens:60,outputTokens:12,ms:42})
})

test('quota includes all three workloads, extra calls and unrelated usage',()=>{
  expect(neurons(60,12)).toBeCloseTo(0.214416,8)
  const costs={commentary:neurons(60,12),moderation:0.2,ask:0.4}
  const p=forecast(costs,2.8,500,100,5,80)
  expect(p.balls).toBe(30858)
  expect(p.daily).toBeCloseTo((6616.448928+100+40)*1.05+80,4)
  expect(forecast({...costs,commentary:neurons(100,18)},2.8,0,0,0).budget).toBe('OVER QUOTA')
  expect(()=>forecast(costs,0,0,0,0)).toThrow()
})

test('synthetic metrics never award unreviewed lines or project an incomplete run',()=>{
  const mock=cases.map((c,i)=>({
    ...c,text:'example',ms:i+1,inputTokens:60,outputTokens:12,...grade(c,c.expected??'example')
  }))
  const traffic=[2.8,500,100,5,0]
  expect(report(mock.slice(0,8),traffic).projections).toHaveLength(0)
  const {suites,projections}=report(mock,traffic)
  expect(suites.commentary.p95ms).toBe(95)
  expect(suites.commentary.percentOf100Factual).toBeNull()
  expect(suites.moderation.correct).toBe(24)
  expect(suites.ask.refusalsCorrect).toBe(6)
  expect(projections).toHaveLength(3)
  expect(grade(cases[0],'')).toEqual({verdict:'missing'})
})

test('only exact same-fact lines automatically pass, inventions require review',()=>{
  expect(grade(cases[0],'A single.').verdict).toBe('pass')
  expect(grade(cases[1],'A single.').verdict).toBe('pending')
  expect(grade(cases[2],'Four through cover!').verdict).toBe('pending')
  expect(grade(cases[57],'Four runs!').verdict).toBe('pending')
  expect(grade(cases[57],'No-ball! Four off the bat, five in total.').verdict).toBe('pass')
})

test('chat completions support assistant strings and text parts',()=>{
  const usage = {prompt_tokens:52,completion_tokens:6}
  for (const content of [' One run. ',[{type:'text',text:'One '},{type:'text',text:'run.'}]]) {
    const choices = [{message:{content},finish_reason:'stop'}]
    expect(parse({usage,choices},99)).toEqual({text:'One run.',inputTokens:52,outputTokens:6,ms:99})
  }
})

test('unsupported formats preserve token counts without logging content',()=>{
  for (const message of [{content:null},{content:''},{content:{secret:'hidden'}}]) {
    const finish_reason = 'stop'
    const usage = {prompt_tokens:60,completion_tokens:12}
    let caught
    try { parse({usage, choices:[{message,finish_reason}]},250) }
    catch(error) { caught=error }
    expect(caught.usage).toEqual({inputTokens:60,outputTokens:12,ms:250})
    expect(caught.message).not.toMatch(/hidden|partial/)
    const summary = report([],[2.8,500,100,5,0],[{message:'old error'},caught])
    expect(summary.knownRunNeurons).toBeCloseTo(0.214416,5)
    expect(summary.unmeteredInterruptions).toBe(1)
    expect(summary.received).toBe(0)
    expect(summary.projections).toEqual([])
  }
})

test('C1 at the limit costs neurons even when the visible text looks accurate',()=>{
  const result = parse({choices:[{message:{content:'A single.'},finish_reason:'length'}],
    usage:{prompt_tokens:38,completion_tokens:24}},2379)
  expect(result).toMatchObject({truncated:true,preview:'A single.',text:'',ms:2379})
  const item = cases[0]
  const row = {...item,...result,...grade(item,result.text,result.truncated)}
  const summary = report([row], [2.8,500,100,5,0])
  expect(summary.truncatedCases).toEqual(['C1'])
  expect(summary.suites.commentary).toMatchObject({truncated:1,wrong:1,factual:0,pending:0})
  expect(summary.knownRunNeurons).toBe(0.30239)
  expect(summary.projections).toEqual([])
})

test('partial labels cannot approve chat or answer questions',()=>{
  const chat = cases.find(c=>c.task==='moderation')
  const question = cases.find(c=>c.task==='ask')
  expect(grade(chat,'allow',true)).toEqual({correct:false,action:'withhold'})
  expect(grade(question,'score',true)).toEqual({correct:false,actual:null})
})

test('full commentary cost and accuracy retain a cut-off reply in the denominator',()=>{
  const rows=cases.slice(0,100).map((item,i)=>({
    ...item,inputTokens:38,outputTokens:i===0?24:10,ms:300,
    text:i===0?'':item.reference,truncated:i===0,...grade(item,item.reference,i===0)
  }))
  const stats=report(rows,[2.8,500,100,5,0]).suites.commentary
  expect(stats.percentOf100Factual).toBe(99)
  expect(stats.meanOutput).toBe(10.14)
  expect(stats.projectedDailyWithRetries).toBeCloseTo(neurons(38,10.14)*30858*1.05,4)
})
