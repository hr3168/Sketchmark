import {$,$$,main,user,t,zh,api,icon,btn,h,fmt,parseTime,modal,dialog,error,codebook,shortcuts,toast} from './ui.js'
import {groupView,folderButton,folderImport,selectSet} from './sets.js'
import {studio,kinds,outcomes} from './studio.js'

if(location.hash)history.replaceState(null,'',location.pathname)
let reviews=[], reviewTab=new URLSearchParams(location.search).has('reviews')
document.documentElement.lang=t('zh-CN','en')
let leave=async()=>true, library=[], active=false
const logo='<span class="brand"><img src="logo.svg" width="32" height="32" alt="">Sketchmark</span>'
const language=`<button id="lang" class="ghost lang">${t('EN','中文')}</button>`
function header(book,workspace=false){
  active=workspace
  $('header').innerHTML=`<button class="ghost brandbtn" id="home">${logo}</button>
    <div class="sep"></div>
    <button id="library" class="ghost ${workspace?'':'here'}">${icon(workspace?'back':'film')}${t('视频库','Library')}</button>
    <button id="book" class="ghost">${icon('book')}${t('编码手册','Codebook')} <small>v${book.version}</small></button>
    <div class="grow"></div>${workspace?btn('keys','keys',t('快捷键','Shortcuts')):''}
    ${language}<div class="sep"></div><span class="role"><b>${h(Array.from(user.role)[0])}</b><span>${h(user.role)}</span></span>${btn('exit','exit',t('切换 Coder ID','Change Coder ID'))}`
  $('#home').onclick=$('#library').onclick=()=>go('')
  $('#book').onclick=()=>{ $('video#player')?.pause();codebook(workspace?book:user.book,!workspace) }
  if(workspace)$('#keys').onclick=()=>{$('#player').pause();shortcuts()}
  $('#exit').onclick=async()=>{if(await leave()){sessionStorage.removeItem('coderId');location.replace(location.pathname)}}
  $('#lang').onclick=languageSwitch
}
async function languageSwitch(){
  if(!await leave())return
  localStorage.lang=zh?'en':'zh'
  location.reload()
}
function signin(message=''){
  $('header').innerHTML=logo+'<div class="grow"></div>'+language
  $('#lang').onclick=languageSwitch
  main.className='welcome'
  main.innerHTML=`<div class="welcome-inner">
    <h1>${t('草图行为标注','Sketch coding')}</h1>
    <form id="auth"><label>Coder ID<input id="coder" autocomplete="off" autocapitalize="none" spellcheck="false" required maxlength="40" autofocus></label>
    <div id="error">${h(message)}</div><button class="primary big">${t('进入工作区','Enter workspace')}${icon('go')}</button></form></div>`
  $('#auth').onsubmit=e=>{
    e.preventDefault()
    user.role=$('#coder').value.trim().normalize('NFC')
    if(!user.role)return error(t('请输入 Coder ID','Enter a Coder ID'))
    start()
  }
}
async function start(){
  if(!user.role)return signin()
  try{
    const home=await api('home')
    sessionStorage.coderId=home.role
    user.role=home.role;user.book=home.book;user.plan=home.plan;user.tolerance=home.tolerance;library=home.videos;reviews=home.reviews
    await show(new URLSearchParams(location.search).get('video'))
  }catch(e){signin(e.message)}
}
async function show(id){
  if(!id)return drawLibrary()
  try{
    const v=await api('videos/'+id)
    reviewTab=!!v.review
    header(v.book,true)
    leave=studio(v,go)
  }catch(e){drawLibrary();toast(e.message)}
}
async function go(id,at=null){
  if(!await leave())return
  leave=async()=>true
  history.replaceState(null,'',location.pathname+(id?'?video='+id+(at===null?'':'&at='+at):reviewTab?'?reviews':''))
  await start()
}
function action(v){
  if(v.review)return t('打开复核','Review')
  if(v.complete===v.n)return t('已完成','Completed')
  return v.complete?t('继续标注','Resume'):t('开始标注','Start coding')
}
function drawLibrary(){
  header(user.book)
  const view=groupView(reviewTab?reviews:library,reviewTab)
  const items=view.items
  const ready=items.filter(v=>v.review||v.complete===v.n).length
  main.className='library'
  main.innerHTML=`<div class="headline">
    <h1>${t('视频库','Video library')}</h1>
    <div class="row libraryActions">
    <button id="import">${icon('layers')}${t('导入复核','Import for review')}</button>
    <button id="upload">${icon('plus')}${t('添加视频','Add video')}</button>${folderButton()}</div></div>
    <div class="row tools sections">
      <div class="row tabs"><button class="ghost ${reviewTab?'':'here'}" id="localTab">${t('我的标注','My coding')} · ${library.length}</button>
      <button class="ghost ${reviewTab?'here':''}" id="reviewTab">${t('复核','Reviews')} · ${reviews.length}</button></div>
      ${items.length?`<div class="row"><button class="ghost blue" id="discover">${icon('branch')}${t('发现汇总','Discoveries')}</button>
      <button id="allExport" ${ready?'':'disabled'} title="${t('只导出已完成的视频','Export completed videos only')}">${icon('download')}${view.name?(reviewTab?t('导出本组复核','Export set reviews'):t('导出本组标注','Export set')):reviewTab?t('导出复核','Export reviews'):t('导出我的标注','Export my coding')} (${ready})</button></div>`:''}
    </div>
    ${view.markup}
    ${items.length?`<div class="row listbar">
      <input id="search" type="search" placeholder="${t('搜索视频或来源','Search title or source')}">
      <select id="filter"><option value="all">${t('全部状态','All statuses')}</option><option value="todo">${t('未完成','Unfinished')}</option><option value="done">${t('已完成','Completed')}</option></select></div>
      <div id="items"></div>`:
      reviewTab?`<button class="drop" id="emptyImport">${icon('layers',30)}${t('选择一份或两份标注 ZIP','Select one or two coding ZIPs')}</button>`:
      `<button id="drop" class="drop"><span class="cloud">${icon('cloud',34)}</span>
     <strong>${t('选择下载好的视频文件夹','Select your video folder')}</strong>
     <span>${t('按文件名中的编号匹配，自动定位标注片段','Match numbered files and open each assigned clip automatically')}</span>
     <small>MP4 · MOV · WebM &nbsp; / &nbsp; 15s</small></button>`}
    <input hidden type="file" id="directory" webkitdirectory multiple>
    <input hidden type="file" id="multi" multiple accept=".mp4,.mov,.m4v,.webm">
    <input hidden type="file" accept=".mp4,.m4v,.mov,.webm,video/mp4,video/webm,video/quicktime" id="file">
    <input hidden type="file" accept=".zip,application/zip" multiple id="packages">`
  view.bind(drawLibrary)
  const folder=$('#directory'), multi=$('#multi')
  const match=files=>folderImport(files,library,async added=>{
    reviewTab=false
    selectSet(false,view.name==='Remain'||added.includes(view.name)?view.name:added.includes('Subset A')?'Subset A':'Subset B')
    await go('')
    toast(t(`已添加 ${added.length} 个视频，共 ${added.length*3} 个片段`,`Added ${added.length} videos, ${added.length*3} clips`))
  })
  $('#folder').onclick=()=>('webkitdirectory' in folder?folder:multi).click()
  folder.onchange=multi.onchange=e=>{
    const files=Array.from(e.target.files);e.target.value=''
    if(files.length)match(files)
  }
  function list(){
    const term=$('#search').value.trim().toLowerCase(),flt=$('#filter').value
    const vs=items.filter(v=>(v.title+' '+v.source).toLowerCase().includes(term)&&
      (flt==='all'||flt===(v.complete===v.n?'done':'todo')))
    $('#items').innerHTML=vs.map(v=>`<button class="vrow" data-video="${v.id}">
      ${v.review&&!v.media?`<small>${t('未关联视频','No media')}</small>`:`<video muted preload="metadata" playsinline src="/media/${v.media||v.id}#t=${v.start/1000+0.05}"></video>`}
      <div class="vname"><strong>${h(v.title)}</strong><small>${v.plan?.coder?h(v.plan.coder)+' · ':''}${v.review?h(v.coders.join(' / '))+' · ':''}${fmt(v.start)} – ${fmt(v.end,true)} · ${v.step/1000}s · v${v.version}</small></div>
      <div class="vprogress"><small>${v.review?t('已复核','Reviewed'):t('我的进度','My progress')} &nbsp; ${v.complete} / ${v.n}</small><progress value="${v.complete}" max="${v.n}"></progress></div>
      <span class="blue">${action(v)} ${icon('right')}</span></button>`).join('')||`<p class="sub">${t('没有匹配项','No matches')}</p>`
    $$('[data-video]').forEach(b=>b.onclick=()=>go(b.dataset.video))
  }
  if(items.length){
    $('#discover').onclick=()=>discoveries(view.query)
    $('#allExport').onclick=async e=>{
      const b=e.currentTarget
      if(ready<items.length&&!confirm(t(`只导出已完成的 ${ready} 个视频，跳过其余 ${items.length-ready} 个。继续？`,`Export ${ready} completed videos and skip ${items.length-ready} unfinished videos?`)))return
      b.disabled=true
      try{
        const blob=await api('library/export?reviews='+reviewTab+view.query)
        const link=document.createElement('a')
        link.href=URL.createObjectURL(blob);link.download='Sketchmark_'+(reviewTab?'Review_':'')+user.role+(view.name?'_'+view.name+(view.owner?'_'+view.owner:''):'')+'.zip';link.click()
        setTimeout(()=>URL.revokeObjectURL(link.href),30000)
      }catch(e){toast(e.message)}
      finally{b.disabled=false}
    }
    $('#search').oninput=$('#filter').onchange=list;list()}
  $('#localTab').onclick=()=>{reviewTab=false;go('')}
  $('#reviewTab').onclick=()=>{reviewTab=true;go('')}
  $('#file').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)upload(f)}
  $('#upload').onclick=()=>$('#file').click()
  if($('#drop'))$('#drop').onclick=$('#folder').onclick
  $('#import').onclick=()=>$('#packages').click()
  if($('#emptyImport'))$('#emptyImport').onclick=$('#import').onclick
  $('#packages').onchange=async e=>{
    const files=Array.from(e.target.files)
    e.target.value=''
    if(!files.length)return
    if(files.length>2)return toast(t('一次最多选择两份标注 ZIP。','Select up to two coding ZIPs.'))
    const form=new FormData()
    files.forEach(f=>form.append('packages',f))
    const b=$('#import')
    b.disabled=true
    try{
      const res=await api('import',form,'POST')
      reviewTab=true;selectSet(true)
      await go(res.items.length===1?res.items[0].id:'')
      const single=res.items.filter(i=>i.coders.length===1).length
      toast(single?t(`${single} 段为单人标注，请核对分工。`,`${single} clips have one coder. Check assignments.`):t(`已载入 ${res.items.length} 段双人复核。`,`Loaded ${res.items.length} paired reviews.`))
    }catch(e){toast(e.message)}
    finally{b.disabled=false}
  }
}
document.ondragover=e=>{e.preventDefault();$('#drop')?.classList.add('over')}
document.ondragleave=()=>$('#drop')?.classList.remove('over')
document.ondrop=e=>{
  e.preventDefault();$('#drop')?.classList.remove('over')
  if(!active&&user.role&&!dialog.open&&e.dataTransfer.files[0]){
    if(e.dataTransfer.files.length>1){$('#multi').files=e.dataTransfer.files;$('#multi').dispatchEvent(new Event('change'))}
    else upload(e.dataTransfer.files[0])
  }
}
function upload(file){
  const url=URL.createObjectURL(file)
  modal(t('添加本地视频','Add local video'),`<form id="uploadForm"><div class="scroll">
    <video id="preview" muted controls playsinline></video>
    <label>${t('视频名称','Video title')}<input required maxlength="140" id="name" value="${h(file.name.replace(/\.[^.]+$/,''))}"></label>
    <label>${t('来源 / 创作者（可选）','Source / creator (optional)')}<input maxlength="500" id="source"></label>
    <div class="row triple">
    <label>${t('片段起点','Start')}<input id="from" value="00:00" required></label>
    <label>${t('片段终点','End')}<input id="to" required></label>
    <label>${t('时间窗','Window')}<select id="step">${[5,10,15,20,30,60].map(n=>`<option ${n===15?'selected':''} value="${n*1000}">${n} s</option>`).join('')}</select></label></div>
    <div class="row"><button type="button" class="ghost blue" id="setFrom">${t('当前为起点','Set start here')}</button><button type="button" class="ghost blue" id="setTo">${t('当前为终点','Set end here')}</button></div>
    <p class="sub" id="summary"></p><progress hidden max="100" id="sent"></progress><button hidden id="cancelUpload" type="button" class="ghost danger">${t('取消上传','Cancel upload')}</button>
    <div id="error"></div></div><footer><small>${t('编码手册','Codebook')} v${user.book.version} · ${(file.size/1048576).toFixed(1)} MB</small>
    <button class="primary" disabled id="send">${icon('upload')}${t('添加并标注','Add & code')}</button></footer></form>`)
  const p=$('#preview'), form=$('#uploadForm')
  let pending=false
  const params=()=>({title:$('#name').value,source:$('#source').value,duration:Math.round(p.duration*1000),
    start:parseTime($('#from').value),end:parseTime($('#to').value),step:+$('#step').value,version:user.book.version})
  function update(){
    const {start,end,duration,step}=params()
    const valid=start>=0&&end>start&&end<=duration&&duration<=86400000&&file.size<=16*1024**3
    $('#send').disabled=!valid||pending
    $('#summary').textContent=valid?t(`共 ${Math.ceil((end-start)/step)} 窗 · 按原视频时码记录，末窗保留实际长度。`,`${Math.ceil((end-start)/step)} windows · Original timecodes, including the short final window.`):t('检查起止时间和大小（最多 16 GB / 24 小时）','Check the range and file size (16 GB / 24h max)')
  }
  p.onloadedmetadata=()=>{
    if(!Number.isFinite(p.duration)||!p.videoWidth)return p.onerror()
    $('#to').value=fmt(p.duration*1000,true);update()
  }
  p.onerror=()=>{$('#send').disabled=true;error(t('浏览器无法播放此文件，请使用 H.264 MP4。','Cannot play this file. Try an H.264 MP4.'))}
  p.src=url
  form.oninput=update
  for(const name of ['From','To'])$('#set'+name).onclick=()=>{$('#'+name.toLowerCase()).value=fmt(p.currentTime*1000,true);update()}
  dialog.onclose=()=>{p.pause();URL.revokeObjectURL(url)}
  form.onsubmit=e=>{
    e.preventDefault()
    if(pending)return
    const req=new XMLHttpRequest()
    req.open('POST','/api/videos?'+new URLSearchParams(params()))
    req.setRequestHeader('X-Coder-ID',encodeURIComponent(user.role))
    req.upload.onprogress=e=>{$('#sent').value=100*e.loaded/file.size}
    const finish=()=>{
      pending=false;$('#cancelUpload').hidden=true;form.querySelectorAll('input,select,button').forEach(b=>b.disabled=false)
      $('#close').disabled=false;dialog.oncancel=null;$('#sent').hidden=true
      window.removeEventListener('beforeunload',warn)
      update()
    }
    req.onload=()=>{
      finish()
      if(req.status===200){selectSet(false);dialog.close();go(JSON.parse(req.responseText).id)}
      else error(t('上传失败，请检查格式、大小和磁盘空间。','Upload failed. Check format, size and disk space.')+' '+req.status)
    }
    req.onerror=()=>{finish();error(t('连接中断，请重试','Connection lost, try again'))}
    const warn=e=>{e.preventDefault();e.returnValue=''}
    window.addEventListener('beforeunload',warn)
    p.pause();error('');$('#sent').hidden=false
    pending=true;form.querySelectorAll('input,select,button').forEach(b=>b.disabled=true)
    $('#close').disabled=true;dialog.oncancel=e=>e.preventDefault()
    req.onabort=()=>{finish();error(t('已取消','Cancelled'))}
    const cancel=$('#cancelUpload')
    cancel.hidden=false;cancel.disabled=false;cancel.onclick=()=>req.abort()
    req.send(file)
  }
}
document.addEventListener('bookUpdated',()=>{if(!active)go('')})
start()

