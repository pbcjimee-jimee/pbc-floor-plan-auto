// 뷰어 본체. mount(root, model, opts)가 root에 화면을 그리고 { destroy, focus, getView, setEstimate, setView }를 돌려준다.
// 상태는 모두 mount 안에 있다(모듈 전역 상태 없음). 빌드할 때 아래 "@include quote.js" 자리에 quote.js가 들어간다(bundle.cjs).
// 표시 모델의 글자는 HTML로 넣기 전에 esc()로 이스케이프한다(textContent·setAttribute로 넣는 곳은 그대로). opts.chrome:false면 머리글·바닥글을 그리지 않는다.
// opts.estimate를 받았거나 editable:true를 직접 준 호스트(앱·공유 화면)는 "장부 모드"(ledgerMode)다. 도장 제외 키와 옵션 항목을 합계에 반영하고,
// editable이면 물량표 탭에서 고친다. 단가·금액·페인트 양·문짝 단가 방식은 Calculate 브랜치에 있다(5단계 작업 2).
// 약속: docs/superpowers/plans/2026-11-28-stage3-webapp-skeleton.md "뷰어(작업 4)".
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import TEMPLATE from './template.html';
import {fillTemplate,esc} from './template.mjs';
export function mount(root,M,opts={}){
// 페이지 전체에 영향을 주는 동작(문서 lang, 창 스크롤)은 단일 HTML(root가 body 바로 아래)일 때만 한다.
const standalone=root.parentElement===document.body;
const persist=opts.persist!=='none',editable=opts.editable!==false,chrome=opts.chrome!==false;
const ledgerMode=!!opts.estimate||opts.editable===true,canEdit=ledgerMode&&editable;
// 도장 설정(houses.estimate)은 도장 제외(exclude)와 옵션 항목(items)뿐이다. lib/houses/estimate.ts와 같다. 다른 칸은 받아도 버린다.
const CAT_ORDER=['walls','ceil','doors','clad','eaves'];
const fullEstimate=e=>{const x=e&&typeof e==='object'?e:{};return {exclude:Array.isArray(x.exclude)?[...x.exclude]:[],items:Array.isArray(x.items)?x.items.map(i=>({...i})):[]}};
let estimate=ledgerMode?fullEstimate(opts.estimate):null,dead=false,ro=null,viewTimer=0,lastView='';
const timers=new Set(),later=(fn,ms)=>{const id=setTimeout(()=>{timers.delete(id);fn()},ms);timers.add(id);return id};
// chrome:false면 호스트 페이지에 이미 <main>이 있으므로 뷰어 본문은 <div class="vmain">으로 그린다(main 랜드마크는 하나). 모양은 같다.
root.classList.add('fpa-viewer');root.innerHTML=fillTemplate(chrome?TEMPLATE:TEMPLATE.replace('<main class="vmain">','<div class="vmain">').replace('</main>','</div>'),M.meta);
// chrome:false면 머리글(.mast)과 바닥글을 그리지 않는다(호스트가 머리글을 그린다). 제목 줄과 본문은 그대로.
if(!chrome){root.querySelector('.mast')?.remove();root.querySelector('footer')?.remove()}
const $=id=>root.querySelector('#'+id);
const safeGet=(key,defaultValue)=>{if(!persist)return defaultValue;try{return localStorage.getItem(key)??defaultValue}catch{return defaultValue}};
const safeSet=(key,val)=>{if(!persist)return;try{localStorage.setItem(key,val)}catch{}};
// 보기 상태: opts.view가 있으면 그것을, 없으면 주소의 쿼리를 읽는다(값은 쿼리와 같은 글자로 맞춘다).
const view=opts.view,qs=view?{get:k=>view[k]==null||view[k]===false?null:view[k]===true?'1':String(view[k])}:new URLSearchParams(location.search);
const meta=M.meta,has=meta.has,NL=meta.levels.length,storeKey=k=>'fpa.'+meta.id+'.'+k;
let en=(qs.get('lang')||safeGet(storeKey('language'),'ko'))==='en';
const T=(ko,english)=>en?english:ko;
const L=o=>o?(en?o.en||o.ko:o.ko||o.en)||'':'';
const sh=s=>s?' · '+s:'';
const dirNames=()=>({S:T('남측','South'),N:T('북측','North'),W:T('서측','West'),E:T('동측','East')});
const floors=()=>meta.levels.map((lv,i)=>L(lv)||String(i));
// 물량표에 나오는 분류. 외부 도면·지붕이 없으면 클래딩·이브스는 빠지지만, 그 분류의 옵션 항목이 있으면 나온다(syncLedger).
let parts=[];
const catNames=()=>({walls:T('실내 벽','Interior walls'),ceil:T('실내 천장','Interior ceilings'),doors:T('실내 문짝 양면','Door leaves · both faces'),clad:T('외부 클래딩','External cladding'),eaves:T('이브스 하부','Eaves & soffits'),tile:T('욕실 타일 벽','Tiled bathroom walls'),render:T('컬러 렌더','Through-colour render')});
const colors={walls:'#c1ae88',ceil:'#91ad92',doors:'#c78e66',clad:'#658274',eaves:'#829faf'};
const iconPaths={cube:'m12 2 9 5v10l-9 5-9-5V7z M3 7l9 5 9-5 M12 12v10',layers:'m3 8 9-5 9 5-9 5z M3 12l9 5 9-5 M3 16l9 5 9-5',list:'M9 5h11M9 12h11M9 19h11M4 5h.1M4 12h.1M4 19h.1',share:'M10 13l5-5M12 5h7v7M19 14v5H5V5h5',lang:'M3 6h11M8 3v3M5 7c1 5 4 8 8 10M12 6c-1 5-4 9-9 12M14 21l4-11 4 11M15 18h6',pin:'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0z M14 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0z',plus:'M12 5v14M5 12h14',minus:'M5 12h14',fit:'M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6',reset:'M4 11a8 8 0 1 1 2 7M4 5v6h6',plan:'M3 3h18v18H3z M12 3v8h9 M3 14h9v7',ruler:'m3 16 13-13 5 5L8 21z M7 12l2 2m1-5 2 2m1-5 2 2',arrow:'M3 12h17M14 6l6 6-6 6',down:'M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4',close:'m5 5 14 14M19 5 5 19',palette:'m4 15 10-10 5 5L9 20H4z M11 8l5 5',rotate:'M3 12a9 6 0 1 1 4 5M3 6v6h6',tag:'M3 12V4h8l10 10-8 8z M7.6 8.6h.01'};
function ic(id,n=17){return '<svg aria-hidden="true" width="'+n+'" height="'+n+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="'+iconPaths[id]+'"/></svg>'}
const num=n=>Intl.NumberFormat(en?'en-AU':'ko-KR',{maximumFractionDigits:1,minimumFractionDigits:1}).format(n);
const objName=id=>M.names[id]?.[en?0:1]||id;
const modeNames=()=>({split:T('층 분리','Exploded'),outside:T('외관','Exterior'),plan:T('평면','Plan')});
let level=/^\d+$/.test(qs.get('floor'))&&Number(qs.get('floor'))<NL?Number(qs.get('floor')):-1;
const planLevel=Math.min(1,NL-1);
let mode=['outside','plan','split'].includes(qs.get('mode'))&&(has.exterior||qs.get('mode')!=='outside')?qs.get('mode'):'split';
if(mode==='plan'&&level<0)level=planLevel;
let dir=has.exterior&&['N','S','E','W'].includes(qs.get('side'))?qs.get('side'):'';
let tab=qs.get('tab')==='quote'?'quote':'model',heat=qs.get('paint')==='1',roomLabels=qs.get('labels')!=='0',activeCat='',selected=null;
// 장부 규칙(lib/houses/ledger.ts와 같다): 장부 줄 + 켜진 옵션 항목 → 층 필터 → 제외 키("층|대상ID|분류", "*|*|분류")를 뺀다.
// ledger(): 표에 보일 모든 줄(제외 포함), rows(): 합계에 들어가는 줄. 물량 요약·물량표·CSV·산출 근거가 모두 이 둘만 쓴다.
let excl=new Set();
const exKey=r=>r.l+'|'+r.o+'|'+r.c;
const isEx=r=>excl.has(exKey(r))||excl.has('*|*|'+r.c);
const manualRows=()=>(estimate?.items||[]).filter(i=>i.on).map(i=>({l:i.level,c:i.cat,o:i.id,n:Number(i.area)||0,g:Number(i.area)||0,d:0,dim:'—',ref:i.ref||'',item:i}));
const ledger=(floor=level)=>[...M.rows,...manualRows()].filter(r=>floor===-1||r.l===floor);
const rows=(floor=level)=>ledger(floor).filter(r=>!isEx(r));
const rowName=r=>r.item?(L(r.item.name)||r.o):objName(r.o);
const sum=(rs,k='n')=>rs.reduce((v,r)=>v+r[k],0);
const areas=()=>{const rs=rows();return Object.fromEntries(parts.map(c=>[c,sum(rs.filter(r=>r.c===c))]))};
// 문짝 수: 합계에 들어가는 doors 줄의 서로 다른 "층|대상" 수. 물량표의 문짝 줄에 면적과 함께 보인다.
const doorCount=()=>new Set(rows().filter(r=>r.c==='doors').map(r=>r.l+'|'+r.o)).size;
function syncLedger(){excl=new Set(ledgerMode?estimate.exclude:[]);const itemCats=new Set((estimate?.items||[]).map(i=>i.cat));
 parts=CAT_ORDER.filter(c=>['walls','ceil','doors'].includes(c)||(c==='clad'&&has.exterior)||(c==='eaves'&&has.roof)||itemCats.has(c))}
syncLedger();
function toast(msg){if(dead)return;$('toast').textContent=msg;clearTimeout(toast.timer);timers.delete(toast.timer);toast.timer=later(()=>$('toast').textContent='',3500)}
const floorText=()=>level<0?T('전체 층','All floors'):floors()[level];
const pgroup={ceiling:'ceil',doors:'doors',door:'doors',soffit:'eaves',clad:'clad',walls:'walls'};
const palette={walls:0xe5dfcb,ceiling:0xfaf7ed,door:0xb89976,clad:0x9caf9e,soffit:0xe2e8d9,render:0xdad0b9,tile:0xc0d1cb,floor:0xcfc6ae,tileFloor:0xa9bcb6,roof:0x9caaa4,fascia:0x545e59,gutter:0x505a55,frame:0x526764,glass:0x89b9c0,canopy:0xbbd6d4,reveal:0x887e6b,metal:0x63716c,garageDoor:0xa58768,entryDoor:0xa0826e,cap:0x9eab98,paving:0xcfcbb9,steps:0xc4b8a2,retaining:0xc2bda8,railGlass:0xbdcfbf,batten:0x92795b,masonry:0xb4a995,land:0xc1c8b4,drive:0xb5b7ac,path:0xd5d1bd,ink:0x445752,slat:0x716451,joint:0x938a75,grout:0x93a7a0,cladline:0x6e8578,roofline:0x798e84};
let renderer,scene,camera,orbit,ray,raf=0,interacted=false,restoreFromLink=true;
const objects=[],labels=[],vector=new THREE.Vector3(),center=new THREE.Vector3(),cameraDir=new THREE.Vector3(),materials=new Map();
const roomTags=[];
Object.assign(palette,{section:0x39493d,swing:0x7e8170,stonejoint:0x867d6e});
function material(mat,lines){
 const k=mat+lines;if(materials.has(k))return materials.get(k);
 const translucent=['railGlass','canopy','glass'].includes(mat);
 const options={color:palette[mat]??0xffeeee};
 const m=lines?new THREE.LineBasicMaterial({...options,transparent:true,opacity:['grout','roofline','joint'].includes(mat)?.58:.8}):new THREE.MeshStandardMaterial({...options,side:THREE.DoubleSide,roughness:mat==='glass'?.28:.92,metalness:0,transparent:translucent,opacity:mat==='glass'?.79:translucent?.48:1,depthWrite:!translucent,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1});
 materials.set(k,m);return m
}
function drawScene(){
 const mount=$('canvasMount');
 try{renderer=new THREE.WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power'});}catch{showFallback();return}
 renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));renderer.setClearColor(0xeef0e8,0);renderer.outputColorSpace=THREE.SRGBColorSpace;
 renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
 mount.append(renderer.domElement);const canvas=renderer.domElement;canvas.tabIndex=0;canvas.setAttribute('role','img');
 scene=new THREE.Scene();camera=new THREE.OrthographicCamera(-10,10,10,-10,.1,300);ray=new THREE.Raycaster();
 const sky=new THREE.HemisphereLight(0xffffff,0xc7d0c5,1.72);scene.add(sky);
 const sun=new THREE.DirectionalLight(0xfff8eb,2.0);sun.position.set(3,42,23);sun.target.position.set(9,4,6);scene.add(sun,sun.target);
 sun.castShadow=true;sun.name='sun';Object.assign(sun.shadow.camera,{left:-27,right:27,top:25,bottom:-25,near:1,far:85});sun.shadow.mapSize.set(2048,2048);sun.shadow.normalBias=0;sun.shadow.bias=-.001;
 const fill=new THREE.DirectionalLight(0xe6f0ff,.60);fill.position.set(-20,12,-18);scene.add(fill);
 for(const [collection,isLine] of [[M.faces,false],[M.lines,true]]){
  for(const [key,vs] of Object.entries(collection)){
   const [ls,grp,mat,obj]=key.split('|');const pos=[];
   if(isLine){for(const p of vs)pos.push(...p)}else{for(let i=0;i<vs.length;i+=4)for(const j of [0,1,2,0,2,3])pos.push(...vs[i+j])}
   const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
   if(!isLine)g.computeVertexNormals();g.computeBoundingBox();
   const m=material(mat,isLine);
   const mesh=isLine?new THREE.LineSegments(g,m):new THREE.Mesh(g,m);
   mesh.receiveShadow=!isLine;mesh.castShadow=!isLine&&!m.transparent&&['body','roof'].includes(grp)&&!['paving','steps','cap'].includes(mat);
   mesh.userData={l:Number(ls),grp,mat,obj,m,isLine};objects.push(mesh);scene.add(mesh)
  }
 }
 orbit=new OrbitControls(camera,canvas);orbit.enableDamping=false;orbit.minZoom=.24;orbit.maxZoom=15;orbit.maxPolarAngle=Math.PI*.93;orbit.zoomToCursor=true;orbit.addEventListener('change',requestDraw);
 orbit.addEventListener('start',()=>{interacted=true});
 orbit.addEventListener('end',()=>{if(dir){const current=camera.position.clone().sub(orbit.target).normalize();if(current.dot(vdir(dir))<.999){dir='';controlsText()}}viewChanged()});
 let start=null,pinch=false,pointers=new Set();
 canvas.addEventListener('pointerdown',e=>{pointers.add(e.pointerId);if(pointers.size>1)pinch=true;start={x:e.clientX,y:e.clientY}},true);
 canvas.addEventListener('pointercancel',e=>{pointers.delete(e.pointerId);if(!pointers.size)pinch=false;start=null});
 canvas.addEventListener('pointerup',e=>{pointers.delete(e.pointerId);if(!pointers.size&&start&&!pinch&&Math.hypot(e.clientX-start.x,e.clientY-start.y)<5)pick(e);if(!pointers.size){pinch=false;start=null}});
 canvas.addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','=','-','Home'].includes(e.key)){e.preventDefault();
 if(e.key==='Home')frame();else if(['+','=','-'].includes(e.key))zoom(e.key==='-'?.83:1.2);else{const offset=camera.position.clone().sub(orbit.target),s=new THREE.Spherical().setFromVector3(offset);s.theta+=e.key==='ArrowLeft'?-.15:e.key==='ArrowRight'?.15:0;s.phi=THREE.MathUtils.clamp(s.phi+(e.key==='ArrowUp'?-.12:e.key==='ArrowDown'?.12:0),.003,Math.PI*.92);camera.position.copy(orbit.target).add(vector.setFromSpherical(s));dir='';orbit.update();controlsText()}viewChanged()}});
 for(let l=0;l<NL;l++){const e=document.createElement('div');e.className='floor-label';$('labels').append(e);labels.push(e)}
 for(const t of meta.roomTags){const {l,id}=t;
  const e=document.createElement('button');e.className='room-tag';e.onclick=()=>select({obj:id,l,mat:'floor'});$('labels').append(e);roomTags.push({l,id,t,e,p:new THREE.Vector3(...t.at)});
 }
 ro=new ResizeObserver(()=>{if(tab==='model'&&mount.clientWidth){resize();if(!interacted)frame(false);else requestDraw()}});ro.observe(mount);
 updateScene();resize();frame(true);
}
function showFallback(){$('fallback').hidden=false;$('fallback').textContent=T('이 브라우저에서 3D를 시작할 수 없습니다. WebGL이 지원되는 브라우저를 사용하세요. 물량표는 계속 사용할 수 있습니다.','3D needs a WebGL-capable browser. The quantities tab remains available.')}
function resize(){if(!renderer)return;for(const t of roomTags)t.w=0;const el=$('canvasMount');if(!el.clientWidth||!el.clientHeight)return;renderer.setSize(el.clientWidth,el.clientHeight,false);const h=camera.top;camera.right=h*el.clientWidth/el.clientHeight;camera.left=-camera.right;camera.updateProjectionMatrix();requestDraw()}
function updateScene(){if(!renderer)return;
 const split=mode==='split'&&level<0;
 scene.getObjectByName('sun').castShadow=mode!=='plan';
 orbit.enableRotate=mode!=='plan';orbit.mouseButtons.LEFT=mode==='plan'?THREE.MOUSE.PAN:THREE.MOUSE.ROTATE;orbit.touches.ONE=mode==='plan'?THREE.TOUCH.PAN:THREE.TOUCH.ROTATE;
 for(const mesh of objects){
  const d=mesh.userData;
  mesh.visible=(level===-1||d.l===level)&&(d.grp!=='roof'||mode==='outside'||activeCat==='eaves')&&(d.grp!=='site'||mode==='outside'&&(level===-1||level===0))&&(d.grp!=='foundation'||mode==='outside')&&(d.grp!=='ceil'||activeCat==='ceil');
  if(activeCat==='eaves'&&mode!=='outside'&&d.grp==='roof'&&d.mat!=='soffit')mesh.visible=false;
  if(d.grp==='plan')mesh.visible=mode==='plan'&&d.l===level;
  if(mode==='plan'&&d.grp==='body'&&!['steps','paving','railGlass','batten'].includes(d.mat))mesh.visible=false;
  mesh.position.y=split?d.l*2.75:0;mesh.position.x=split?-d.l*3.0:0;
  const category=pgroup[d.mat];
  const itemPicked=selected&&selected.obj===d.obj&&selected.l===d.l&&selected.mat===d.mat;
  if(!d.isLine&&(itemPicked||((heat||activeCat)&&category))){
   const accent=itemPicked?'#e3a35e':activeCat&&category!==activeCat?'#d4d5c9':colors[category];
   const k='h'+accent;if(!materials.has(k))materials.set(k,new THREE.MeshStandardMaterial({color:accent,side:THREE.DoubleSide,roughness:.9,emissive:itemPicked?0x452606:0,emissiveIntensity:.35,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1}));
   mesh.material=materials.get(k);
  }else mesh.material=d.m
 }requestDraw()
}
const axisVec={'+x':[1,.0001,0],'-x':[-1,.0001,0],'+z':[0,.0001,1],'-z':[0,.0001,-1]},dirVec=Object.fromEntries(Object.entries(meta.facing).map(([k,d])=>[d,axisVec[k]]));
const vdir=d=>new THREE.Vector3(...(dirVec[d]||[.98,.94,1.68])).normalize();
function frame(useURL=false){
 if(!renderer||!$('canvasMount').clientWidth)return;
 let axis=dir?vdir(dir):mode==='plan'?new THREE.Vector3(0,1,.0002).normalize():vdir('');
 const pts=[];let box=new THREE.Box3();
 for(const obj of objects){const d=obj.userData;if(!obj.visible||d.isLine||d.grp==='foundation'||d.grp==='site'&&(!['drive','path'].includes(d.obj)||dir==='N'))continue;
 const b=obj.geometry.boundingBox;for(const x of [b.min.x,b.max.x])for(const y of [b.min.y,b.max.y])for(const z of [b.min.z,b.max.z]){const p=new THREE.Vector3(x+obj.position.x,y+obj.position.y,z);pts.push(p);box.expandByPoint(p)}}
 if(box.isEmpty())return;
 box.getCenter(center);camera.up.set(0,1,0);
 camera.position.copy(center).addScaledVector(axis,72);camera.lookAt(center);camera.updateMatrixWorld();
 const right=vector.set(1,0,0).applyQuaternion(camera.quaternion).clone(),up=vector.set(0,1,0).applyQuaternion(camera.quaternion).clone();
 let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
 for(const pt of pts){const d=pt.clone().sub(center);const x=d.dot(right),y=d.dot(up);x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)}
 const aspect=$('canvasMount').clientWidth/$('canvasMount').clientHeight;
 const height=Math.max((x1-x0)/aspect,y1-y0,2)*(dir?1.22:1.16);
 center.addScaledVector(right,(x0+x1)/2).addScaledVector(up,(y0+y1)/2-height*.018);
 camera.top=height/2;camera.bottom=-height/2;camera.left=-height*aspect/2;camera.right=-camera.left;camera.zoom=1;
 camera.position.copy(center).addScaledVector(axis,72);orbit.target.copy(center);
 if(useURL&&restoreFromLink){
  restoreFromLink=false;
  const val=qs.get('cam')?.split(',').map(Number);
  if(val?.length===7&&val.every(Number.isFinite)&&val.slice(0,6).every(v=>Math.abs(v)<250)&&val[6]>=.24&&val[6]<=15){camera.position.fromArray(val);orbit.target.fromArray(val,3);if(camera.position.distanceTo(orbit.target)<.5)camera.position.copy(center).addScaledVector(axis,72);camera.zoom=val[6];interacted=true}
 }
 camera.updateProjectionMatrix();orbit.update();requestDraw()
}
function requestDraw(){if(!raf&&!dead)raf=requestAnimationFrame(()=>{raf=0;if(!renderer||tab!=='model')return;renderer.render(scene,camera);
 for(let l=0;l<labels.length;l++){const el=labels[l];el.hidden=!(mode==='split'&&level===-1&&!dir);if(el.hidden)continue;
 const p=new THREE.Vector3(...meta.levelTags[l]);p.y+=l*2.75;p.x-=l*3;p.project(camera);
 const w=$('stage').clientWidth,h=$('stage').clientHeight;
 const sx=(p.x+1)*w/2-16,sy=(1-p.y)*h/2;el.hidden=sy<40||sy>h-49||sx<22||sx>w-12;el.style.left=Math.max(48,sx)+'px';el.style.top=sy+'px';el.textContent=floors()[l];
 }
 // 방 이름표(#labelToggle로 끈다). 평면에서는 고른 층, 층 분리(3D)에서는 보이는 층의 방. 외관·정면도에서는 방이 가려지므로 그리지 않는다.
 // 3D에서는 카메라에 가까운 것부터 자리를 잡고, 다른 이름표와 겹치거나 무대 밖·카메라 뒤면 숨긴다. 평면은 예전처럼 모두 그린다.
 const tagsOn=roomLabels&&!dir&&mode!=='outside',three=mode!=='plan',stW=$('stage').clientWidth,stH=$('stage').clientHeight,shown=[],placed=[];
 for(const tag of roomTags){const {l,id,t,e,p}=tag;if(!tagsOn||(three?level>=0&&l!==level:l!==level)){e.hidden=true;continue}
  const q=p.clone();if(three&&level<0){q.y+=l*2.75;q.x-=l*3}q.project(camera);
  const text=L(t)||id;if(e.textContent!==text){e.textContent=text;e.setAttribute('aria-label',objName(id));tag.w=0}
  tag.x=(q.x+1)*stW/2;tag.y=(1-q.y)*stH/2;tag.z=q.z;shown.push(tag)}
 if(three)shown.sort((a,b)=>a.z-b.z);
 for(const tag of shown){const e=tag.e;e.hidden=false;e.style.left=tag.x+'px';e.style.top=tag.y+'px';if(!three)continue;
  if(!tag.w){tag.w=e.offsetWidth;tag.h=e.offsetHeight}
  const x0=tag.x-tag.w/2,x1=tag.x+tag.w/2,y0=tag.y-tag.h/2,y1=tag.y+tag.h/2;
  if(Math.abs(tag.z)>1||x0<4||x1>stW-4||y0<40||y1>stH-49||placed.some(r=>x0<r[2]&&x1>r[0]&&y0<r[3]&&y1>r[1])){e.hidden=true;continue}
  placed.push([x0,y0,x1,y1])}
 })}
