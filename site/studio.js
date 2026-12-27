import {$,$$,main,user,t,zh,api,icon,btn,h,fmt,modal,dialog,error,toast,title,longTitle,dot,color} from './ui.js'

export const kinds={pattern:t('新模式','New pattern'),behaviour:t('新行为','New behaviour'),example:t('典型实例','Example')}
const states={coded:t('目标行为','Target behaviour'),none:t('无','None'),target:t('目标行为（未分类）','Target (unclassified)'),uncertain:t('存疑','Unsure'),gap:t('不可观察','Not visible')}
export const outcomes={keep:t('归入已有类别','Existing code'),pattern:t('补充操作模式','Add pattern'),behaviour:t('新增行为候选','Propose behaviour'),refine:t('修订类别边界','Refine definition'),exclude:t('排除','Exclude'),pending:t('待讨论','Discuss later')}
const options=(dict,value)=>Object.entries(dict).map(([k,label])=>`<option value="${k}" ${k===value?'selected':''}>${h(label)}</option>`).join('')
const same=(a,b)=>a.state===b.state&&a.labels.slice().sort().join()===b.labels.slice().sort().join()
const star=f=>f.kind==='example'&&!f.text
const isTarget=m=>m.state==='target'||(m.state==='coded'&&!!(m.labels.length||m.findings.length))
const fresh=()=>({labels:[],state:'coded',note:'',done:false,findings:[],rev:0})

