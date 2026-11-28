import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import M from './model.json';
const $=id=>document.getElementById(id);
const safeGet=(key,defaultValue)=>{try{return localStorage.getItem(key)??defaultValue}catch{return defaultValue}};
const safeSet=(key,val)=>{try{localStorage.setItem(key,val)}catch{}};
const qs=new URLSearchParams(location.search);
let en=(qs.get('lang')||safeGet('bellara.language','ko'))==='en';
const T=(ko,english)=>en?english:ko;
const dirNames=()=>({S:T('남측','South'),N:T('북측','North'),W:T('서측','West'),E:T('동측','East')});
const floors=()=>[T('가라지','Garage'),T('1층','Ground'),T('2층','Upper')];
const parts=['walls','ceil','doors','clad','eaves'];
const catNames=()=>({walls:T('실내 벽','Interior walls'),ceil:T('실내 천장','Interior ceilings'),doors:T('실내 문짝 양면','Door leaves · both faces'),clad:T('외부 클래딩','External cladding'),eaves:T('이브스 하부','Eaves & soffits'),tile:T('욕실 타일 벽','Tiled bathroom walls'),render:T('컬러 렌더','Through-colour render')});
const colors={walls:'#c1ae88',ceil:'#91ad92',doors:'#c78e66',clad:'#658274',eaves:'#829faf'};
const iconPaths={cube:'m12 2 9 5v10l-9 5-9-5V7z M3 7l9 5 9-5 M12 12v10',layers:'m3 8 9-5 9 5-9 5z M3 12l9 5 9-5 M3 16l9 5 9-5',list:'M9 5h11M9 12h11M9 19h11M4 5h.1M4 12h.1M4 19h.1',share:'M10 13l5-5M12 5h7v7M19 14v5H5V5h5',lang:'M3 6h11M8 3v3M5 7c1 5 4 8 8 10M12 6c-1 5-4 9-9 12M14 21l4-11 4 11M15 18h6',pin:'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0z M14 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0z',plus:'M12 5v14M5 12h14',minus:'M5 12h14',fit:'M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6',reset:'M4 11a8 8 0 1 1 2 7M4 5v6h6',plan:'M3 3h18v18H3z M12 3v8h9 M3 14h9v7',ruler:'m3 16 13-13 5 5L8 21z M7 12l2 2m1-5 2 2m1-5 2 2',arrow:'M3 12h17M14 6l6 6-6 6',down:'M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4',close:'m5 5 14 14M19 5 5 19',palette:'m4 15 10-10 5 5L9 20H4z M11 8l5 5',rotate:'M3 12a9 6 0 1 1 4 5M3 6v6h6'};
function ic(id,n=17){return '<svg aria-hidden="true" width="'+n+'" height="'+n+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="'+iconPaths[id]+'"/></svg>'}
const num=n=>Intl.NumberFormat(en?'en-AU':'ko-KR',{maximumFractionDigits:1,minimumFractionDigits:1}).format(n);
const money=n=>Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD',maximumFractionDigits:2}).format(n);
const objName=id=>M.names[id]?.[en?0:1]||id;
const modeNames=()=>({split:T('층 분리','Exploded'),outside:T('외관','Exterior'),plan:T('평면','Plan')});
let level=['0','1','2'].includes(qs.get('floor'))?Number(qs.get('floor')):-1;
let mode=['outside','plan','split'].includes(qs.get('mode'))?qs.get('mode'):'split';
if(mode==='plan'&&level<0)level=1;
let dir=['N','S','E','W'].includes(qs.get('side'))?qs.get('side'):'';
let tab=qs.get('tab')==='quote'?'quote':'model',heat=qs.get('paint')==='1',activeCat='',selected=null;
let rateData={};try{rateData=JSON.parse(safeGet('bellara.rates.v1','{}'))||{}}catch{}
const rows=(floor=level)=>M.rows.filter(r=>floor===-1||r.l===floor);
const sum=(rs,k='n')=>rs.reduce((v,r)=>v+r[k],0);
const areas=()=>Object.fromEntries(parts.map(c=>[c,sum(rows().filter(r=>r.c===c))]));
function toast(msg){$('toast').textContent=msg;clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('toast').textContent='',3500)}
const floorText=()=>level<0?T('전체 층','All floors'):floors()[level];
const pgroup={ceiling:'ceil',doors:'doors',door:'doors',soffit:'eaves',clad:'clad',walls:'walls'};
const palette={walls:0xe5dfcb,ceiling:0xfaf7ed,door:0xb89976,clad:0x9caf9e,soffit:0xe2e8d9,render:0xdad0b9,tile:0xc0d1cb,floor:0xcfc6ae,tileFloor:0xa9bcb6,roof:0x9caaa4,fascia:0x545e59,gutter:0x505a55,frame:0x526764,glass:0x89b9c0,canopy:0xbbd6d4,reveal:0x887e6b,metal:0x63716c,garageDoor:0xa58768,entryDoor:0xa0826e,cap:0x9eab98,paving:0xcfcbb9,steps:0xc4b8a2,retaining:0xc2bda8,railGlass:0xbdcfbf,batten:0x92795b,masonry:0xb4a995,land:0xc1c8b4,drive:0xb5b7ac,path:0xd5d1bd,ink:0x445752,slat:0x716451,joint:0x938a75,grout:0x93a7a0,cladline:0x6e8578,roofline:0x798e84};
let renderer,scene,camera,orbit,ray,raf=0,interacted=false,restoreFromLink=true;
const objects=[],labels=[],vector=new THREE.Vector3(),center=new THREE.Vector3(),cameraDir=new THREE.Vector3(),materials=new Map();
const roomTags=[];
const planTagPositions=[{garage:[1510,722],st0:[1334,646]},
 {living:[953,443],study:[1184,490],entry:[1330,547],bath1:[1180,638],laundry:[1150,749],bed1:[1345,796]},
 {master:[1014,409],wir:[1077,619],hall2:[1252,615],bath2:[1172,594],ens:[1170,798],bed2:[1340,800],bed3:[1385,595]}];