function zoom(f){if(!renderer)return;interacted=true;camera.zoom=THREE.MathUtils.clamp(camera.zoom*f,.24,15);camera.updateProjectionMatrix();requestDraw();viewChanged()}
function pick(e){const r=renderer.domElement.getBoundingClientRect();ray.setFromCamera(new THREE.Vector2((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2),camera);
 const hit=ray.intersectObjects(objects.filter(a=>a.visible&&!a.userData.isLine),false)[0];if(!hit){select(null);return}
 const d=hit.object.userData,idx=Math.floor(hit.faceIndex/2),face=M.rows.find(r=>r.l===d.l&&r.o===d.obj&&r.c===d.mat&&r.f0<=idx&&idx<r.f1);
 select({...d,face})}
function select(d){selected=d;readout();updateScene()}
function readout(){const el=$('readout');el.hidden=!selected;if(!selected)return;
 const {obj,mat,l}=selected;const op=M.opens[obj];const cat=pgroup[mat]||(mat==='tile'?'tile':mat==='render'?'render':null);
 let title=objName(obj),sub=floors()[l];
 if(op){const win=op[5]!=='door';title=obj+' · '+(win?T('알루미늄 샷시','Aluminium opening'):T('도어','Door'));sub=op[1].toFixed(2)+' × '+op[2].toFixed(2)+' m · '+(win?T('창대','Sill')+' '+op[3].toFixed(2)+' m':floors()[l])+sh(meta.sheets.schedule)}
 else if(selected.face){const r=selected.face;sub=r.dim+' · '+T('공제 ','less ')+num(r.d)+' m² · '+T('순면적 ','net ')+num(r.n)+' m²'+(isEx(r)?' · '+T('제외','excluded'):'')}
 else if(cat){const rs=M.rows.filter(r=>r.l===l&&r.c===cat&&r.o===obj);if(rs.length)sub=catNames()[cat]+' · '+num(sum(rs))+' m² · '+floors()[l]+(rs.every(isEx)?' · '+T('제외','excluded'):'')}
 else if(M.levels[l][obj]!=null)sub+=' · RL '+M.levels[l][obj].toFixed(2)+' m';
 el.innerHTML='<b>'+esc(title)+'</b><small>'+esc(sub)+'</small><button aria-label="'+T('닫기','Close')+'">'+ic('close',14)+'</button>';el.querySelector('button').onclick=()=>select(null)
}
function chooseLevel(l){level=l;if(mode==='plan'&&l<0)mode='split';selected=null;activeCat='';interacted=false;update();frame()}
function chooseMode(m){mode=m;dir='';if(m==='plan'&&level<0)level=planLevel;selected=null;activeCat='';interacted=false;update();frame()}
function chooseDir(d){dir=d;mode='outside';selected=null;activeCat='';interacted=false;update();frame();$('stage').scrollIntoView({block:'nearest',behavior:'instant'})}
function toggleCat(c){activeCat=activeCat===c?'':c;selected=null;update();if(c==='ceil'||c==='eaves')frame()}
function makeBtn(host,html,fn,cls='',title=''){const b=document.createElement('button');b.type='button';b.innerHTML=html;b.className=cls;if(title){b.title=title;b.setAttribute('aria-label',title)}b.onclick=fn;host.append(b);return b}
function levelButtons(id){const el=$(id);el.replaceChildren();[T('전체','All'),...floors()].forEach((s,i)=>{const b=makeBtn(el,esc(s),()=>chooseLevel(i-1),'levelbtn '+(level===i-1?'on':''));b.setAttribute('aria-pressed',level===i-1)})}
function controlsText(){
 $('viewTitle').textContent=dir?dirNames()[dir]+' · '+T('정면도','Elevation'):modeNames()[mode]+' · '+floorText();
 $('elevs').querySelectorAll('button').forEach(b=>{b.classList.toggle('on',b.dataset.dir===dir);b.setAttribute('aria-pressed',b.dataset.dir===dir)});
}
function changeTab(t){tab=t;update();if(t==='model'){resize();if(!interacted)frame()}if(standalone)window.scrollTo({top:0,behavior:'instant'});else if(root.getBoundingClientRect().top<0)root.scrollIntoView({block:'start',behavior:'instant'})}
function update(){
 if(standalone)document.documentElement.lang=en?'en':'ko';
 if(chrome){$('home').onclick=e=>{e.preventDefault();changeTab('model')};
 $('nav').replaceChildren();for(const [t,id,name] of [['model','cube',T('모델 탐색','Model')],['quote','list',T('물량표','Quantities')]]) {const b=makeBtn($('nav'),ic(id,15)+name,()=>changeTab(t),t===tab?'active':'');b.setAttribute('aria-current',t===tab?'page':'false')}
 $('lang').innerHTML=ic('lang',16)+(en?'한국어':'English');$('lang').setAttribute('aria-label',en?'한국어로 전환':'Switch to English');
 $('lang').onclick=()=>{en=!en;safeSet(storeKey('language'),en?'en':'ko');update()};
 $('share').innerHTML=ic('share',16)+'<span>'+T('뷰 공유','Share view')+'</span>';$('share').setAttribute('aria-label',T('현재 뷰 공유','Share current view'));$('share').onclick=share}
 $('sub').innerHTML=ic('pin',14)+[meta.locality,L(meta.job)].filter(Boolean).map(esc).join(' <span class="dot">/</span> ')+(meta.issued?'<span class="dot">/</span><span class="optional">'+esc(meta.issued)+'</span>':'');
 $('modelView').hidden=tab!=='model';$('quoteView').hidden=tab!=='quote';
 $('modelTitle').innerHTML=ic('cube',18)+T('3D 모델','3D model');
 levelButtons('levels');levelButtons('quoteFilters');$('modes').replaceChildren();
 for(const [m,id] of [['split','layers'],...(has.exterior?[['outside','cube']]:[]),['plan','plan']]){const b=makeBtn($('modes'),ic(id,15)+modeNames()[m],()=>chooseMode(m),m===mode?'on':'');b.setAttribute('aria-pressed',m===mode)}
 $('measureToggle').innerHTML=ic('palette',16)+'<span class="long">'+T('도장면','Paint scope')+'</span>';$('measureToggle').classList.toggle('on',heat);$('measureToggle').setAttribute('aria-pressed',heat);$('measureToggle').setAttribute('aria-label',T('도장면 색상 표시','Colour paint surfaces'));$('measureToggle').onclick=()=>{heat=!heat;activeCat='';update()};
 $('labelToggle').hidden=mode==='outside';$('labelToggle').innerHTML=ic('tag',16)+'<span class="long">'+T('방 이름','Room labels')+'</span>';$('labelToggle').classList.toggle('on',roomLabels);$('labelToggle').setAttribute('aria-pressed',roomLabels);$('labelToggle').setAttribute('aria-label',T('방 이름표 표시','Show room labels'));$('labelToggle').onclick=()=>{roomLabels=!roomLabels;update()};
 $('stage').classList.toggle('is-plan',mode==='plan');
 $('tools').replaceChildren();for(const [id,txt,fn] of [['plus',T('확대','Zoom in'),()=>zoom(1.25)],['minus',T('축소','Zoom out'),()=>zoom(.8)],['fit',T('화면에 맞추기','Fit view'),()=>{interacted=false;frame();viewChanged()}],['reset',T('사선 뷰 복원','Reset orbit'),()=>{dir='';interacted=false;update();frame()}]])makeBtn($('tools'),ic(id,16),fn,'',txt);
 $('gesture').textContent=T('드래그 회전 · 두 손가락 이동/확대 · 표면 탭으로 치수 확인','Drag to orbit · Two fingers to pan / zoom · Tap a surface to inspect');
 $('sourceTag').textContent=(dir?meta.sheets.elev?.[dir]:level<0?meta.sheets.planAll:meta.sheets.plan?.[level])||'';
 $('scopeTitle').textContent=T('도장 물량','Paint quantities');$('scopeIcon').innerHTML=ic('ruler',18);
 const a=areas();$('total').innerHTML=num(Object.values(a).reduce((a,b)=>a+b,0))+' <span class="unit">m²</span>';
 $('scopeLevel').textContent=floorText()+' · '+T('개구부 공제 후 도장 면적','Net paintable surface area');
 $('summary').replaceChildren();for(const c of parts){const b=makeBtn($('summary'),'<i class="sw" style="background:'+colors[c]+'"></i><span>'+catNames()[c]+(excl.has('*|*|'+c)?'<span class="tag-ex">'+T('제외','Excluded')+'</span>':'')+'</span><span class="num">'+num(a[c])+' m²</span>',()=>toggleCat(c),'measure-row '+(activeCat===c?'active':''));b.setAttribute('aria-pressed',activeCat===c)}
 $('noExt').hidden=has.exterior;$('noExt').textContent=T('외부 도면 없음','No exterior drawings');
 $('openQuote').innerHTML=T('물량표 열기','Open quantities')+ic('arrow');$('openQuote').onclick=()=>changeTab('quote');
 $('elevTitle').parentNode.hidden=!has.exterior;$('elevTitle').textContent=T('외벽 4면','Exterior elevations');$('elevs').replaceChildren();
 const sketches={S:'M3 23h66M8 23V15h23v8M11 15V8h37v12M14 8V4h39v14M19 22v-5h8v5M19 10h7v4h-7zM33 10h4v4h-4zM21 5h7v2h-7zM42 5h5v3h-5z',N:'M3 23h65M9 22V13h46v9M12 13V5h20v1h15v2h10v5M14 15h14v7H14zM30 15h11v7H30zM44 15h9v5h-9zM17 7h9v4h-9zM48 9h6v2h-6z',W:'M2 18l65 6M8 17v-5l12-1V3l37 7v12M20 3l39 7M14 13h4v5h-4zM25 6h4v4h-4zM40 11h3v5h-3zM37 17h4v4h-4z',E:'M2 24l66-7M10 22v-9l43-9v11l8 1v3M8 12l47-9M25 14h3v5h-3zM32 13h3v5h-3zM25 9h3v3h-3zM32 8h3v4h-3z'};
 for(const d of ['S','N','W','E']){const b=makeBtn($('elevs'),'<svg viewBox="0 0 70 26" fill="none" stroke="currentColor" stroke-width=".9" aria-hidden="true"><path d="'+sketches[d]+'"/></svg>'+dirNames()[d],()=>chooseDir(d));b.dataset.dir=d}
 $('notesTitle').textContent=T('도장 범위','Finish scope');$('notes').innerHTML=(meta.notes.scope||[]).map(n=>'<p>'+esc(L(n))+'</p>').join('');
 controlsText();readout();updateScene();quote();if(renderer)renderer.domElement.setAttribute('aria-label',T('3D 건물 모델. 방향키로 회전, 더하기와 빼기로 확대·축소, Home으로 화면 맞춤.','3D building model. Arrow keys orbit, plus and minus zoom, Home fits the model.'));viewChanged();
}

/*@include quote.js*/
// 보기 상태: share()가 주소에 담는 것과 같은 키·값(글자). 기본값인 항목은 뺀다.
function getView(){const v={lang:en?'en':'ko',mode};if(level>=0)v.floor=String(level);if(dir)v.side=dir;if(heat)v.paint='1';if(!roomLabels)v.labels='0';if(tab==='quote')v.tab='quote';if(renderer)v.cam=[...camera.position.toArray(),...orbit.target.toArray(),camera.zoom].map(x=>x.toFixed(3)).join(',');return v}
// 보기 상태가 바뀌면 잠시 모아서 한 번만 onView를 부른다(같은 상태면 부르지 않는다).
function viewChanged(){if(dead||!opts.onView)return;clearTimeout(viewTimer);viewTimer=setTimeout(()=>{if(dead)return;const v=getView(),s=JSON.stringify(v);if(s!==lastView){lastView=s;opts.onView(v)}},150)}
// 도장 설정이 바뀌면(제외·옵션 항목) 지금 estimate 전체를 onEstimate로 넘긴다.
function estimateChanged(){opts.onEstimate?.(ledgerMode?fullEstimate(estimate):estimate)}
// 뷰어 안에서 도장 설정을 고친다. rerender면 전체를 다시 그리고(포커스는 같은 data-fk의 요소로 돌려준다), 아니면 숫자만 바꾼다.
function editEstimate(patch,rerender=true,focusKey){estimate={...estimate,...patch};syncLedger();if(rerender)keepFocus(update,focusKey);else refreshNumbers();estimateChanged()}
// 다시 그려도 키보드 포커스를 잃지 않게: 그리기 전에 포커스가 있던 요소의 data-fk(또는 지정한 키)로 새 요소를 찾아 포커스를 준다.
function keepFocus(fn,key){const a=document.activeElement,k=key||(a&&root.contains(a)?a.dataset?.fk:null);fn();if(!k)return;const el=root.querySelector('[data-fk="'+CSS.escape(k)+'"]');if(el&&el!==document.activeElement)el.focus({preventScroll:true})}
function setEstimate(e){if(dead)return;estimate=ledgerMode?fullEstimate(e):e?{...e}:null;syncLedger();keepFocus(update)}
// 호스트가 보기 상태를 바꾼다. 준 키만, 지금과 다를 때만, 버튼을 누른 것과 같은 경로로 바꾼다(그래서 onView도 불린다). 잘못된 값은 무시한다.
// floor: 0..층수-1, 전체는 -1 또는 'all'. side: 'N'|'S'|'E'|'W'(외부 도면이 있을 때), ''이면 방위 해제. paint·labels: true/false 또는 '1'/'0'(labels는 방 이름표, 기본 켬).
function setView(p={}){if(dead||!p||typeof p!=='object')return;
 if(p.lang==='en'||p.lang==='ko'){const e=p.lang==='en';if(e!==en){en=e;safeSet(storeKey('language'),p.lang);update()}}
 if(['split','plan',...(has.exterior?['outside']:[])].includes(p.mode)&&(p.mode!==mode||dir))chooseMode(p.mode);
 if(p.floor!==undefined){const f=p.floor==='all'||p.floor===null?-1:/^-?\d+$/.test(String(p.floor))?Number(p.floor):NaN;if(Number.isInteger(f)&&f>=-1&&f<NL&&f!==level)chooseLevel(f)}
 if(p.side!==undefined){if(has.exterior&&['N','S','E','W'].includes(p.side)){if(p.side!==dir)chooseDir(p.side)}else if((p.side===''||p.side===null)&&dir){dir='';interacted=false;update();frame()}}
 if(p.paint!==undefined){const h=p.paint===true||p.paint==='1'?true:p.paint===false||p.paint==='0'?null:undefined;if(h!==undefined&&!!h!==heat){heat=!!h;activeCat='';update()}}
 if(p.labels!==undefined){const on=p.labels===true||p.labels==='1'?true:p.labels===false||p.labels==='0'?false:undefined;if(on!==undefined&&on!==roomLabels){roomLabels=on;update()}}
 if((p.tab==='model'||p.tab==='quote')&&p.tab!==tab)changeTab(p.tab)}
// 호스트가 확인할 항목의 위치로 간다(4단계 작업 C). t = {level?, room?, opening?}.
// 모델 탭으로 바꾸고 그 층을 고른 뒤, 창호(먼저) 또는 방을 선택 상태로 만든다(강조 + 읽어 보기 칸). 층을 주지 않으면 방·창호의 층을 쓴다.
// 없는 층·방·창호, 준 층에 없는 방·창호는 조용히 무시한다(던지지 않는다). 바뀐 보기 상태는 update()를 거쳐 onView로 나간다.
function focus(t){if(dead||!t||typeof t!=='object')return;
 const own=(o,k)=>typeof k==='string'&&!!k&&!!o&&Object.prototype.hasOwnProperty.call(o,k);
 // 그 대상의 면 가운데 강조할 재료(updateScene은 obj·층·재료가 모두 같은 면을 강조한다). WebGL이 없으면 첫 후보.
 const matOf=(obj,l,prefer)=>{const ms=objects.filter(o=>o.userData.obj===obj&&o.userData.l===l&&!o.userData.isLine).map(o=>o.userData.mat);return prefer.find(m=>ms.includes(m))||ms[0]||prefer[0]};
 let l=Number.isInteger(t.level)&&t.level>=0&&t.level<NL?t.level:null,pick=null;
 const op=own(M.opens,t.opening)&&Array.isArray(M.opens[t.opening])?M.opens[t.opening]:null;
 if(op&&Number.isInteger(op[0])&&op[0]>=0&&op[0]<NL&&(l===null||op[0]===l)){l=op[0];pick={obj:t.opening,l,mat:matOf(t.opening,l,['glass','door','garageDoor','entryDoor','frame'])}}
 if(!pick&&typeof t.room==='string'){const at=(l===null?M.levels.map((_,i)=>i):[l]).find(i=>own(M.levels[i],t.room));if(at!==undefined){l=at;pick={obj:t.room,l,mat:matOf(t.room,l,['floor','tileFloor']),room:true}}}
 if(l===null)return;
 if(tab!=='model')changeTab('model');
 // 방위 정면도는 풀고, 방을 볼 때 외관 모드면 층 분리로 바꾼다(벽에 가려지지 않게).
 dir='';if(pick?.room&&mode==='outside')mode='split';
 level=l;selected=pick;activeCat='';interacted=false;update();frame()}
function destroy(){if(dead)return;dead=true;
 cancelAnimationFrame(raf);raf=0;clearTimeout(viewTimer);clearTimeout(toast.timer);for(const id of timers)clearTimeout(id);timers.clear();ro?.disconnect();orbit?.dispose();
 for(const o of objects)o.geometry.dispose();for(const m of materials.values())m.dispose();materials.clear();objects.length=0;
 if(renderer){scene.traverse(o=>o.shadow?.dispose?.());renderer.dispose();renderer.forceContextLoss();renderer.domElement.remove();renderer=null}
 root.replaceChildren();root.classList.remove('fpa-viewer')}
if(canEdit){const qv=$('quoteView');qv.addEventListener('change',onLedgerChange);qv.addEventListener('input',onLedgerInput);qv.addEventListener('click',onLedgerClick);qv.addEventListener('submit',onLedgerSubmit)}
update();drawScene();if(tab==='quote'){changeTab('quote')}
clearTimeout(viewTimer);lastView=JSON.stringify(getView());
return {destroy,focus,getView:()=>getView(),setEstimate,setView}
}
