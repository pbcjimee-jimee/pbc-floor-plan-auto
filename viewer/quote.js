function table(headers,body,cl='audit-table'){return '<table class="'+cl+'"><thead><tr>'+headers.map(h=>'<th scope="col">'+h+'</th>').join('')+'</tr></thead><tbody>'+body.map(row=>'<tr>'+row.map(t=>'<td>'+t+'</td>').join('')+'</tr>').join('')+'</tbody></table>'}
function detail(title,html,open=false){return '<details class="audit-item" '+(open?'open':'')+'><summary>'+title+'</summary><div class="audit-wrap">'+html+'</div></details>'}
function groupRows(rs,fn){const m=new Map();for(const r of rs){const k=fn(r);if(!m.has(k))m.set(k,[]);m.get(k).push(r)}return [...m]}
const namesOfFloor=l=>floors()[l];
function rate(c){const v=rateData[c];return v!=null&&v!==''&&Number.isFinite(Number(v))&&Number(v)>=0?Number(v):null}
const outnotes=()=>(meta.notes.levels||[]).map(L);
const noExt=()=>'<p>'+T('외부 도면 없음','No exterior drawings')+'</p>';
function priceSummary(){const a=areas(),relevant=parts.filter(c=>a[c]>.00001),priced=relevant.filter(c=>rate(c)!=null);const total=priced.reduce((s,c)=>s+a[c]*rate(c),0);
 $('quoteAside').innerHTML='<b>'+T('입력 단가 기준 소계','Subtotal at entered rates')+'</b><strong>'+(priced.length?money(total):'—')+'</strong><span>'+floorText()+' · '+num(Object.values(a).reduce((x,y)=>x+y,0))+' m²</span><p>'+T('단가 입력 ','Rates entered for ')+priced.length+' / '+relevant.length+T('개 항목 · AUD, GST 별도',' items · AUD, excluding GST')+'</p>';
}
function quote(){
 $('quoteTitle').textContent=T('도장 견적서','Painting takeoff');
 $('rateHint').textContent=T('완성 도장 단가(AUD/m²)를 입력하세요. 이 기기에 저장되며, 공란 항목은 소계에서 빠집니다.','Enter all-coats rates in AUD/m². Rates are saved on this device. Blank rates are omitted from the subtotal.');
 $('csv').innerHTML=ic('down',16)+T('CSV 저장','Export CSV');$('csv').onclick=exportCSV;
 const a=areas(),cat=catNames();
 $('quoteTable').innerHTML=table([T('도장 항목','Finish'),T('순면적 m²','Net m²'),T('단가 $/m²','Rate $/m²'),T('금액 AUD','Total AUD')],parts.map(c=>['<i class="sw" style="background:'+colors[c]+'"></i>'+cat[c],num(a[c]),'<input type="number" min="0" max="1000000" step="any" inputmode="decimal" data-key="'+c+'" aria-label="'+cat[c]+' '+T('단가','rate')+'" placeholder="—" value="'+(rate(c)??'')+'">','<span id="amount-'+c+'">'+(rate(c)!=null?money(a[c]*rate(c)):'—')+'</span>']),'price');
 $('quoteTable').querySelectorAll('input').forEach(el=>el.addEventListener('input',()=>{const c=el.dataset.key;rateData[c]=el.validity.valid&&el.value!==''?el.value:null;safeSet(storeKey('rates.v1'),JSON.stringify(rateData));$('amount-'+c).textContent=rate(c)!=null?money(a[c]*rate(c)):'—';priceSummary()}));priceSummary();
 const rs=rows(),fl=level<0?meta.levels.map((_,i)=>i):[level];let audit='<h2 class="audit-head">'+T('물량 산출 근거','Measurement breakdown')+'</h2>';
 const exts=fl.map(l=>{const subset=rs.filter(r=>r.l===l);let rr=[];
 if(subset.some(r=>r.c==='clad')){for(const d of ['S','N','W','E']){const g=subset.filter(r=>r.c==='clad'&&r.a===d);rr.push([dirNames()[d]+' · '+cat.clad,num(sum(g,'g')),num(sum(g,'d')),num(sum(g))])}}
 else rr.push([cat.render+' · '+T('도장 제외','excluded'),'—','—','0.0']);
 const es=subset.filter(r=>r.c==='eaves');for(const [id,g] of groupRows(es,r=>r.o))rr.push([objName(id),num(sum(g)),'—',num(sum(g))]);
 if(!es.length&&has.roof)rr.push([cat.eaves,'—','—','0.0']);
 return '<h3>'+namesOfFloor(l)+'</h3>'+(outnotes()[l]?'<p>'+outnotes()[l]+'</p>':'')+table([T('외부 항목','Exterior item'),T('총면적 m²','Gross m²'),T('개구부 m²','Openings m²'),T('도장 m²','Paint m²')],rr)}).join('');
 audit+=detail(T('층별 외부 도장 · 4면 입면','Exterior by floor & elevation'),has.exterior?exts:noExt(),true);
 const roomData=[];for(const l of fl){for(const id of Object.keys(M.levels[l])){const rr=rs.filter(r=>r.l===l&&r.o===id),wall=rr.filter(r=>r.c==='walls');roomData.push([namesOfFloor(l)+' · '+objName(id),M.levels[l][id].toFixed(2),num(sum(wall,'g')),num(sum(wall,'d')),num(sum(wall)),num(sum(rr.filter(r=>r.c==='ceil')))])}}
 audit+=detail(T('실별 벽 · 천장 · 바닥 레벨','Walls, ceilings & floor levels by room'),table([T('공간','Space'),'RL m',T('벽 총면적','Gross wall'),T('개구부','Openings'),T('도장 벽 m²','Net wall m²'),T('천장 m²','Ceiling m²')],roomData));
 const leaves=new Set(M.rows.filter(r=>r.c==='doors').map(r=>r.o)),ops=Object.entries(M.opens).filter(([id,v])=>level<0||v[0]===level).sort((a,b)=>a[0].localeCompare(b[0],undefined,{numeric:true}));
 audit+=detail(T('창호 · 도어 스케줄','Window & door register')+sh(meta.sheets.schedule),table([T('번호','ID'),T('층','Floor'),T('폭 m','Width m'),T('높이 m','Height m'),T('창대 m','Sill m'),T('문짝 도장 m²','Door paint m²')],ops.map(([id,v])=>[id+(meta.scaledOpenings.includes(id)?' *':''),floors()[v[0]],v[1].toFixed(2),v[2].toFixed(2),v[3].toFixed(2),leaves.has(id)?(v[1]*v[2]*2).toFixed(3):'—'])));
 audit+=detail(T('벽 구간별 길이 · 높이 · 공제','Wall lengths, heights & deductions'),'<p>'+T('경사벽 높이는 양 끝의 평균입니다. 동일한 실의 여러 줄은 서로 다른 벽면 구간입니다.','Raked wall heights are averaged between ends. Repeated room names are separate wall-face segments.')+'</p>'+table([T('면','Face'),T('길이 × 평균 높이','Length × mean height'),T('총면적','Gross m²'),T('공제','Deduct m²'),T('순면적','Net m²')],rs.filter(r=>['clad','walls'].includes(r.c)).map(r=>[floors()[r.l]+' · '+objName(r.o),r.dim,num(r.g),num(r.d),num(r.n)])));
 const basis=(meta.notes.basis||[]).map(L).filter(Boolean);
 if(basis.length)audit+=detail(T('도면 근거 및 현장 확인 항목','Drawing basis & site checks'),basis.map(p=>'<p>'+p+'</p>').join(''));
 $('audit').innerHTML=audit
}
function exportCSV(){const cat=catNames(),rr=rows(),a=areas();let records=[[T('항목','Item'),T('층','Floor'),T('공간/입면','Room/elevation'),T('길이 × 높이','Length × height'),T('총면적 m²','Gross m²'),T('개구부 공제 m²','Deduction m²'),T('도장 순면적 m²','Net paint m²'),'AUD/m²','AUD',T('도면','Drawing')]];
 for(const r of rr){const included=parts.includes(r.c),unit=included?rate(r.c):null;records.push([cat[r.c],floors()[r.l],objName(r.o),r.dim,r.g.toFixed(4),r.d.toFixed(4),included?r.n.toFixed(4):0,unit??'',unit==null?'':(unit*r.n).toFixed(4),r.ref])}
 records.push([T('입력 단가 소계 (GST 별도)','Priced subtotal (ex GST)'),floorText(),'','','','',Object.values(a).reduce((x,y)=>x+y,0).toFixed(4),'',parts.some(c=>a[c]>0&&rate(c)!=null)?parts.reduce((s,c)=>s+a[c]*(rate(c)??0),0).toFixed(2):'',meta.issue]);
 const txt='\uFEFF'+records.map(r=>r.map(s=>'"'+String(s).replaceAll('"','""')+'"').join(',')).join('\r\n');
 const u=URL.createObjectURL(new Blob([txt],{type:'text/csv;charset=utf-8'}));const link=document.createElement('a');link.href=u;link.download=(meta.title.replace(/[^\p{L}\p{N}]+/gu,'-').replace(/^-|-$/g,'')||meta.id)+'-paint-takeoff-'+(level<0?'all':'L'+level)+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(u),3000)}
