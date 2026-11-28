// 견적서 탭(단가·소계·산출 근거·CSV·뷰 공유)과 작업 6의 수정 기능(제외·옵션 항목·횟수·도포율·문짝 방식).
// app.js의 mount 안 "@include quote.js" 자리에 들어가 mount의 변수를 함께 쓴다.
// 합계는 모두 app.js의 rows()·areas()·qty()에서 나온다(제외 키와 켜진 옵션 항목을 반영). 산출 근거 표는 ledger()로 모든 줄을 보이고
// 제외한 줄은 "제외" 글자와 흐린 글자로 표시하되 합계에는 넣지 않는다. 같은 규칙: lib/houses/ledger.ts.
// 표의 칸은 글자로 보고 이스케이프한다. raw=true(견적표: 색 견본·입력칸)일 때만 칸을 HTML 그대로 넣는다.
function table(headers,body,cl='audit-table',raw=false){return '<table class="'+cl+'"><thead><tr>'+headers.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+body.map(row=>'<tr>'+row.map(t=>'<td>'+(raw?t:esc(t))+'</td>').join('')+'</tr>').join('')+'</tbody></table>'}
// 칸이 이미 HTML(이스케이프 끝남)인 표. body: [{c:[칸...], x:제외 줄}], foot: [첫 칸 글자, 나머지 HTML...]
function htable(headers,body,foot,cl='audit-table'){return '<table class="'+cl+'"><thead><tr>'+headers.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+body.map(r=>'<tr'+(r.x?' class="is-ex"':'')+'>'+r.c.map(t=>'<td>'+t+'</td>').join('')+'</tr>').join('')+'</tbody>'+(foot?'<tfoot><tr><th scope="row">'+esc(foot[0])+'</th>'+foot.slice(1).map(t=>'<td>'+t+'</td>').join('')+'</tr></tfoot>':'')+'</table>'}
// 펼친 산출 근거 구역은 다시 그려도 펼친 채로 둔다.
const openDetails={};
function detail(title,html,open=false,key=''){const o=key&&key in openDetails?openDetails[key]:open;return '<details class="audit-item"'+(key?' data-dk="'+key+'"':'')+(o?' open':'')+'><summary'+(key?' data-fk="d-'+key+'"':'')+'>'+esc(title)+'</summary><div class="audit-wrap">'+html+'</div></details>'}
function groupRows(rs,fn){const m=new Map();for(const r of rs){const k=fn(r);if(!m.has(k))m.set(k,[]);m.get(k).push(r)}return [...m]}
const namesOfFloor=l=>floors()[l];
function rate(c){const v=rateData[c];return v!=null&&v!==''&&Number.isFinite(Number(v))&&Number(v)>=0?Number(v):null}
const outnotes=()=>(meta.notes.levels||[]).map(L);
const noExt=()=>'<p>'+T('외부 도면 없음','No exterior drawings')+'</p>';
const total=a=>Object.values(a).reduce((x,y)=>x+y,0);
const totalLitres=a=>parts.reduce((s,c)=>s+a[c]*coatsOf(c)/spread(),0);
// 입력 단가 소계. 단가가 있고 수량이 있는 분류만 더하고, 하나도 없으면 null.
function subtotal(a=areas()){let s=0,p=false;for(const c of parts){const r=rate(c);if(r==null)continue;const q=qty(c,a);if(q<=.00001)continue;p=true;s+=q*r}return p?s:null}
const countText=n=>T(n+'개',n+' ea');
const qtyHtml=(c,a)=>c==='doors'&&countMode()?esc(countText(qty(c,a)))+'<small class="sub-m2"> · '+num(a[c])+' m²</small>':num(a[c]);
const exTag=whole=>'<span class="tag-ex">'+(whole?T('제외 · 분류 전체','Excluded · whole finish'):T('제외','Excluded'))+'</span>';
const manualTag=(s=T('수동 입력','Manual entry'))=>'<span class="tag-manual">'+esc(s)+'</span>';
// 제외 체크. keys는 그 줄들의 제외 키. 모두 포함일 때만 체크된 상태다. 분류 전체가 제외면(그 분류 줄의 체크만) 끈다.
function incBox(keys,label,inner,catOff=false){const on=keys.every(k=>!excl.has(k));return '<label class="inc"><input type="checkbox" data-keys="'+esc(JSON.stringify(keys))+'" data-fk="x-'+esc(keys.join(','))+'" aria-label="'+esc(label)+'"'+(on&&!catOff?' checked':'')+(catOff?' disabled':'')+'>'+inner+'</label>'}
function priceSummary(){const a=areas(),lit=ledgerMode?'<span>'+T('페인트 약 ','Paint approx. ')+num(totalLitres(a))+' L</span>':'';
 if(!showPrices){$('quoteAside').innerHTML='<b>'+T('도장 순면적 합계','Total net paint area')+'</b><strong>'+num(total(a))+' m²</strong><span>'+esc(floorText())+'</span>'+lit;return}
 const relevant=parts.filter(c=>qty(c,a)>.00001),priced=relevant.filter(c=>rate(c)!=null),s=subtotal(a);
 $('quoteAside').innerHTML='<b>'+T('입력 단가 기준 소계','Subtotal at entered rates')+'</b><strong>'+(s!=null?money(s):'—')+'</strong><span>'+esc(floorText())+' · '+num(total(a))+' m²</span>'+lit+'<p>'+T('단가 입력 ','Rates entered for ')+priced.length+' / '+relevant.length+T('개 항목 · AUD, GST 별도',' items · AUD, excluding GST')+'</p>';
}
// 입력 중(단가·횟수·도포율·옵션 면적)에는 표를 다시 그리지 않고 숫자만 바꾼다(입력칸과 커서를 그대로 두기 위해).
function refreshNumbers(){const a=areas();
 for(const c of parts){const q=$('qty-'+c);if(q)q.innerHTML=qtyHtml(c,a);const li=$('lit-'+c);if(li)li.textContent=num(a[c]*coatsOf(c)/spread());const am=$('amount-'+c);if(am)am.textContent=rate(c)!=null?money(qty(c,a)*rate(c)):'—'}
 const fa=$('q-area');if(fa)fa.textContent=num(total(a));const fl=$('q-lit');if(fl)fl.textContent=num(totalLitres(a));const fs=$('q-amt');if(fs){const s=subtotal(a);fs.textContent=s!=null?money(s):'—'}
 priceSummary();optSum()}
