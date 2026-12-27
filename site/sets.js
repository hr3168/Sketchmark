import {$,$$,t,user,h,fmt,dialog,modal} from './ui.js'

const subsets=['Subset A','Subset B','Remain']
const folderIcon='<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M3 19V5a1 1 0 0 1 1-1h6l2 3h8a1 1 0 0 1 1 1v3M3 19l3-8h16l-3 9H4z"/></svg>'
export const folderButton=()=>`<button id="folder" class="primary big">${folderIcon}${t('选择文件夹','Select folder')}</button>`
const codes=()=>Object.keys(user.plan).sort()
const key=review=>'set.'+user.role+(review?'.review':'.local')
export function selectSet(review,name=''){sessionStorage.setItem(key(review),name)}
const ownerKey=()=>'remain.'+user.role
function assignment(){
  const id=user.role.match(/^(?:coder[-_.]?)?0?([12])$/i)
  return sessionStorage.getItem(ownerKey())??(id?'Coder0'+id[1]:'')
}
export function groupView(library,review){
  const chosen=sessionStorage.getItem(key(review))
  const name=subsets.includes(chosen)?chosen:''
  const owner=name==='Remain'&&!review?assignment():''
  const all=codes().filter(c=>name==='Remain'?!owner||user.plan[c].coder===owner:user.plan[c].subset===name)
  const items=name?library.filter(v=>v.plan?.subset===name&&(!owner||v.plan.coder===owner))
    .sort((a,b)=>a.plan.code.localeCompare(b.plan.code)||a.plan.part-b.plan.part):library
  const missing=all.filter(code=>!items.some(v=>v.plan?.code===code))
  const group=(n,txt)=>`<button class="ghost" data-set="${n}" aria-pressed="${n===name}">${txt}</button>`
  const markup=`<div class="setbar row">
    ${group('',t('全部','All'))}
    ${subsets.map(n=>{
      const count=library.filter(v=>v.plan?.subset===n).length
      const total=n==='Remain'?codes().length*2:codes().filter(c=>user.plan[c].subset===n).length
      return group(n,n+` <span>${count}${review?'':'/'+total}</span>`)
    }).join('')}
    ${name==='Remain'&&!review?`<select id="assignee" aria-label="${t('按分工查看','Assignment')}">
       ${['','Coder01','Coder02'].map(o=>`<option value="${o}" ${o===owner?'selected':''}>${o||t('全部分工','All assignments')}</option>`).join('')}</select>`:''}</div>
    ${name&&!review?`<div class="set-info"><span>${name==='Remain'?t('按分工标注前后两段','Two remaining clips per source'):t('两人独立标注','Code independently')} · ${items.length}/${all.length*(name==='Remain'?2:1)} ${t('段已添加','clips added')}</span>
      ${missing.length?`<span>${t('待添加','Missing')} · ${missing.join(', ')}</span>`:''}</div>`:''}`
  function bind(redraw){
    $$('[data-set]').forEach(b=>b.onclick=()=>{selectSet(review,b.dataset.set);redraw()})
    if($('#assignee'))$('#assignee').onchange=e=>{sessionStorage.setItem(ownerKey(),e.target.value);redraw()}
  }
  return {name,owner,items,markup,bind,query:name?'&ids='+items.map(v=>v.id).join(','):''}
}

const videoFile=f=>/\.(mp4|m4v|mov|webm)$/i.test(f.name)&&!f.name.startsWith('.')&&!f.webkitRelativePath?.split('/').includes('__MACOSX')
function parseName(file){
  const clean=file.name.replace(/\.[^.]+$/,'').normalize('NFKC').trim()
  const code=clean.match(/^([bB]?\d{2})(?=$|[\s._()\[\]—–-])/)?.[1].toUpperCase()
  return {code,title:(code?clean.slice(code.length).replace(/^[\s._—–-]+/,''):'')||clean}
}