async function share(){
 const publicSite='__FPA_PUBLIC_ORIGIN__';
 if(location.protocol==='file:'&&!publicSite){toast(T('이 오프라인 뷰어는 index.html 파일을 보내 공유할 수 있습니다.','Share this offline viewer by sending its index.html file.'));return}
 const u=new URL(location.protocol==='file:'?publicSite:location.origin+location.pathname);
 const q=u.searchParams;q.set('lang',en?'en':'ko');q.set('mode',mode);if(level>=0)q.set('floor',level);if(dir)q.set('side',dir);if(heat)q.set('paint','1');if(tab==='quote')q.set('tab','quote');if(renderer)q.set('cam',[...camera.position.toArray(),...orbit.target.toArray(),camera.zoom].map(v=>v.toFixed(3)).join(','));
 try{if(navigator.share&&navigator.maxTouchPoints){await navigator.share({title:meta.title+' · Surface Ledger',url:u.href});return}
 await navigator.clipboard.writeText(u.href);toast(T('현재 뷰의 공유 링크를 복사했습니다.','Current view link copied.'))}catch(err){if(err.name!=='AbortError')window.prompt(T('공유 링크를 복사하세요.','Copy this view link.'),u.href)}
}
update();drawScene();if(tab==='quote'){changeTab('quote')}