function quote(){
 $('quoteTitle').textContent=T('도장 견적서','Painting takeoff');
 $('quoteView').classList.toggle('ledger-edit',canEdit);
 $('rateHint').textContent=(!showPrices?T('개구부를 공제한 도장 순면적입니다.','Net paintable areas after opening deductions.'):!editable?T('입력된 완성 도장 단가(AUD/m²) 기준입니다. 공란 항목은 소계에서 빠집니다.','Priced at the entered all-coats rates in AUD/m². Blank rates are omitted from the subtotal.'):persist?T('완성 도장 단가(AUD/m²)를 입력하세요. 이 기기에 저장되며, 공란 항목은 소계에서 빠집니다.','Enter all-coats rates in AUD/m². Rates are saved on this device. Blank rates are omitted from the subtotal.'):T('완성 도장 단가(AUD/m²)를 입력하세요. 공란 항목은 소계에서 빠집니다.','Enter all-coats rates in AUD/m². Blank rates are omitted from the subtotal.'))
  +(canEdit?T(' 체크를 끄면 그 항목이 모든 합계에서 빠집니다.',' Untick a line to leave it out of every total.'):'');
 $('csv').innerHTML=ic('down',16)+T('CSV 저장','Export CSV');$('csv').onclick=exportCSV;
 const a=areas(),cat=catNames(),cm=countMode();
 // showPrices:false면 단가·금액 열을 그리지 않는다. editable:false면 단가를 읽기 전용 글자로 그린다.
 const rateCell=c=>{const each=c==='doors'&&cm;return (editable?'<input type="number" min="0" max="1000000" step="any" inputmode="decimal" data-key="'+c+'" data-fk="rate-'+c+'" aria-label="'+cat[c]+' '+(each?T('개당 단가 AUD','rate per leaf AUD'):T('단가','rate'))+'" placeholder="—" value="'+(rate(c)??'')+'">':'<span class="rate-ro">'+(rate(c)!=null?Intl.NumberFormat('en-AU',{maximumFractionDigits:2}).format(rate(c)):'—')+'</span>')+(each?'<small class="unit-each">'+T('/개','/ea')+'</small>':'')};
 if(!ledgerMode){
  $('quoteTable').innerHTML=table([T('도장 항목','Finish'),T('순면적 m²','Net m²'),...(showPrices?[T('단가 $/m²','Rate $/m²'),T('금액 AUD','Total AUD')]:[])],parts.map(c=>['<i class="sw" style="background:'+colors[c]+'"></i>'+cat[c],num(a[c]),...(showPrices?[rateCell(c),'<span id="amount-'+c+'">'+(rate(c)!=null?money(a[c]*rate(c)):'—')+'</span>']:[])]),'price',true);
 }else{
  const coatsCell=c=>canEdit?'<input class="coats" type="number" min="1" max="10" step="1" inputmode="numeric" data-coats="'+c+'" data-fk="coats-'+c+'" aria-label="'+cat[c]+' '+T('도장 횟수','coats')+'" value="'+coatsOf(c)+'">':T(coatsOf(c)+'회',coatsOf(c)+' coats');
  const body=parts.map(c=>{const whole=excl.has('*|*|'+c),manual=rows().some(r=>r.item&&r.c===c);
   let name='<i class="sw" style="background:'+colors[c]+'"></i>'+esc(cat[c]);
   if(canEdit)name=incBox(['*|*|'+c],cat[c]+' · '+T('견적에 포함(모든 층)','include in takeoff (all floors)'),name);
   if(whole)name+=exTag(false);if(manual)name+=manualTag(T('수동 입력 포함','Incl. manual entry'));
   return {x:whole,c:[name,'<span id="qty-'+c+'">'+qtyHtml(c,a)+'</span>',coatsCell(c),'<span id="lit-'+c+'">'+num(a[c]*coatsOf(c)/spread())+'</span>',...(showPrices?[rateCell(c),'<span id="amount-'+c+'">'+(rate(c)!=null?money(qty(c,a)*rate(c)):'—')+'</span>']:[])]}});
  const s=subtotal(a);
  let html='<div class="scroll-x">'+htable([T('도장 항목','Finish'),T('순면적 m²','Net m²'),T('횟수','Coats'),T('페인트 양 L','Paint L'),...(showPrices?[T('단가 $/m²','Rate $/m²'),T('금액 AUD','Total AUD')]:[])],body,[T('합계','Total'),'<span id="q-area">'+num(total(a))+'</span>','','<span id="q-lit">'+num(totalLitres(a))+'</span>',...(showPrices?['','<span id="q-amt">'+(s!=null?money(s):'—')+'</span>']:[])],'price')+'</div>';
  const sp=spread();
  html+='<div class="quote-opts">'+(canEdit?'<label class="opt-field">'+T('도포율','Spread rate')+' <input type="number" min="1" max="100" step="any" inputmode="decimal" data-spread="1" data-fk="spread" aria-label="'+T('도포율 m²/L (1회 기준)','Spread rate m²/L per coat')+'" value="'+sp+'"> <span>m²/L · '+T('1회','per coat')+'</span></label>':'<span>'+T('도포율 ','Spread rate ')+sp+' m²/L · '+T('1회','per coat')+'</span>')
   +(canEdit?'<div class="opt-field" role="radiogroup" aria-labelledby="doorModeLabel"><span id="doorModeLabel">'+T('문짝 산정','Doors priced by')+'</span>'+[['area',T('양면 면적 × m² 단가','Both-face area × rate/m²')],['count',T('문짝 수 × 개당 단가','Leaf count × rate per leaf')]].map(([v,t])=>'<label class="inc"><input type="radio" name="doorMode-'+esc(meta.id)+'" data-door-mode="'+v+'" data-fk="dm-'+v+'" value="'+v+'"'+((estimate.doorMode==='count')===(v==='count')?' checked':'')+'>'+t+'</label>').join('')+'</div>'
     :'<span>'+T('문짝 산정: ','Doors priced by: ')+(cm?T('문짝 수 × 개당 단가','leaf count × rate per leaf'):T('양면 면적 × m² 단가','both-face area × rate/m²'))+'</span>')
   +'<span class="caption">'+T('페인트 양 = 면적 × 횟수 ÷ 도포율','Paint = area × coats ÷ spread rate')+'</span></div><p id="quoteMsg" class="caption" role="status"></p>';
  $('quoteTable').innerHTML=html;
 }
 $('quoteTable').querySelectorAll('input[data-key]').forEach(el=>el.addEventListener('input',()=>{const c=el.dataset.key;rateData[c]=el.validity.valid&&el.value!==''?el.value:null;safeSet(storeKey('rates.v1'),JSON.stringify(rateData));if(ledgerMode)refreshNumbers();else{$('amount-'+c).textContent=rate(c)!=null?money(a[c]*rate(c)):'—';priceSummary()}estimateChanged()}));priceSummary();
 optItems();
 // 지금 펼쳐진 상태를 먼저 읽어 둔다(toggle 이벤트가 오기 전에 다시 그려도 펼친 채로).
 $('audit').querySelectorAll('details[data-dk]').forEach(d=>{openDetails[d.dataset.dk]=d.open});
 const ls=ledger(),fl=level<0?meta.levels.map((_,i)=>i):[level];let audit='<h2 class="audit-head">'+T('물량 산출 근거','Measurement breakdown')+'</h2>';
 // 외부: 방위별 클래딩과 대상별 이브스. 줄마다 포함 체크(ledgerMode·editable).
 const extRow=(label,g,l,eaves=false)=>{const ex=g.length>0&&g.every(isEx),whole=g.length>0&&excl.has('*|*|'+g[0].c),keys=[...new Set(g.map(exKey))];
  let first=esc(label);if(canEdit&&g.length)first=incBox(keys,floors()[l]+' · '+label+' · '+T('견적에 포함','include in takeoff'),first,whole);if(ledgerMode&&ex)first+=exTag(whole);
  const v=x=>ledgerMode&&ex?'<span class="x-num">'+x+'</span>':x;
  return {x:ledgerMode&&ex,c:[first,v(num(sum(g,eaves?'n':'g'))),eaves?'—':v(num(sum(g,'d'))),v(num(sum(g)))]}};
 const exts=fl.map(l=>{const subset=ls.filter(r=>r.l===l&&!r.item);let rr=[];
 if(subset.some(r=>r.c==='clad')){for(const d of ['S','N','W','E']){const g=subset.filter(r=>r.c==='clad'&&r.a===d);rr.push(extRow(dirNames()[d]+' · '+cat.clad,g,l))}}
 else rr.push({c:[esc(cat.render+' · '+T('도장 제외','excluded')),'—','—','0.0']});
 const es=subset.filter(r=>r.c==='eaves');for(const [id,g] of groupRows(es,r=>r.o))rr.push(extRow(objName(id),g,l,true));
 if(!es.length&&has.roof)rr.push({c:[esc(cat.eaves),'—','—','0.0']});
 const inc=subset.filter(r=>(r.c==='clad'||r.c==='eaves')&&!isEx(r));
 return '<h3>'+esc(namesOfFloor(l))+'</h3>'+(outnotes()[l]?'<p>'+esc(outnotes()[l])+'</p>':'')+htable([T('외부 항목','Exterior item'),T('총면적 m²','Gross m²'),T('개구부 m²','Openings m²'),T('도장 m²','Paint m²')],rr,ledgerMode?[T('포함 합계','Included total'),'','',num(sum(inc))]:null)}).join('');
 audit+=detail(T('층별 외부 도장 · 4면 입면','Exterior by floor & elevation'),has.exterior?exts:noExt(),true,'ext');
 // 실별: 벽과 천장을 따로 포함/제외한다.
 const roomCell=(rr,keyLabel,whole)=>{const v=num(sum(rr));if(!rr.length||!ledgerMode)return v;const ex=rr.every(isEx),keys=[...new Set(rr.map(exKey))];
  const inner=ex?'<span class="x-num">'+v+'</span>':v;return (canEdit?incBox(keys,keyLabel,inner,whole):inner)+(ex?exTag(whole):'')};
 const roomData=[];let incWall=0,incCeil=0;for(const l of fl){for(const id of Object.keys(M.levels[l])){const rr=ls.filter(r=>r.l===l&&r.o===id&&!r.item),wall=rr.filter(r=>r.c==='walls'),ceil=rr.filter(r=>r.c==='ceil'),nm=namesOfFloor(l)+' · '+objName(id);
  incWall+=sum(wall.filter(r=>!isEx(r)));incCeil+=sum(ceil.filter(r=>!isEx(r)));
  roomData.push({c:[esc(nm),M.levels[l][id].toFixed(2),num(sum(wall,'g')),num(sum(wall,'d')),roomCell(wall,nm+' · '+T('벽 도장 포함','walls, include in takeoff'),excl.has('*|*|walls')),roomCell(ceil,nm+' · '+T('천장 도장 포함','ceiling, include in takeoff'),excl.has('*|*|ceil'))]})}}
 audit+=detail(T('실별 벽 · 천장 · 바닥 레벨','Walls, ceilings & floor levels by room'),htable([T('공간','Space'),'RL m',T('벽 총면적','Gross wall'),T('개구부','Openings'),T('도장 벽 m²','Net wall m²'),T('천장 m²','Ceiling m²')],roomData,ledgerMode?[T('포함 합계','Included total'),'','','',num(incWall),num(incCeil)]:null),false,'rooms');
 const doorRows=M.rows.filter(r=>r.c==='doors'),leaves=new Set(doorRows.map(r=>r.o)),ops=Object.entries(M.opens).filter(([id,v])=>level<0||v[0]===level).sort((a,b)=>a[0].localeCompare(b[0],undefined,{numeric:true}));
 const doorOff=id=>ledgerMode&&doorRows.filter(r=>r.o===id).every(isEx);
 audit+=detail(T('창호 · 도어 스케줄','Window & door register')+sh(meta.sheets.schedule),htable([T('번호','ID'),T('층','Floor'),T('폭 m','Width m'),T('높이 m','Height m'),T('창대 m','Sill m'),T('문짝 도장 m²','Door paint m²')],ops.map(([id,v])=>{const off=leaves.has(id)&&doorOff(id);return {x:off,c:[esc(id+(meta.scaledOpenings.includes(id)?' *':'')),esc(floors()[v[0]]),v[1].toFixed(2),v[2].toFixed(2),v[3].toFixed(2),leaves.has(id)?(off?'<span class="x-num">'+(v[1]*v[2]*2).toFixed(3)+'</span>'+exTag(false):(v[1]*v[2]*2).toFixed(3)):'—']}})),false,'reg');
 audit+=detail(T('벽 구간별 길이 · 높이 · 공제','Wall lengths, heights & deductions'),'<p>'+T('경사벽 높이는 양 끝의 평균입니다. 동일한 실의 여러 줄은 서로 다른 벽면 구간입니다.','Raked wall heights are averaged between ends. Repeated room names are separate wall-face segments.')+'</p>'+htable([T('면','Face'),T('길이 × 평균 높이','Length × mean height'),T('총면적','Gross m²'),T('공제','Deduct m²'),T('순면적','Net m²')],ls.filter(r=>['clad','walls'].includes(r.c)).map(r=>{const ex=ledgerMode&&isEx(r);return {x:ex,c:[esc(floors()[r.l]+' · '+rowName(r))+(r.item?manualTag():'')+(ex?exTag(excl.has('*|*|'+r.c)):''),esc(r.dim),num(r.g),num(r.d),ex?'<span class="x-num">'+num(r.n)+'</span>':num(r.n)]}})),false,'segs');
 const basis=(meta.notes.basis||[]).map(L).filter(Boolean);
 if(basis.length)audit+=detail(T('도면 근거 및 현장 확인 항목','Drawing basis & site checks'),basis.map(p=>'<p>'+esc(p)+'</p>').join(''),false,'basis');
 $('audit').innerHTML=audit;
 $('audit').querySelectorAll('details[data-dk]').forEach(d=>d.addEventListener('toggle',()=>{openDetails[d.dataset.dk]=d.open}))
}
// 옵션 항목(estimate.items): 생성기가 만들지 못하는 면을 사람이 면적과 함께 적은 줄. 켜진 항목만 합계에 더한다.
// editable이면 켜고 끄기·면적 고치기·더하기·지우기, 아니면 켜진 항목만 읽기 전용으로 보인다. 없으면 구역을 숨긴다.
let optDraft={name:'',cat:'eaves',level:String(Math.max(0,NL-1)),area:''};
function optSum(){const el=$('optSum');if(!el)return;const on=(estimate?.items||[]).filter(i=>i.on);el.textContent=T('켜진 항목 ','Items on: ')+on.length+T('개 · ',' · ')+num(on.reduce((s,i)=>s+i.area,0))+' m² · '+T('모든 층','all floors')}
function optItems(){const el=$('optItems');if(!el)return;const items=estimate?.items||[],show=ledgerMode&&(canEdit||items.some(i=>i.on));el.hidden=!show;if(!show){el.innerHTML='';return}
 const list=canEdit?items:items.filter(i=>i.on),cat=catNames();
 const body=list.map(i=>{const nm=esc(L(i.name)||i.id),fk=esc(i.id),cells=[];
  if(canEdit)cells.push('<label class="inc"><input type="checkbox" data-item-on="'+fk+'" data-fk="on-'+fk+'" aria-label="'+nm+' · '+T('견적에 포함','include in takeoff')+'"'+(i.on?' checked':'')+'></label>');
  cells.push(nm+manualTag()+(i.on?'':'<span class="tag-ex">'+T('꺼짐','Off')+'</span>'));
  cells.push(esc(cat[i.cat]||i.cat),esc(floors()[i.level]??String(i.level)));
  cells.push(canEdit?'<input type="number" min="0" max="100000" step="any" inputmode="decimal" data-item-area="'+fk+'" data-fk="area-'+fk+'" aria-label="'+nm+' · '+T('면적 m²','area m²')+'" value="'+i.area+'">':num(i.area));
  cells.push(esc(i.ref||'—'));
  if(canEdit)cells.push('<button type="button" class="secondary" data-item-del="'+fk+'" data-fk="del-'+fk+'" aria-label="'+nm+' · '+T('지우기','remove')+'">'+T('지우기','Remove')+'</button>');
  return {x:!i.on,c:cells}});
 const heads=[...(canEdit?[T('포함','Include')]:[]),T('항목','Item'),T('분류','Finish'),T('층','Floor'),T('면적 m²','Area m²'),T('근거','Basis'),...(canEdit?[T('지우기','Remove')]:[])];
 let html='<h3 id="optTitle">'+T('옵션 항목','Optional items')+'</h3><p class="caption">'+T('생성기가 아직 만들지 못하는 면을 사람이 면적과 함께 적은 줄입니다. 켜진 항목만 해당 분류·층의 합계에 더합니다.','Surfaces the generator cannot measure yet, entered by hand with their area. Only items that are on are added to their finish and floor.')+'</p>';
 html+=list.length?'<div class="scroll-x">'+htable(heads,body,null,'audit-table opt-table')+'</div>':'<p class="caption">'+T('옵션 항목이 없습니다.','No optional items yet.')+'</p>';
 html+='<p id="optSum" class="caption"></p>';
 if(canEdit){const d=optDraft;
  html+='<form class="opt-add" id="optForm" novalidate aria-labelledby="optAddTitle"><h4 id="optAddTitle">'+T('새 항목 더하기','Add an item')+'</h4>'
   +'<label>'+T('이름','Name')+'<input type="text" id="optName" data-fk="opt-name" maxlength="200" autocomplete="off" value="'+esc(d.name)+'"></label>'
   +'<label>'+T('분류','Finish')+'<select id="optCat" data-fk="opt-cat">'+['walls','ceil','doors','clad','eaves'].map(c=>'<option value="'+c+'"'+(d.cat===c?' selected':'')+'>'+esc(cat[c])+'</option>').join('')+'</select></label>'
   +'<label>'+T('층','Floor')+'<select id="optLevel" data-fk="opt-level">'+floors().map((f,i)=>'<option value="'+i+'"'+(d.level===String(i)?' selected':'')+'>'+esc(f)+'</option>').join('')+'</select></label>'
   +'<label>'+T('면적 m²','Area m²')+'<input type="number" id="optArea" data-fk="opt-area" min="0" max="100000" step="any" inputmode="decimal" value="'+esc(d.area)+'"></label>'
   +'<button type="submit" class="secondary" data-fk="opt-add">'+ic('plus',16)+T('더하기','Add')+'</button></form><p id="optMsg" class="caption" role="status"></p>'}
 el.innerHTML=html;optSum()}