export function studio(v,go){
  const role=user.role, data=v.marks[role]??{}, codes=v.book.codes
  const name=id=>title(codes.find(c=>c.id===id))
  const joint=!!v.review, locked=joint, coders=Object.keys(v.marks)
  const paired=joint&&coders.length===2
  const noMedia=joint&&!v.media
  const path='videos/'+v.id, practice=v.id==='practice'
  const indices=Array.from({length:v.n},(_,i)=>i)
  const from=i=>v.start+i*v.step, to=i=>Math.min(v.end,from(i)+v.step)
  const completed=()=>Object.values(data).filter(m=>m.done).length
  const discrepancy=i=>paired&&!same(v.marks[coders[0]][i],v.marks[coders[1]][i])
  const flagged=i=>Object.values(v.marks).some(m=>m[i]?.findings.length||['target','uncertain'].includes(m[i]?.state))
  const reviewed=i=>v.decisions[i]&&v.decisions[i].outcome!=='pending'
  const needsReview=i=>(!paired||discrepancy(i)||flagged(i))&&!reviewed(i)
  const filters=joint?{all:t('全部窗口','All windows'),pending:t('待复核','Needs review'),diff:t('有分歧','Differences'),flags:t('发现与标记','Flagged'),done:t('已复核','Reviewed')}:
    {all:t('全部窗口','All windows'),todo:t('未完成','Unfinished'),flags:t('发现与标记','Flagged')}
  if(!paired)delete filters.diff
  const testFilter=(i,f)=>({all:true,todo:!data[i]?.done,flags:flagged(i),pending:needsReview(i),diff:discrepancy(i),done:reviewed(i)})[f]
  let idx=(joint?indices.find(needsReview):indices.find(i=>!data[i]?.done))??0
  const params=new URLSearchParams(location.search)
  let initial=from(idx)
  if(params.has('at')){
    initial=Math.min(v.end-1,Math.max(v.start,Number(params.get('at'))||0))
    idx=Math.floor((initial-v.start)/v.step)
  }
  let filter='all', context=false, stopAt=to(idx), startAt=from(idx), focusTime=initial
  let dirty=new Set(), saving=null, failed='', delay, frame, alive=true, busy=false, decisionDirty=false
  const row=()=>data[idx]??(data[idx]=fresh())
  const countText=()=>joint?t(`${indices.filter(needsReview).length} 窗待复核`,`${indices.filter(needsReview).length} to review`):`${completed()} / ${v.n}`
  main.className='studio'
  main.innerHTML=`<div class="workhead">
    <div class="videoName"><div class="eyebrow">${practice?t('练习视频','PRACTICE'):'STUDY 01'} &nbsp; / &nbsp; ${joint?t('复核','REVIEW'):t('独立标注','INDEPENDENT CODING')}</div><h2 title="${h(v.title)}">${h(v.title)}</h2></div>
    <div class="grow"></div>
    <button id="saved" class="ghost saved"></button>
    <button class="primary" id="export">${icon('download')}${joint?t('导出复核','Export review'):t('导出标注','Export coding')}</button>
    </div>
    <div class="workgrid">
    <div class="left">
    <section class="media">
      <div class="screen"><video id="player" playsinline muted preload="auto" ${practice?'poster="chairs.webp"':''}></video><div class="overlay" hidden></div><span id="context" hidden></span></div>
      <div class="controls">
        <div class="track"><div id="rangeMark"></div><input id="seek" aria-label="Seek" type="range" min="0" max="${v.duration}" step="1" value="${from(idx)}"></div>
        <div class="row">
        ${btn('play','play',t('播放 / 暂停','Play / pause'),'pbutton')}
        ${btn('replay','replay',t('重播本窗 R','Replay window R'))}
        <time id="time"></time><time class="duration">/ ${fmt(v.duration)}</time><div class="grow"></div>
        <button class="ghost" aria-pressed="false" id="continuous" title="${t('连续观看，自动切窗，不自动确认','Continue across windows without confirming')}">${t('连播','Continuous')}</button>
        <button id="look" class="ghost" title="${t('前后各多看 5 秒 C','Watch with 5s of context C')}">${icon('context')} ±5s</button>
        <select id="speed" aria-label="Playback rate">${[.25,.5,.75,1,1.25,1.5,2,3].map(n=>`<option value="${n}" ${n===1?'selected':''}>${n}×</option>`).join('')}</select>
        ${btn('sound','mute',t('声音','Audio'))}${btn('full','expand',t('全屏','Fullscreen'))}
        </div>
      </div>
    </section>
    <section class="navigator">
      <div class="row"><strong>${t('时间窗','Windows')}</strong><small>${v.step/1000}s</small>
      <span id="count"></span><div class="grow"></div>
      <select aria-label="Filter windows" id="windowsFilter">${options(filters,filter)}</select></div>
      <div class="tiles" id="tiles"></div>
      <div class="row navbottom"><div id="legend"></div><div class="grow"></div>
      ${btn('prevpage','left',t('上一页','Previous page'))}<small id="page"></small>${btn('nextpage','right',t('下一页','Next page'))}
      </div>
    </section>
    </div>
    <section class="side">
      <div class="sidehead"><div><small id="number"></small><h2 id="interval"></h2></div><div class="grow"></div>
      ${btn('prev','left',t('上一个窗口 [','Previous window ['),'')}${btn('next','right',t('下一个窗口 ]','Next window ]'),'')}</div>
      <div id="panel"></div><div id="bottom"></div>
    </section></div>`
  const player=$('#player'), seek=$('#seek')
  player.muted=true
  player.onloadedmetadata=()=>{player.currentTime=focusTime/1000;clock()}
  player.onerror=()=>{const o=$('.overlay');o.hidden=false;o.textContent=t('播放失败。请刷新或使用 H.264 MP4。','Playback failed. Refresh or try H.264 MP4.')}
  if(noMedia){
    player.hidden=true
    $('.controls').hidden=true
    $('.screen').insertAdjacentHTML('beforeend','<div class="missing">'+t('此电脑没有对应原片。可直接复核标注，或在视频库添加相同的视频文件后再打开复核。','Review the notes here, or add the same video file to the library and reopen this review to play it.')+'</div>')
  }else player.src='/media/'+(v.media||v.id)
  player.onplay=()=>{$('#play').innerHTML=icon('pause');tick()}
  player.onpause=()=>{$('#play').innerHTML=icon('play');cancelAnimationFrame(frame);clock()}
  player.ontimeupdate=clock
  player.onended=()=>{if(context)resetContext()}
  let continuous=false
  $('#continuous').onclick=()=>{
    continuous=!continuous
    $('#continuous').setAttribute('aria-pressed',String(continuous))
    if(continuous)toast(t('连续播放时自动切换窗口，不自动确认标注。','Playback follows the window. Confirmation stays manual.'))
  }
  function tick(){
    if(!alive||player.paused)return
    clock()
    if(player.currentTime*1000>=stopAt-5){
      if(continuous&&!context&&idx+1<v.n&&!busy&&!decisionDirty&&!dialog.open){
        flush()
        idx=Math.min(v.n-1,Math.max(idx+1,Math.floor((player.currentTime*1000-v.start)/v.step)))
        filter='all';$('#windowsFilter').value=filter
        focusTime=from(idx);resetContext();draw()
        frame=requestAnimationFrame(tick)
        return
      }
      player.pause()
      if(context)resetContext()
      return
    }
    frame=requestAnimationFrame(tick)
  }
  function clock(){
    if(!alive)return
    const ms=Math.round(player.currentTime*1000)
    $('#time').textContent=fmt(ms)
    seek.value=ms
    seek.style.setProperty('--pos',ms/v.duration*100+'%')
    if(ms>=from(idx)&&ms<=to(idx))focusTime=ms
  }
  function resetContext(){
    context=false;startAt=from(idx);stopAt=to(idx);$('#context').hidden=true
  }
  function play(mode='toggle'){
    if(noMedia)return
    if(mode==='toggle'&&!player.paused){player.pause();return}
    if(mode==='context'){
      context=true;startAt=Math.max(0,from(idx)-5000);stopAt=Math.min(v.duration,to(idx)+5000)
      $('#context').hidden=false;$('#context').textContent=t('回看上下文 · 标注窗不变','Context · window pinned')
    }else resetContext()
    if(mode!=='toggle'||player.currentTime*1000>=stopAt-40||player.currentTime*1000<startAt-5)player.currentTime=startAt/1000
    player.play().catch(()=>{})
  }
  $('#play').onclick=player.onclick=()=>play()
  $('#replay').onclick=()=>play('replay')
  $('#look').onclick=()=>play('context')
  $('#speed').onchange=e=>player.playbackRate=+e.target.value
  $('#sound').onclick=()=>{player.muted=!player.muted;$('#sound').innerHTML=icon(player.muted?'mute':'volume')}
  $('#full').onclick=()=>player.requestFullscreen?player.requestFullscreen():player.webkitEnterFullscreen?.()
  seek.oninput=()=>{
    const ms=Math.min(v.end-1,Math.max(v.start,+seek.value))
    jump(Math.floor((ms-v.start)/v.step),ms)
  }
  function seekBy(delta){
    player.currentTime=Math.min(stopAt-1,Math.max(startAt,player.currentTime*1000+delta))/1000
  }

  function saveState(){
    const b=$('#saved')
    b.classList.toggle('danger',!!failed)
    b.innerHTML=failed?icon('refresh')+t('保存失败 · 重试','Save failed · Retry'):
      dirty.size||saving?icon('clock',15)+t('保存中','Saving'):
      locked?icon('lock',14)+t('原标注已锁定','Originals locked'):icon('check',16)+t('已保存','Saved')
    b.title=failed
    b.disabled=!failed
    $('#export').disabled=(!joint&&completed()!==v.n)||!!failed||busy
  }
  function markDirty(){
    dirty.add(idx);clearTimeout(delay);delay=setTimeout(flush,300);saveState()
  }
  async function flush(){
    clearTimeout(delay)
    if(saving)return saving
    if(!dirty.size)return true
    failed=''
    saving=(async()=>{
      while(dirty.size){
        const i=dirty.values().next().value
        dirty.delete(i)
        const {updated,...body}=data[i]
        try{
          const res=await api(path+'/mark/'+i,body)
          data[i].rev=res.rev
        }catch(e){
          dirty.add(i);failed=e.message;toast(failed);return false
        }
      }
      return true
    })()
    const ok=await saving
    saving=null
    if(alive)saveState()
    return ok
  }
  $('#saved').onclick=flush
  function pauseHidden(){
    if(document.hidden){player.pause();flush()}
  }
  document.addEventListener('visibilitychange',pauseHidden)
  const warn=e=>{if(dirty.size||saving||decisionDirty||busy){e.preventDefault();e.returnValue=''}}
  window.addEventListener('beforeunload',warn)
  const discard=()=>!decisionDirty||confirm(t('尚未保存复核意见，放弃修改？','Discard unsaved review changes?'))
  function jump(i,time=from(i)){
    if(i<0||i>=v.n||busy)return
    if(idx!==i&&!discard()){clock();return}
    player.pause()
    if(i!==idx){
      flush();decisionDirty=false;idx=i
      draw()
    }
    focusTime=time;resetContext()
    if(player.readyState){player.currentTime=time/1000;clock()}
  }
  const pageSize=24
  let page=0, visible=[]
  function tiles(recenter=false){
    visible=indices.filter(i=>testFilter(i,filter))
    if(recenter)page=Math.max(0,Math.floor(visible.indexOf(idx)/pageSize))
    const pages=Math.max(1,Math.ceil(visible.length/pageSize))
    page=Math.min(pages-1,Math.max(page,0))
    $('#tiles').innerHTML=visible.slice(page*pageSize,page*pageSize+pageSize).map(i=>{
      const state=joint?(reviewed(i)?'done':discrepancy(i)?'diff':''):data[i]?.done?'done':data[i]?.rev||dirty.has(i)?'draft':''
      return `<button class="tile ${state} ${flagged(i)?'flagged':''} ${idx===i?'active':''}" title="${fmt(from(i))} – ${fmt(to(i),true)}" data-i="${i}">${i+1}</button>`
    }).join('')||`<small>${t('此筛选下没有窗口','No windows match')}</small>`
    $$('.tile').forEach(b=>b.onclick=()=>jump(+b.dataset.i))
    $('#page').textContent=(page+1)+' / '+pages
    $('#prevpage').disabled=page===0;$('#nextpage').disabled=page+1>=pages
    $('#count').textContent=countText()
    $('#prev').disabled=!visible.some(i=>i<idx);$('#next').disabled=!visible.some(i=>i>idx)
    $('#legend').innerHTML=`<span class="done"></span>${joint?t('已复核','Reviewed'):t('已完成','Done')} <span class="${joint?'diff':'draft'}"></span>${joint?t('分歧','Difference'):t('草稿','Draft')} <i></i>${t('发现 / 标记','Flagged')}`
    saveState()
  }
  function move(dir){
    const i=dir>0?visible.find(i=>i>idx):visible.slice().reverse().find(i=>i<idx)
    if(i!==undefined)jump(i)
  }
  $('#prev').onclick=()=>move(-1);$('#next').onclick=()=>move(1)
  $('#prevpage').onclick=()=>{page--;tiles()};$('#nextpage').onclick=()=>{page++;tiles()}
  $('#windowsFilter').onchange=e=>{
    filter=e.target.value;tiles(true)
    if(!visible.includes(idx)&&visible.length)jump(visible[0])
  }
  function draw(){
    $('#panel').scrollTop=0
    $('#rangeMark').style.cssText=`left:${from(idx)/v.duration*100}%;width:${(to(idx)-from(idx))/v.duration*100}%`
    $('#number').textContent=t('窗口 ','WINDOW ')+(idx+1)+' / '+v.n
    $('#interval').textContent=fmt(from(idx),true)+' – '+fmt(to(idx),true)
    if(joint)reviewPanel()
    else codingPanel()
    tiles(true)
  }
  const buttons=(selected,review=false)=>codes.map((c,i)=>`<button class="choice ${review?'mini':''}" data-code="${c.id}" aria-pressed="${selected.includes(c.id)}" style="--c:${color(i)}" title="${h((zh&&c.cn?c.cn:c.def||c.cn)+'\n'+c.patterns)}">
    <span class="box">${icon('check',14)}</span><span class="choiceText">${h(c.name)}${zh&&c.zh?`<small>${h(c.zh)}</small>`:''}</span>${i<8&&!review?`<kbd>${i+1}</kbd>`:''}</button>`).join('')
  function codingPanel(){
    const m=row()
    const starred=m.findings.some(star)
    const starHint=!m.labels.length?t('先勾选草图行为','Select a behaviour first'):starred?t('取消本窗星标','Remove star'):t('将已勾选的行为标为典型实例','Star selected behaviours')
    $('#panel').innerHTML=`<div class="labelrow"><strong>${t('草图行为','Sketching behaviours')}</strong><small>${t('可多选','Select all that apply')}</small></div>
      <div class="choices">${buttons(m.labels)}</div>
      <div class="states">
        <button data-state="none" aria-pressed="${m.state==='none'}">${states.none} <kbd>9</kbd></button>
        <button data-state="target" aria-pressed="${isTarget(m)}">${states.coded} <kbd>0</kbd></button>
      </div>
      ${['gap','uncertain'].includes(m.state)?`<small>${t('原记录','Previous status')} · ${states[m.state]}</small>`:''}
      <div class="divider"></div><div class="labelrow">
      <strong>${t('新 Behaviour 和新 Pattern','New Behaviour & Pattern')}</strong>
      <button class="starTag" id="example" title="${starHint}" aria-pressed="${starred}" ${!m.labels.length?'disabled':''}>${icon('star',16)}${kinds.example}</button></div>
      <div class="row findings">${['pattern','behaviour'].map((k,i)=>`<button id="${k}">${icon(i?'flag':'branch',16)}${kinds[k]} <kbd>${i?'B':'P'}</kbd></button>`).join('')}</div>
      <div id="recorded">${m.findings.map((f,j)=>star(f)?'':`<div class="finding"><button data-at="${f.at}" class="ghost blue">${fmt(f.at,true)}</button><button data-edit="${j}" class="editfinding"><b>${kinds[f.kind]}${f.link?' · '+h(name(f.link)):''}</b> ${h(f.text)}</button></div>`).join('')}</div>
      <textarea id="note" rows="2" maxlength="5000" placeholder="${t('备注（可选）','Notes (optional)')}">${h(m.note)}</textarea>`
    $$('.choice').forEach(b=>b.onclick=()=>toggleCode(b.dataset.code))
    $$('[data-state]').forEach(b=>b.onclick=()=>state(b.dataset.state))
    $('#example').onclick=toggleStar
    for(const k of ['pattern','behaviour'])$('#'+k).onclick=()=>finding(k)
    $$('[data-edit]').forEach(b=>b.onclick=()=>finding(m.findings[+b.dataset.edit].kind,+b.dataset.edit))
    bindAnchors()
    $('#note').onfocus=()=>player.pause()
    $('#note').oninput=e=>{m.note=e.target.value;changed(false)}
    footer()
  }
  function footer(){
    $('#bottom').innerHTML=`<button id="confirm" class="primary big">${row().done?icon('check')+t('已完成 · 继续','Done · Continue'):t('确认并继续','Confirm & next')} <kbd>↵</kbd></button>`
    $('#confirm').onclick=finish
  }
  // A single window tag stays linked to all selected codes. Preserve older written examples.
  function setStar(m,at){
    m.findings=m.findings.filter(f=>!star(f))
    if(at!=null){
      for(const link of m.labels)m.findings.push({kind:'example',link,at,text:''})
    }
  }
  function evidenceTime(){
    return Math.max(from(idx),Math.min(to(idx)-1,focusTime))
  }
  function toggleStar(){
    const m=row()
    if(!m.labels.length)return
    setStar(m,m.findings.some(star)?null:evidenceTime())
    changed()
  }
  function changed(redraw=true){
    const m=row()
    const example=m.findings.find(star)
    if(redraw&&example)setStar(m,example.at)
    m.done=false
    markDirty()
    if(redraw)codingPanel()
    else footer()
    tiles()
  }
  function toggleCode(id){
    if(continuous)player.pause()
    const m=row()
    if(m.labels.includes(id)){
      if(m.findings.some(f=>!star(f)&&f.link===id))return toast(t('请先修改或删除关联的发现。','Edit or remove linked findings first.'))
      m.labels=m.labels.filter(x=>x!==id)
    }else m.labels.push(id)
    m.state='coded'
    changed()
  }
  function state(k){
    if(continuous)player.pause()
    const m=row()
    if(k==='none'){
      if(m.findings.some(f=>!star(f)))return toast(t('请先处理已记录的发现。','Remove findings first.'))
      if(m.labels.length&&!confirm(t('这会清除本窗勾选和星标，继续？','Clear selections and star?')))return
      m.labels=[]
      setStar(m,null)
    }else if(m.labels.length||m.findings.length){
      if(m.state==='coded')return
      k='coded'
    }
    m.state=m.state===k?'coded':k;changed()
  }
  function finish(){
    const m=row()
    if(m.state==='coded'&&!m.labels.length&&!m.findings.length)return toast(t('请勾选行为，或选择「无」或「目标行为」。','Select a behaviour, None or Target behaviour.'))
    m.done=true;markDirty();flush();tiles()
    const next=indices.find(i=>i>idx&&!data[i]?.done)??indices.find(i=>!data[i]?.done)
    if(next===undefined){player.pause();footer();toast(t('所有窗口已完成，可导出标注。','All windows complete. Ready to export.'));return}
    if(!visible.includes(next)){filter='all';$('#windowsFilter').value=filter}
    jump(next)
  }
  function bindAnchors(){
    $$('[data-at]').forEach(b=>b.onclick=()=>{jump(idx,+b.dataset.at)})
  }
  function finding(kind,j=-1){
    player.pause()
    const m=row(), old=m.findings[j]
    const link=old?.link||(m.labels.length===1?m.labels[0]:'')
    const at=old?.at??evidenceTime()
    const linked=kind!=='behaviour'
    const heading=linked?kinds[kind]:'New Behaviour'
    const field=linked?t('可见证据','Visible evidence'):'Pattern Note'
    modal(heading,`<form id="findingForm"><div class="scroll">
      ${linked?`<label>${t('关联行为','Linked behaviour')}<select id="link" required><option value="">${t('选择行为','Select behaviour')}</option>${codes.map(c=>`<option value="${c.id}" ${c.id===link?'selected':''}>${h(longTitle(c))}</option>`).join('')}</select></label><div id="refs" class="sample"></div>`:''}
      <label>${field}<textarea id="evidence" required maxlength="2000" rows="4" placeholder="${t('例如，先画出新轮廓，再擦除原轮廓','e.g. Draw a new contour, then erase the original')}">${h(old?.text)}</textarea></label><span id="error"></span></div>
      <footer>${old?`<button type="button" class="ghost danger" id="remove">${icon('trash')}${t('删除','Remove')}</button>`:''}<button class="primary">${t('记录','Save')}</button></footer></form>`)
    if(linked){
      const show=()=>{const c=codes.find(c=>c.id===$('#link').value);$('#refs').hidden=!c;$('#refs').textContent=t('已有模式','Existing patterns')+'\n'+(c?.patterns||'—')}
      $('#link').onchange=show;show()
    }
    if(old)$('#remove').onclick=()=>{m.findings.splice(j,1);dialog.close();changed()}
    $('#findingForm').onsubmit=e=>{
      e.preventDefault()
      const f={kind,link:linked?$('#link').value:'',at,text:$('#evidence').value.trim()}
      if(!f.text)return error(t('请填写描述','Enter a description'))
      if(f.link&&!m.labels.includes(f.link))m.labels.push(f.link)
      m.state='coded'
      if(old)m.findings[j]=f
      else m.findings.push(f)
      dialog.close();changed()
    }
    if(!linked||link)$('#evidence').focus()
  }
  function original(r){
    const a=v.marks[r][idx]
    return `<article class="original"><div class="row"><b>Coder ${h(r)}</b><small>${states[a.state]}</small></div>
      <div class="tags">${a.labels.map(id=>`<span>${dot(codes.findIndex(c=>c.id===id))}${h(name(id))}</span>`).join('')}</div>
      ${a.findings.map(f=>`<div class="finding"><button data-at="${f.at}" class="ghost blue">${fmt(f.at,true)}</button><div><b>${star(f)?'★ ':''}${kinds[f.kind]}${f.link?' · '+h(name(f.link)):''}</b> ${h(f.text)}</div></div>`).join('')}
      ${a.note?`<p>${h(a.note)}</p>`:''}</article>`
  }
  function reviewPanel(){
    const a=v.marks[coders[0]][idx], d=v.decisions[idx], match=!discrepancy(idx)
    const labels=new Set(d?.labels??(match?a.labels:[]))
    $('#panel').innerHTML=`<div class="labelrow"><strong>${!paired?t('单人标注','Single coder'):match?t('行为选择一致','Selections match'):t('行为选择有分歧','Different selections')}</strong>${flagged(idx)?icon('flag'):''}</div>
      ${coders.map(original).join('')}
      <div class="divider"></div><div class="labelrow"><strong>${t('复核意见','Review decision')}</strong><small>${d?'v'+d.rev+' · '+h(d.by):''}</small></div>
      <div class="row"><select id="decision" aria-label="Decision">${options(outcomes,d?.outcome??'keep')}</select>
      <select id="finalState" aria-label="Joint state">${options(states,d?.state??(match?a.state:'coded'))}</select></div>
      <div id="jointLabels">${buttons([...labels],true)}</div>
      <textarea id="reason" maxlength="5000" rows="3" placeholder="${t('记录依据、候选定义或待讨论问题（必填）','Evidence, definition or question (required)')}">${h(d?.note)}</textarea>`
    bindAnchors()
    $('#reason').onfocus=()=>player.pause()
    const state=$('#finalState')
    function update(){
      decisionDirty=true
      $$('#jointLabels button').forEach(b=>b.setAttribute('aria-pressed',String(labels.has(b.dataset.code))))
    }
    $$('#jointLabels button').forEach(b=>b.onclick=()=>{
      const id=b.dataset.code
      if(labels.has(id))labels.delete(id)
      else{labels.add(id);if(state.value!=='uncertain')state.value='coded'}
      update()
    })
    state.onchange=()=>{if(['gap','none','target'].includes(state.value))labels.clear();update()}
    $('#decision').onchange=$('#reason').oninput=update
    $('#bottom').innerHTML=`<button class="primary big" id="saveDecision">${icon('check')}${t('保存复核意见','Save decision')}</button>`
    $('#saveDecision').onclick=async()=>{
      const note=$('#reason').value.trim(),outcome=$('#decision').value
      if(!note)return toast(t('请填写复核依据','Add a reason'))
      if(!labels.size&&state.value==='coded'&&!['behaviour','pending'].includes(outcome))return toast(t('请选择行为或调整状态','Select a behaviour or change the status'))
      const body={rev:d?.rev||0,state:state.value,labels:[...labels],outcome,note}
      busy=true;$('#panel').inert=true;$('#saveDecision').disabled=true
      try{
        v.decisions[idx]=await api(path+'/review/'+idx,body)
        decisionDirty=false
        draw();toast(t('复核意见已保存，两份原始记录不变','Decision saved. Both originals preserved.'))
      }catch(e){toast(e.message)}
      finally{busy=false;$('#panel').inert=false;$('#saveDecision').disabled=false;saveState()}
    }
  }
  $('#export').onclick=async()=>{
    player.pause()
    if(decisionDirty)return toast(t('请先保存复核意见','Save your review first'))
    if(!await flush())return
    try{
      const file=await api(path+'/export')
      const a=document.createElement('a')
      a.href=URL.createObjectURL(file);a.download='Sketchmark_'+v.id.slice(0,10)+'_'+(joint?'Review_':'')+role+'.zip';a.click()
      setTimeout(()=>URL.revokeObjectURL(a.href),30000)
    }catch(e){toast(e.message)}
  }
  function shortcuts(e){
    if(dialog.open||busy||e.target.matches('textarea,input:not([type=range]),select')||e.ctrlKey||e.altKey||e.metaKey)return
    if(e.key==='Enter'&&e.target.matches('button:focus-visible')&&e.target.id!=='confirm'&&!e.target.closest('.controls'))return
    const key=e.key.toLowerCase()
    const actions={' ':()=>play(),r:()=>play('replay'),c:()=>play('context'),arrowleft:()=>seekBy(-3000),arrowright:()=>seekBy(3000),
      '[':()=>move(-1),']':()=>move(1)}
    if(noMedia)for(const key of [' ','r','c','arrowleft','arrowright'])delete actions[key]
    if(!locked){
      Object.assign(actions,{p:()=>finding('pattern'),b:()=>finding('behaviour'),9:()=>state('none'),0:()=>state('target'),enter:finish})
      codes.slice(0,8).forEach((c,i)=>actions[i+1]=()=>toggleCode(c.id))
    }
    if(actions[key]){e.preventDefault();if(!e.repeat||key.startsWith('arrow'))actions[key]()}
  }
  document.addEventListener('keydown',shortcuts)
  draw()
  return async()=>{
    if(busy||!discard()||!await flush())return false
    alive=false;player.pause();cancelAnimationFrame(frame)
    document.removeEventListener('keydown',shortcuts)
    document.removeEventListener('visibilitychange',pauseHidden)
    window.removeEventListener('beforeunload',warn)
    player.onerror=null;player.onloadedmetadata=null
    player.removeAttribute('src');player.load()
    return true
  }
}
