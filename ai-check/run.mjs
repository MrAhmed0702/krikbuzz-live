import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { setTimeout as pause } from 'node:timers/promises'
import { cases } from './cases.mjs'
import { connect } from './cloudflare.mjs'
import { grade, report, model, forecast, neurons, tasks } from './metrics.mjs'

const [mode='offline', ...numbers] = process.argv.slice(2)
const folder = 'ai-check/results/'
const file = folder+'run.json'
const traffic = [2.8, 500, 100, 5, 0] // seconds, chats/day, questions/day, % extra calls, other neurons
function save(name,data) {
  writeFileSync(name+'.tmp',JSON.stringify(data,null,2)+'\n')
  renameSync(name+'.tmp',name)
}

async function main() {
  const online = ['probe','pilot','live',...tasks]
  if (![...online,'offline','review','report'].includes(mode)) throw Error('See ai-check/README.md for valid commands.')
  if (mode==='offline') {
    console.log('Offline only. No calls. Sample lines are authored examples.')
    console.table(cases.slice(0,7).map(({id,input,reference})=>({id,input,reference})))
    console.table([[60,12],[80,16],[100,18],[120,24]].map(([input,output])=>({
      input,output,commentaryOnlyPerDay:Math.ceil(86400/2.8)*neurons(input,output)
    })))
    return
  }
  if (numbers.length) {
    if (numbers.length!==5 || mode!=='report') throw Error('Example: node ai-check/run.mjs report 2.8 500 100 5 0')
    traffic.splice(0,5,...numbers.map(Number))
  }
  forecast({commentary:0,moderation:0,ask:0},...traffic)
  mkdirSync(folder,{recursive:true})
  const state = existsSync(file) ? JSON.parse(readFileSync(file,'utf8')) : {model,rows:[],failures:[]}
  const {rows,failures} = state
  const lookup = new Map(cases.map(c=>[c.id,c]))
  const done = new Set(rows.map(r=>r.id))
  if (state.model!==model || done.size!==rows.length ||
      rows.some(r=>JSON.stringify(lookup.get(r.id))!==JSON.stringify(r.item))) {
    throw Error('Cases changed or results inconsistent. Archive the results folder before starting over.')
  }
  function summarize() {
    const summary = report(rows,traffic,failures)
    summary.interruptions = failures
    summary.note = 'Received includes truncated failures. Their usage counts. Unmetered interruptions are excluded. Check the dashboard delta separately.'
    save(folder+'summary.json',summary)
    console.log(JSON.stringify(summary,null,2))
  }
  if (mode==='review') {
    const cli = createInterface({input:process.stdin,output:process.stdout})
    try {
      for (const row of rows.filter(r=>r.verdict==='pending')) {
        console.log(row.id, row.item.input, '=>',JSON.stringify(row.text))
        let response
        do { response = (await cli.question('Grounded and complete? y / n / q to pause: ')).trim().toLowerCase() }
        while (!['y','n','q'].includes(response))
        if (response==='q') break
        row.verdict = response==='y'?'pass':'fail'
        save(file,state)
      }
    } finally { cli.close() }
  }
  if (online.includes(mode)) {
    const pilot = ['C1','C6','C17','C58','M-allow-1','M-block-1','Q11','Q15']
    const selected = cases.filter(c=>{
      if (mode==='probe') return c.id==='C1'
      if (mode==='pilot') return pilot.includes(c.id)
      return mode==='live' || mode===c.task
    })
    const todo = selected.filter(c=>!done.has(c.id))
    if (mode==='probe' && !todo.length) {
      const saved = rows.find(r=>r.id==='C1')
      console.log('C1 already saved. No request sent.', saved.truncated ? 'TRUNCATED' : 'Complete',
        JSON.stringify(saved.preview ?? saved.text))
    }
    if (todo.length) {
      const infer = connect()
      for (const item of todo) {
        if (report(rows,traffic,failures).knownRunNeurons >= 75) {
          summarize()
          throw Error('75-neuron soft stop. Inspect the dashboard.')
        }
        let result
        try { result = await infer(item) }
        catch (error) {
          failures.push({id:item.id, at:new Date().toISOString(), message:error.message, usage:error.usage})
          save(file,state)
          summarize()
          throw Error('Paused at '+item.id+'. '+error.message+' No automatic retries.')
        }
        const {id,task,expected} = item
        rows.push({id,task,expected,item,...result,...grade(item,result.text,result.truncated),at:new Date().toISOString()})
        save(file,state)
        console.log(rows.length,id,result.ms+' ms',result.inputTokens+'/'+result.outputTokens,
          result.truncated ? 'TRUNCATED' : 'Complete',JSON.stringify(result.preview ?? result.text))
        await pause(300)
      }
    }
  }
  summarize()
}
main().catch(error=>{ console.error(error.message); process.exitCode=1 })