// 수정 기능의 이벤트. #quoteView 하나에 걸어 두므로 표를 다시 그려도 그대로 동작한다.
const validNum=(el,lo,hi,int=false)=>{const v=Number(el.value),ok=el.value!==''&&Number.isFinite(v)&&v>=lo&&v<=hi&&(!int||Number.isInteger(v));if(ok)el.removeAttribute('aria-invalid');else el.setAttribute('aria-invalid','true');return ok?v:null};
function say(id,msg){const el=$(id);if(el)el.textContent=msg}
function onLedgerChange(e){const t=e.target;
 if(t.dataset.keys){const keys=JSON.parse(t.dataset.keys),set=new Set(estimate.exclude);for(const k of keys){if(t.checked)set.delete(k);else set.add(k)}editEstimate({exclude:[...set]});return}
 if(t.dataset.itemOn){editEstimate({items:estimate.items.map(i=>i.id===t.dataset.itemOn?{...i,on:t.checked}:i)});return}
 if(t.dataset.doorMode){if(t.checked)editEstimate({doorMode:t.dataset.doorMode==='count'?'count':'area'});return}
 if(t.dataset.itemArea||t.dataset.coats||t.dataset.spread)return;
 if(t.id==='optCat')optDraft.cat=t.value;if(t.id==='optLevel')optDraft.level=t.value}