const shortRoom={living:['거실·주방','Living / kitchen'],study:['서재','Study'],entry:['현관','Entry'],st0:['계단실','Stair'],garage:['가라지','Garage'],bath1:['욕실','Bath'],laundry:['세탁실','Laundry'],bed1:['침실 01','Bed 01'],master:['안방','Main bed'],wir:['드레스룸','WIR'],hall2:['복도','Hall'],bath2:['욕실','Bath'],ens:['안방 욕실','Ensuite'],bed2:['침실 02','Bed 02'],bed3:['침실 03','Bed 03']};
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
 orbit.addEventListener('end',()=>{if(dir){const current=camera.position.clone().sub(orbit.target).normalize();if(current.dot(vdir(dir))<.999){dir='';controlsText()}}});
 let start=null,pinch=false,pointers=new Set();
 canvas.addEventListener('pointerdown',e=>{pointers.add(e.pointerId);if(pointers.size>1)pinch=true;start={x:e.clientX,y:e.clientY}},true);
 canvas.addEventListener('pointercancel',e=>{pointers.delete(e.pointerId);if(!pointers.size)pinch=false;start=null});
 canvas.addEventListener('pointerup',e=>{pointers.delete(e.pointerId);if(!pointers.size&&start&&!pinch&&Math.hypot(e.clientX-start.x,e.clientY-start.y)<5)pick(e);if(!pointers.size){pinch=false;start=null}});
 canvas.addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','=','-','Home'].includes(e.key)){e.preventDefault();
 if(e.key==='Home')frame();else if(['+','=','-'].includes(e.key))zoom(e.key==='-'?.83:1.2);else{const offset=camera.position.clone().sub(orbit.target),s=new THREE.Spherical().setFromVector3(offset);s.theta+=e.key==='ArrowLeft'?-.15:e.key==='ArrowRight'?.15:0;s.phi=THREE.MathUtils.clamp(s.phi+(e.key==='ArrowUp'?-.12:e.key==='ArrowDown'?.12:0),.003,Math.PI*.92);camera.position.copy(orbit.target).add(vector.setFromSpherical(s));dir='';orbit.update();controlsText()}}});
 for(let l=0;l<3;l++){const e=document.createElement('div');e.className='floor-label';$('labels').append(e);labels.push(e)}
 for(let l=0;l<3;l++)for(const [id,[x,z]] of Object.entries(planTagPositions[l])){
  const e=document.createElement('button');e.className='room-tag';e.onclick=()=>select({obj:id,l,mat:'floor'});$('labels').append(e);roomTags.push({l,id,e,p:new THREE.Vector3((x-799.8)/46.77165, M.levels[l][id]-6+.4,(z-293)/46.77165)});
 }
 new ResizeObserver(()=>{if(tab==='model'&&mount.clientWidth){resize();if(!interacted)frame(false);else requestDraw()}}).observe(mount);
 updateScene();resize();frame(true);
}
function showFallback(){$('fallback').hidden=false;$('fallback').textContent=T('이 브라우저에서 3D를 시작할 수 없습니다. WebGL이 지원되는 브라우저를 사용하세요. 아래 견적서는 계속 사용할 수 있습니다.','3D needs a WebGL-capable browser. The measured takeoff remains available below.')}
function resize(){if(!renderer)return;const el=$('canvasMount');if(!el.clientWidth||!el.clientHeight)return;renderer.setSize(el.clientWidth,el.clientHeight,false);const h=camera.top;camera.right=h*el.clientWidth/el.clientHeight;camera.left=-camera.right;camera.updateProjectionMatrix();requestDraw()}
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
const vdir=d=>new THREE.Vector3(...({S:[1,.0001,0],N:[-1,.0001,0],W:[0,.0001,1],E:[0,.0001,-1]}[d]||[.98,.94,1.68])).normalize();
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
function requestDraw(){if(!raf)raf=requestAnimationFrame(()=>{raf=0;if(!renderer||tab!=='model')return;renderer.render(scene,camera);
 for(let l=0;l<labels.length;l++){const el=labels[l];el.hidden=!(mode==='split'&&level===-1&&!dir);if(el.hidden)continue;
 const p=new THREE.Vector3(...[[15,.95,11.8],[6.0,4.6,12.4],[5.9,8.9,11.1]][l]);p.y+=l*2.75;p.x-=l*3;p.project(camera);
 const w=$('stage').clientWidth,h=$('stage').clientHeight;
 const sx=(p.x+1)*w/2-16,sy=(1-p.y)*h/2;el.hidden=sy<40||sy>h-49||sx<22||sx>w-12;el.style.left=Math.max(48,sx)+'px';el.style.top=sy+'px';el.textContent=floors()[l];
 }
 for(const {l,id,e,p} of roomTags){e.hidden=mode!=='plan'||l!==level;if(e.hidden)continue;const point=p.clone().project(camera);e.style.left=(point.x+1)*50+'%';e.style.top=(1-point.y)*50+'%';e.textContent=shortRoom[id][en?1:0];e.setAttribute('aria-label',objName(id))}
 })}