async function discoveries(query){
  let rows
  try{rows=await api('findings?reviews='+reviewTab+query)}catch(e){return toast(e.message)}
  const labels=[...new Set(rows.map(r=>r.label).filter(Boolean))]
  modal(t('发现汇总','Discoveries'),`<div class="scroll"><p class="sub">${t('点击时码回到原视频。','Select a time to reopen the source.')}</p>
    <div class="row filters"><select id="kindFilter"><option value="">${t('所有类型','All types')}</option>
    ${Object.entries(kinds).map(([k,l])=>`<option value="${k}">${l}</option>`).join('')}</select>
    <select id="typeFilter"><option value="">${t('所有关联行为','All behaviours')}</option>
    ${labels.map(l=>`<option>${h(l)}</option>`).join('')}</select></div>
    <input type="search" id="findText" placeholder="${t('搜索描述、视频或复核意见','Search evidence, video or decision')}">
    <div id="found"></div></div>`,true)
  function render(){
    const search=$('#findText').value.trim().toLowerCase()
    const list=rows.filter(r=>(!$('#kindFilter').value||r.kind===$('#kindFilter').value)&&(!$('#typeFilter').value||r.label===$('#typeFilter').value)&&
      (r.title+' '+r.text+' '+(r.reason||'')).toLowerCase().includes(search))
    $('#found').innerHTML=`<p class="sub">${list.length} ${t('条记录，来自','entries from')} ${new Set(list.map(r=>r.video)).size} ${t('个视频','videos')}</p>`+
    list.map((r,i)=>`<section class="entry"><div class="row"><button class="ghost blue" data-find="${i}">${icon('play',13)}${fmt(r.at,true)}</button><strong>${h(r.title)}</strong><small>v${r.version} · Coder ${h(r.role)}</small></div><p><b>${r.kind==='example'?'★ ':''}${kinds[r.kind]} ${h(r.label)}</b>${r.text?' · '+h(r.text):''}</p>
    ${r.outcome?`<div class="sample">${t('窗口复核','Window decision')} · ${outcomes[r.outcome]} · ${h(r.reason)}</div>`:''}</section>`).join('')
    $$('[data-find]').forEach(b=>b.onclick=()=>{const r=list[+b.dataset.find];dialog.close();go(r.video,r.at)})
  }
  $('#findText').oninput=$('#kindFilter').onchange=$('#typeFilter').onchange=render
  render()
}