function onLedgerInput(e){const t=e.target;
 if(t.dataset.coats){const v=validNum(t,1,10,true);if(v==null){say('quoteMsg',T('횟수는 1~10 사이의 정수로 적어 주세요.','Coats must be a whole number from 1 to 10.'));return}say('quoteMsg','');editEstimate({coats:{...estimate.coats,[t.dataset.coats]:v}},false);return}
 if(t.dataset.spread){const v=validNum(t,1,100);if(v==null){say('quoteMsg',T('도포율은 1~100 m²/L 사이로 적어 주세요.','Spread rate must be between 1 and 100 m²/L.'));return}say('quoteMsg','');editEstimate({spread:v},false);return}
 if(t.dataset.itemArea){const v=validNum(t,0,100000);if(v==null){say('optMsg',T('면적은 0~100,000 m² 사이의 숫자로 적어 주세요.','Area must be a number from 0 to 100,000 m².'));return}say('optMsg','');editEstimate({items:estimate.items.map(i=>i.id===t.dataset.itemArea?{...i,area:v}:i)},false);return}
 if(t.id==='optName')optDraft.name=t.value;if(t.id==='optArea')optDraft.area=t.value}
function onLedgerClick(e){const b=e.target.closest?.('[data-item-del]');if(!b)return;const id=b.dataset.itemDel,items=estimate.items,i=items.findIndex(x=>x.id===id);if(i<0)return;
 const next=items[i+1]||items[i-1],name=L(items[i].name)||id;editEstimate({items:items.filter(x=>x.id!==id)},true,next?'del-'+next.id:'opt-name');say('optMsg',T('"'+name+'" 항목을 지웠습니다.','Removed "'+name+'".'))}