function probe(file){
  return new Promise(resolve=>{
    const player=document.createElement('video'), url=URL.createObjectURL(file)
    const timer=setTimeout(()=>end(0),15000)
    function end(ms){
      clearTimeout(timer)
      player.onerror=player.onloadedmetadata=null
      player.removeAttribute('src');player.load();URL.revokeObjectURL(url)
      resolve(ms)
    }
    player.muted=true;player.preload='metadata'
    player.onerror=()=>end(0)
    player.onloadedmetadata=()=>end(player.videoWidth&&Number.isFinite(player.duration)?Math.round(player.duration*1000):0)
    player.src=url
  })
}

function sendFile(row,progress,signal){
  return new Promise((resolve,reject)=>{
    const req=new XMLHttpRequest()
    const params=new URLSearchParams({duration:row.duration,title:parseName(row.file).title.slice(0,112)})
    req.open('POST','/api/plan/'+row.code+'?'+params)
    req.setRequestHeader('X-Coder-ID',encodeURIComponent(user.role))
    req.responseType='json'
    req.upload.onprogress=e=>progress(e.loaded)
    req.onload=()=>req.status===200?resolve():reject(new Error(typeof req.response?.detail==='string'?req.response.detail:t('添加失败，请检查磁盘空间','Import failed. Check disk space.')))
    req.onerror=()=>reject(new Error(t('本机连接中断','Connection interrupted')))
    req.onabort=()=>reject(new Error(t('已取消','Cancelled')))
    signal.addEventListener('abort',()=>req.abort(),{once:true})
    req.send(row.file)
  })
}