function zoom(f){if(!renderer)return;interacted=true;camera.zoom=THREE.MathUtils.clamp(camera.zoom*f,.24,15);camera.updateProjectionMatrix();requestDraw()}
function pick(e){const r=renderer.domElement.getBoundingClientRect();ray.setFromCamera(new THREE.Vector2((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2),camera);
 const hit=ray.intersectObjects(objects.filter(a=>a.visible&&!a.userData.isLine),false)[0];if(!hit){select(null);return}
 const d=hit.object.userData,idx=Math.floor(hit.faceIndex/2),face=M.rows.find(r=>r.l===d.l&&r.o===d.obj&&r.c===d.mat&&r.f0<=idx&&idx<r.f1);
 select({...d,face})}
function select(d){selected=d;readout();updateScene()}
function readout(){const el=$('readout');el.hidden=!selected;if(!selected)return;
 const {obj,mat,l}=selected;const op=M.opens[obj];const cat=pgroup[mat]||(mat==='tile'?'tile':mat==='render'?'render':null);
 let title=objName(obj),sub=floors()[l];
 if(op){title=obj+' · '+(obj.startsWith('W')?T('알루미늄 샷시','Aluminium opening'):T('도어','Door'));sub=op[1].toFixed(2)+' × '+op[2].toFixed(2)+' m · '+(obj.startsWith('W')?T('창대','Sill')+' '+op[3].toFixed(2)+' m':floors()[l])+' · CC-41'}
 else if(selected.face){const r=selected.face;sub=r.dim+' · '+T('공제 ','less ')+num(r.d)+' m² · '+T('순면적 ','net ')+num(r.n)+' m²'}
 else if(cat){const rs=M.rows.filter(r=>r.l===l&&r.c===cat&&r.o===obj);if(rs.length)sub=catNames()[cat]+' · '+num(sum(rs))+' m² · '+floors()[l]}
 else if(M.levels[l][obj]!=null)sub+=' · RL '+M.levels[l][obj].toFixed(2)+' m';
 el.innerHTML='<b>'+title+'</b><small>'+sub+'</small><button aria-label="'+T('닫기','Close')+'">'+ic('close',14)+'</button>';el.querySelector('button').onclick=()=>select(null)
}
function chooseLevel(l){level=l;if(mode==='plan'&&l<0)mode='split';selected=null;activeCat='';interacted=false;update();frame()}
function chooseMode(m){mode=m;dir='';if(m==='plan'&&level<0)level=1;selected=null;activeCat='';interacted=false;update();frame()}
function chooseDir(d){dir=d;mode='outside';selected=null;activeCat='';interacted=false;update();frame();$('stage').scrollIntoView({block:'nearest',behavior:'instant'})}
function toggleCat(c){activeCat=activeCat===c?'':c;selected=null;update();if(c==='ceil'||c==='eaves')frame()}
function makeBtn(host,html,fn,cls='',title=''){const b=document.createElement('button');b.type='button';b.innerHTML=html;b.className=cls;if(title){b.title=title;b.setAttribute('aria-label',title)}b.onclick=fn;host.append(b);return b}
function levelButtons(id){const el=$(id);el.replaceChildren();[T('전체','All'),...floors()].forEach((s,i)=>{const b=makeBtn(el,s,()=>chooseLevel(i-1),'levelbtn '+(level===i-1?'on':''));b.setAttribute('aria-pressed',level===i-1)})}
function controlsText(){
 $('viewTitle').textContent=dir?dirNames()[dir]+' · '+T('정면도','Elevation'):modeNames()[mode]+' · '+floorText();
 $('elevs').querySelectorAll('button').forEach(b=>{b.classList.toggle('on',b.dataset.dir===dir);b.setAttribute('aria-pressed',b.dataset.dir===dir)});
}
function changeTab(t){tab=t;update();if(t==='model'){resize();if(!interacted)frame()}window.scrollTo({top:0,behavior:'instant'})}
function update(){
 document.documentElement.lang=en?'en':'ko';
 $('home').onclick=e=>{e.preventDefault();changeTab('model')};
 $('nav').replaceChildren();for(const [t,id,name] of [['model','cube',T('모델 탐색','Model')],['quote','list',T('견적서','Takeoff')]]) {const b=makeBtn($('nav'),ic(id,15)+name,()=>changeTab(t),t===tab?'active':'');b.setAttribute('aria-current',t===tab?'page':'false')}
 $('lang').innerHTML=ic('lang',16)+(en?'한국어':'English');$('lang').setAttribute('aria-label',en?'한국어로 전환':'Switch to English');
 $('lang').onclick=()=>{en=!en;safeSet('bellara.language',en?'en':'ko');update()};
 $('share').innerHTML=ic('share',16)+'<span>'+T('뷰 공유','Share view')+'</span>';$('share').setAttribute('aria-label',T('현재 뷰 공유','Share current view'));$('share').onclick=share;
 $('sub').innerHTML=ic('pin',14)+'North Narrabeen, NSW <span class="dot">/</span> '+T('주택 도장 견적','Residential paint takeoff')+'<span class="dot">/</span><span class="optional">14 Apr 2026</span>';
 $('modelView').hidden=tab!=='model';$('quoteView').hidden=tab!=='quote';
 $('modelTitle').innerHTML=ic('cube',18)+T('3D 모델','3D model');
 levelButtons('levels');levelButtons('quoteFilters');$('modes').replaceChildren();
 for(const [m,id] of [['split','layers'],['outside','cube'],['plan','plan']]){const b=makeBtn($('modes'),ic(id,15)+modeNames()[m],()=>chooseMode(m),m===mode?'on':'');b.setAttribute('aria-pressed',m===mode)}
 $('measureToggle').innerHTML=ic('palette',16)+'<span class="long">'+T('도장면','Paint scope')+'</span>';$('measureToggle').classList.toggle('on',heat);$('measureToggle').setAttribute('aria-pressed',heat);$('measureToggle').setAttribute('aria-label',T('도장면 색상 표시','Colour paint surfaces'));$('measureToggle').onclick=()=>{heat=!heat;activeCat='';update()};
 $('tools').replaceChildren();for(const [id,txt,fn] of [['plus',T('확대','Zoom in'),()=>zoom(1.25)],['minus',T('축소','Zoom out'),()=>zoom(.8)],['fit',T('화면에 맞추기','Fit view'),()=>{interacted=false;frame()}],['reset',T('사선 뷰 복원','Reset orbit'),()=>{dir='';interacted=false;update();frame()}]])makeBtn($('tools'),ic(id,16),fn,'',txt);
 $('gesture').textContent=T('드래그 회전 · 두 손가락 이동/확대 · 표면 탭으로 치수 확인','Drag to orbit · Two fingers to pan / zoom · Tap a surface to inspect');
 $('sourceTag').textContent=dir?'CC-'+({S:21,N:22,W:23,E:24}[dir]):level<0?'CC-10–13':'CC-'+(10+level);
 $('scopeTitle').textContent=T('도장 물량','Paint quantities');$('scopeIcon').innerHTML=ic('ruler',18);
 const a=areas();$('total').innerHTML=num(Object.values(a).reduce((a,b)=>a+b,0))+' <span class="unit">m²</span>';
 $('scopeLevel').textContent=floorText()+' · '+T('개구부 공제 후 도장 면적','Net paintable surface area');
 $('summary').replaceChildren();for(const c of parts){const b=makeBtn($('summary'),'<i class="sw" style="background:'+colors[c]+'"></i><span>'+catNames()[c]+'</span><span class="num">'+num(a[c])+' m²</span>',()=>toggleCat(c),'measure-row '+(activeCat===c?'active':''));b.setAttribute('aria-pressed',activeCat===c)}
 $('openQuote').innerHTML=T('단가 입력 · 견적서 열기','Open priced takeoff')+ic('arrow');$('openQuote').onclick=()=>changeTab('quote');
 $('elevTitle').textContent=T('외벽 4면','Exterior elevations');$('elevs').replaceChildren();
 const sketches={S:'M3 23h66M8 23V15h23v8M11 15V8h37v12M14 8V4h39v14M19 22v-5h8v5M19 10h7v4h-7zM33 10h4v4h-4zM21 5h7v2h-7zM42 5h5v3h-5z',N:'M3 23h65M9 22V13h46v9M12 13V5h20v1h15v2h10v5M14 15h14v7H14zM30 15h11v7H30zM44 15h9v5h-9zM17 7h9v4h-9zM48 9h6v2h-6z',W:'M2 18l65 6M8 17v-5l12-1V3l37 7v12M20 3l39 7M14 13h4v5h-4zM25 6h4v4h-4zM40 11h3v5h-3zM37 17h4v4h-4z',E:'M2 24l66-7M10 22v-9l43-9v11l8 1v3M8 12l47-9M25 14h3v5h-3zM32 13h3v5h-3zM25 9h3v3h-3zM32 8h3v4h-3z'};
 for(const d of ['S','N','W','E']){const b=makeBtn($('elevs'),'<svg viewBox="0 0 70 26" fill="none" stroke="currentColor" stroke-width=".9" aria-hidden="true"><path d="'+sketches[d]+'"/></svg>'+dirNames()[d],()=>chooseDir(d));b.dataset.dir=d}
 $('notesTitle').textContent=T('도장 범위','Finish scope');$('notes').innerHTML='<p>'+T('가라지·1층 외벽은 컬러 렌더, 2층 외벽은 도장 클래딩입니다. 이브스 하부를 도장하고 컬러본드 페이샤·거터는 제외합니다.','Garage and ground walls have through-colour render. Upper cladding and eaves linings are painted. Colorbond fascia and gutters are excluded.')+'</p><p>'+T('욕실은 천장만 도장합니다. 실내 문짝은 양면, 스커팅·문틀은 벽과 같은 면의 쉐도우 라인으로 산정했습니다.','Bathrooms have painted ceilings and tiled walls. Internal doors include both faces. Flush skirtings and jambs share the wall finish with a shadow joint.')+'</p>';
 controlsText();readout();updateScene();quote();if(renderer)renderer.domElement.setAttribute('aria-label',T('3D 건물 모델. 방향키로 회전, 더하기와 빼기로 확대·축소, Home으로 화면 맞춤.','3D building model. Arrow keys orbit, plus and minus zoom, Home fits the model.'));
}