function onLedgerSubmit(e){if(e.target.id!=='optForm')return;e.preventDefault();
 const name=$('optName').value.trim(),area=validNum($('optArea'),0,100000),lv=Number($('optLevel').value),c=$('optCat').value;
 if(!name){$('optName').setAttribute('aria-invalid','true');say('optMsg',T('이름을 적어 주세요.','Enter a name.'));$('optName').focus();return}
 $('optName').removeAttribute('aria-invalid');
 if(area==null){say('optMsg',T('면적은 0~100,000 m² 사이의 숫자로 적어 주세요.','Area must be a number from 0 to 100,000 m².'));$('optArea').focus();return}
 const id='opt-'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
 optDraft={...optDraft,name:'',area:''};
 editEstimate({items:[...estimate.items,{id,name:{ko:name,en:name},cat:['walls','ceil','doors','clad','eaves'].includes(c)?c:'eaves',level:Number.isInteger(lv)&&lv>=0&&lv<NL?lv:0,area,on:true}]},true,'opt-name');
 say('optMsg',T('"'+name+'" 항목을 더했습니다(켜짐).','Added "'+name+'" (on).'))}
// CSV 글자. showPrices:false면 단가·금액 열과 금액 소계를 뺀다. ledgerMode면 제외한 줄은 순면적 0과 "(제외)", 옵션 항목은 "수동 입력"으로 적는다.
function csvText(){const cat=catNames(),rr=ledgerMode?ledger():rows(),a=areas(),P=showPrices,cm=countMode(),seen=new Set();let records=[[T('항목','Item'),T('층','Floor'),T('공간/입면','Room/elevation'),T('길이 × 높이','Length × height'),T('총면적 m²','Gross m²'),T('개구부 공제 m²','Deduction m²'),T('도장 순면적 m²','Net paint m²'),...(P?[cm?T('AUD/m² (문: AUD/개)','AUD/m² (doors: AUD/ea)'):'AUD/m²','AUD']:[]),T('도면','Drawing')]];
 for(const r of rr){const ex=ledgerMode&&isEx(r),included=parts.includes(r.c)&&!ex,unit=included&&P?rate(r.c):null;
  // 문짝 개수 방식: 같은 문(층|대상)의 첫 줄에만 개당 단가를 한 번 매긴다.
  let q=r.n;if(r.c==='doors'&&cm){const k=r.l+'|'+r.o;q=seen.has(k)?0:1;seen.add(k)}
  records.push([(cat[r.c]||r.c)+(ex?' '+T('(제외)','(excluded)'):''),floors()[r.l],rowName(r)+(r.item?' · '+T('수동 입력','manual entry'):''),r.dim,r.g.toFixed(4),r.d.toFixed(4),included?r.n.toFixed(4):0,...(P?[unit??'',unit==null?'':(unit*q).toFixed(4)]:[]),r.ref])}
 const tot=total(a).toFixed(4),s=subtotal(a);
 records.push(P?[T('입력 단가 소계 (GST 별도)','Priced subtotal (ex GST)'),floorText(),'','','','',tot,'',s!=null?s.toFixed(2):'',meta.issue]:[T('도장 순면적 합계','Total net paint area'),floorText(),'','','','',tot,meta.issue]);
 return '﻿'+records.map(r=>r.map(s=>'"'+csvSafe(s).replaceAll('"','""')+'"').join(',')).join('\r\n')}
