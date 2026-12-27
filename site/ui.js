export const $ = selector => document.querySelector(selector)
export const $$ = selector => [...document.querySelectorAll(selector)]
export const main = $('main')
export const dialog = $('dialog')
export const zh = localStorage.lang !== 'en'
export const t = (cn,en) => zh ? cn : en
export const h = text => String(text ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export const user = {role:sessionStorage.coderId || '', book:null}
export const fmt = (ms,fine=false) => {
  const v=Math.max(0,Math.round(ms)), sec=Math.floor(v/1000)
  const h=Math.floor(sec/3600), m=Math.floor(sec/60)%60, s=sec%60
  return (h?h+':':'')+[m,s].map(n=>String(n).padStart(2,'0')).join(':')+(fine&&v%1000?'.'+String(v%1000).padStart(3,'0').replace(/0+$/,''):'')
}
export function parseTime(s){
  const parts=s.trim().split(':')
  if(!/^(?:\d+:){0,2}\d+(?:\.\d{1,3})?$/.test(s.trim())||parts.slice(1).some(n=>Number(n)>=60))return NaN
  return Math.round(1000*parts.reduce((a,n)=>a*60+Number(n),0))
}
const paths={
  upload:'M12 15V3m-5 5 5-5 5 5M4 14v5q0 2 2 2h12q2 0 2-2v-5',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v3q0 2 2 2h12q2 0 2-2v-3',
  book:'M12 6Q8 3 2 5v15q6-2 10 1 4-3 10-1V5q-6-2-10 1v15',
  film:'M3 4h18v16H3zM7 4v16M17 4v16M3 9h4m-4 6h4M17 9h4m-4 6h4',
  play:'M6 4v16l13-8z', pause:'M8 4v16M16 4v16',
  right:'m9 6 6 6-6 6', left:'m15 6-6 6 6 6',
  go:'M4 12h16m-6-6 6 6-6 6',
  back:'M20 12H4m6-6-6 6 6 6',
  plus:'M5 12h14M12 5v14', x:'M6 6l12 12M18 6 6 18',
  check:'m4 12 5 5L20 6', clock:'M12 3a9 9 0 1 1 0 18 9 9 0 1 1 0-18M12 7v5l3 2',
  lock:'M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2M8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  exit:'M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5',
  replay:'M3 11a9 9 0 1 1 2 7M3 5v6h6', context:'M5 4v16m4-5 3-3-3-3m5 6 3-3-3-3M20 4v16',
  keys:'M2 5h20v14H2zM6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15h8',
  info:'M12 3a9 9 0 1 1 0 18 9 9 0 1 1 0-18M12 11v5M12 8h.01',
  star:'m12 2 3.05 6.25 6.95 1-5.04 4.9 1.2 6.95L12 17.8l-6.16 3.3 1.2-6.95L2 9.25l6.95-1z',
  tag:'M3 3h9l9 9-9 9-9-9zM8 7a1 1 0 1 1 0 2 1 1 0 1 1 0-2',
  flag:'M5 21V4q4-3 8 0t7 0v10q-4 3-8 0t-7 0',
  branch:'M6 3v14m0-4q12 0 12-6M6 17a2 2 0 1 0 .1 0M18 3a2 2 0 1 0 .1 0',
  volume:'M3 9h4l5-5v16l-5-5H3zM16 9q3 3 0 6m3-9q6 6 0 12',
  mute:'M3 9h4l5-5v16l-5-5H3zM17 10l5 5m0-5-5 5',
  expand:'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5',
  edit:'m4 15 12-12 5 5L9 20l-6 1zM13 6l5 5', trash:'M4 6h16m-14 0 1 15h10l1-15M9 6V3h6v3m-5 4v7m4-7v7',
  note:'M5 3h14v14l-4 4H5zm3 5h8m-8 4h6m0 9v-5h5',
  refresh:'M3 11a9 9 0 0 1 16-5l2 3m0-6v6h-6m6 4a9 9 0 0 1-16 5l-2-3m0 6v-6h6',
  layers:'m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  cloud:'M7 18H6a5 5 0 0 1-1-10 7 7 0 0 1 13-1 5.5 5.5 0 0 1 0 11h-1m-5 3V11m-4 4 4-4 4 4'
}
export const icon=(name,size=17)=>`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${name==='play'?'currentColor':'none'}" stroke="currentColor" stroke-width="${name==='pause'?3:1.8}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`
export const btn=(id,i,label,css='ghost')=>`<button type="button" id="${id}" title="${h(label)}" aria-label="${h(label)}" class="${css}">${icon(i)}</button>`
export const title=c=>zh&&c.zh?c.zh:c.name
export const longTitle=c=>zh&&c.zh?c.zh+' · '+c.name:c.name
export const color=i=>['#4055d9','#178c85','#c7732a','#9853bb','#427da9','#be5872'][i%6]
export const dot=i=>`<i class="dot" style="--c:${color(i)}"></i>`
let timer
export function toast(msg){
  clearTimeout(timer)
  $('#toast').textContent=msg
  $('#toast').classList.add('show')
  timer=setTimeout(()=>$('#toast').classList.remove('show'),3500)
}
export async function api(path,body,method='PUT'){
  const options={method:body===undefined?'GET':method,headers:{'X-Coder-ID':encodeURIComponent(user.role)}}
  if(body!==undefined){
    if(body instanceof FormData)options.body=body
    else{
      options.headers['Content-Type']='application/json'
      options.body=JSON.stringify(body)
    }
  }
  const r=await fetch('/api/'+path,options)
  if(!r.ok){
    const err=await r.json().catch(()=>({}))
    throw new Error(r.status===409?t('数据已更新或已锁定，请复制未保存的内容后刷新。','Changed or locked. Copy unsaved work and refresh.'):typeof err.detail==='string'?err.detail:t('请检查必填字段和内容长度。','Check required fields and lengths.'))
  }
  return path.split('?')[0].endsWith('/export')?r.blob():r.json()
}
export function modal(text,body,wide=false){
  dialog.className=wide?'wide':''
  dialog.innerHTML=`<div class="dhead"><h2 id="title">${text}</h2>${btn('close','x',t('关闭','Close'))}</div>${body}`
  dialog.oncancel=null
  dialog.onclose=null
  $('#close').onclick=()=>dialog.close()
  if(!dialog.open)dialog.showModal()
}
export function error(msg){$('#error').textContent=msg}
export function codebook(book,allowEdit=false){
  const edit=allowEdit
  modal(t('编码手册','Codebook')+` <small>v${book.version}</small>`,
    `<div class="scroll"><p class="sub">${t('先看画布发生了什么变化，再判断操作方式。可多选行为。初版操作模式是试标示例，出处仅对应行为。','Identify visible changes, then how they happened. Multiple behaviours can co-occur. Initial patterns are pilot examples. Citations refer to behaviours.')}</p>
     ${book.codes.map((c,i)=>`<section class="entry"><h3>${dot(i)} ${h(longTitle(c))}</h3>
     <p>${h(zh&&c.cn?c.cn:c.def||c.cn)}</p>
     <div class="sample">${h(c.patterns)||'—'}</div>
     <small>${h(c.source)}</small></section>`).join('')}</div>
     ${edit?`<footer><button class="primary" id="editbook">${icon('edit')}${t('修订下一版','Edit next version')}</button></footer>`:''}`,true)
  if(edit)$('#editbook').onclick=()=>editor(book)
}
function editor(book){
  const codes=structuredClone(book.codes)
  modal(t('修订手册','Revise book')+' · v'+(book.version+1),`<div class="scroll">
    <div class="tip">${t('新版用于新上传的视频和还没有标注的计划片段。已开始的片段保留原版本。','Applies to future uploads and untouched planned clips. Clips already started keep their version.')}</div>
    <div id="fields"></div><button id="addCode">${icon('plus')}${t('添加行为','Add behaviour')}</button>
    </div><footer><span id="error"></span><button class="primary" id="saveBook">${t('发布新版本','Publish version')}</button></footer>`,true)
  const add=c=>{
    const el=document.createElement('details')
    el.innerHTML=`<summary>${h(c.name)||t('新增行为','New behaviour')}</summary>
     ${[['name','English name'],['zh','中文名称'],['def','Definition'],['cn','中文定义'],['patterns',t('参考操作模式，每行一条','Reference patterns, one per line')],['source',t('来源或修订依据','Source or rationale')]].map(([k,l])=>`<label>${l}<textarea data-k="${k}" rows="${k==='patterns'?3:1}">${h(c[k])}</textarea></label>`).join('')}
     <button class="ghost danger">${icon('trash')}${t('从新版移除','Remove from new version')}</button>`
    $('#fields').append(el)
    el.oninput=e=>c[e.target.dataset.k]=e.target.value
    el.querySelector('button').onclick=()=>{codes.splice(codes.indexOf(c),1);el.remove()}
    if(!c.name){el.open=true;el.scrollIntoView()}
  }
  codes.forEach(add)
  $('#addCode').onclick=()=>add({id:'b_'+Date.now(),name:'',zh:'',def:'',cn:'',patterns:'',source:''})
  $('#saveBook').onclick=async()=>{
    if(!codes.length||codes.some(c=>!c.name.trim()||!(c.def+c.cn).trim()))return error(t('每个行为需英文名和定义','Each behaviour needs a name and definition'))
    try{
      user.book=await api('book',{version:book.version,codes})
      $('#book small').textContent='v'+user.book.version
      document.dispatchEvent(new Event('bookUpdated'))
      dialog.close()
      toast(t('新版本已保存','New version saved'))
    }catch(e){error(e.message)}
  }
}
export const statusOptions=[
  {state:'none',key:'9',label:t('无behaviour','No behaviour')},
  {state:'uncertain',key:'0',label:t('存疑','Unsure')}
]
export function shortcuts(){
  const keys=[['Space',t('播放 / 暂停','Play / pause')],['←  →',t('前后跳转 3 秒','Seek 3 seconds')],['[  ]',t('切换时间窗','Previous / next window')],['R',t('重播当前窗口','Replay window')],['C',t('前后各多看 5 秒','Play with 5s context')],['1 – 8',t('切换行为，可多选','Toggle behaviours')],...statusOptions.map(({key,label})=>[key,label]),['P',t('记录新模式','New pattern')],['B',t('记录新行为','New behaviour')],['Enter',t('确认并前往下一个未完成窗口','Confirm and go to the next unfinished window')],['Esc',t('关闭弹窗','Dismiss dialog')]]
  modal(t('键盘快捷键','Keyboard shortcuts'),`<div class="scroll">${keys.map(([k,l])=>`<div class="pair"><span>${l}</span><kbd>${k}</kbd></div>`).join('')}</div>`)
}