export function folderImport(files,library,onAdded){
  const available=Array.from(files).filter(videoFile)
  const zipped=!available.length&&Array.from(files).some(f=>/\.zip$/i.test(f.name))
  const records=codes().map(code=>{
    const done=library.some(v=>v.plan?.code===code)
    const candidates=available.filter(f=>parseName(f).code===code)
    return {code,done,candidates,selected:false,spec:user.plan[code]}
  })
  const added=[]
  let busy=false
  modal(t('匹配视频文件','Match local videos'),`
    <div class="match-intro"><span id="matchCount"></span>
      <small>${zipped?t('检测到 ZIP，请解压后选择包含视频的文件夹。','Unzip the download and choose the extracted video folder.'):t('每个原片只复制到本机一次，自动建立 3 个片段。','Each local copy supplies three clips.')}</small></div>
    <div class="scroll match-list">${records.map(r=>`<div class="match-row" id="row-${r.code}"></div>`).join('')}</div>
    <footer class="match-foot"><div class="grow"><span id="summary"></span><progress id="sent" hidden></progress></div>
      <button id="stop" hidden>${t('停止','Stop')}</button>
      <button id="applyPlan" class="primary"></button></footer>
    <input hidden id="pickOverride" type="file" accept=".mp4,.m4v,.webm,.mov">`,true)
  const apply=$('#applyPlan'), count=$('#matchCount'), foot=$('#summary'), bar=$('#sent'), stop=$('#stop'), pick=$('#pickOverride')
  const pending=()=>records.filter(r=>r.selected&&!r.done&&r.valid)
  const done=()=>dialog.close()
  dialog.onclose=()=>{if(added.length)onAdded(added)}
  function summary(){
    if(busy)return
    const ready=records.filter(r=>r.valid&&!r.done).length
    const linked=records.filter(r=>r.done).length
    const sel=pending(), checking=records.some(r=>r.checking)
    count.textContent=t(`已添加 ${linked} · 匹配 ${ready} · 待匹配 ${records.length-ready-linked}`,`Added ${linked} · Matched ${ready} · Missing ${records.length-ready-linked}`)
    foot.textContent=sel.length?`${sel.length*3} ${t('个片段','clips')} · ${(sel.reduce((a,r)=>a+r.file.size,0)/1048576).toFixed(1)} MB`:t('可指定改名或遗漏的文件','Choose renamed or missing files')
    apply.disabled=checking
    apply.textContent=checking?t('检查中…','Checking…'):sel.length?t(`添加 ${sel.length} 个原片`,`Add ${sel.length} files`):t('完成','Done')
  }
  function draw(r){
    const el=$('#row-'+r.code)
    if(!el)return
    const s=r.spec, dup=r.candidates.length>1&&!r.file
    const status=r.done?t('已添加','Added'):r.checking?t('检查中','Checking'):r.error||(!r.file?(dup?t('多份同编号，请指定','Duplicate ID, select one'):t('未找到','Not found')):r.file.name)
    el.innerHTML=`<input type="checkbox" aria-label="${r.code}" ${r.done||!r.valid||busy?'disabled':''} ${r.selected||r.done?'checked':''}>
      <b>${r.code}</b><div><strong class="${r.error||dup?'warn':r.done||r.valid?'has-file':''}" title="${h(status)}">${h(status)}</strong>
      <small>${s.subset} · ${fmt(s.start)} – ${fmt(s.end)} &nbsp; / &nbsp; Remain · ${s.coder}</small></div>
      ${r.done?'':`<button class="ghost blue" ${busy||r.checking?'disabled':''}>${r.file?t('更换','Change'):t('指定','Choose')}</button>`}`
    el.querySelector('input').onchange=e=>{r.selected=e.target.checked;summary()}
    const button=el.querySelector('button')
    if(button)button.onclick=()=>{pick.value='';pick.onchange=()=>{if(pick.files[0])inspect(r,pick.files[0])};pick.click()}
  }
  async function inspect(r,file){
    r.file=file;r.checking=true;r.valid=r.selected=false;r.error=''
    draw(r);summary()
    const ms=await probe(file)
    if(!apply.isConnected)return
    r.duration=ms;r.checking=false
    if(!ms||!videoFile(file))r.error=t('无法读取视频','Cannot read video')
    else if(file.size>16*1024**3)r.error=t('超过 16 GB','Over 16 GB')
    else if(Math.abs(ms-r.spec.duration)>user.tolerance)r.error=t(`片长不符 · ${fmt(ms)}，应为 ${fmt(r.spec.duration)}`,`Length ${fmt(ms)}, expected ${fmt(r.spec.duration)}`)
    else r.valid=r.selected=true
    draw(r);summary()
  }
  records.forEach(r=>{if(!r.done&&r.candidates.length===1)inspect(r,r.candidates[0]);else draw(r)})
  summary()
  apply.onclick=async()=>{
    const list=pending()
    if(!list.length)return done()
    const controller=new AbortController()
    const warn=e=>{e.preventDefault();e.returnValue=''}
    window.addEventListener('beforeunload',warn)
    busy=true;apply.disabled=$('#close').disabled=true
    dialog.oncancel=e=>e.preventDefault()
    bar.hidden=stop.hidden=false;bar.max=list.reduce((s,r)=>s+r.file.size,0)
    stop.onclick=()=>controller.abort()
    records.forEach(draw)
    let bytes=0
    try{
      for(const [i,r] of list.entries()){
        if(controller.signal.aborted)break
        foot.textContent=t(`正在复制 ${r.code} · ${i+1}/${list.length}`,`Copying ${r.code} · ${i+1}/${list.length}`)
        try{
          await sendFile(r,n=>bar.value=bytes+n,controller.signal)
          r.done=true;added.push(r.spec.subset)
        }catch(err){
          r.error=err.message;r.selected=false
          if(!controller.signal.aborted)r.valid=false
        }
        bytes+=r.file.size;draw(r)
      }
    }finally{
      window.removeEventListener('beforeunload',warn)
      busy=false;$('#close').disabled=false;dialog.oncancel=null;bar.hidden=stop.hidden=true
      records.forEach(draw);summary()
    }
    if(list.every(r=>r.done))done()
  }
}