// 스프레드시트 수식 주입 막기: =, +, -, @(와 탭·CR)로 시작하는 글자 칸은 앞에 작은따옴표를 붙인다. 숫자 칸은 그대로.
function csvSafe(v){const s=String(v);return typeof v!=='number'&&!/^-?\d+(\.\d+)?$/.test(s)&&/^[=+\-@\t\r]/.test(s)?"'"+s:s}
function exportCSV(){const txt=csvText();
 const u=URL.createObjectURL(new Blob([txt],{type:'text/csv;charset=utf-8'}));const link=document.createElement('a');link.href=u;link.download=(meta.title.replace(/[^\p{L}\p{N}]+/gu,'-').replace(/^-|-$/g,'')||meta.id)+'-paint-takeoff-'+(level<0?'all':'L'+level)+'.csv';link.click();later(()=>URL.revokeObjectURL(u),3000)}
async function share(){
 if(opts.onShare){opts.onShare(getView());return}
 const publicSite='__FPA_PUBLIC_ORIGIN__';
 if(location.protocol==='file:'&&!publicSite){toast(T('이 오프라인 뷰어는 index.html 파일을 보내 공유할 수 있습니다.','Share this offline viewer by sending its index.html file.'));return}
 const u=new URL(location.protocol==='file:'?publicSite:location.origin+location.pathname);
 const q=u.searchParams;for(const [k,v] of Object.entries(getView()))q.set(k,v);
 try{if(navigator.share&&navigator.maxTouchPoints){await navigator.share({title:meta.title+' · Surface Ledger',url:u.href});return}
 await navigator.clipboard.writeText(u.href);toast(T('현재 뷰의 공유 링크를 복사했습니다.','Current view link copied.'))}catch(err){if(err.name!=='AbortError')window.prompt(T('공유 링크를 복사하세요.','Copy this view link.'),u.href)}
}
