// 도장 범위(칠하는 분류)의 뷰어 쪽 정의. lib/houses/paint-scope.ts와 같은 목록·순서·예전 기본 범위·단위·묶음이다
// (tests/paint-scope.test.ts가 이 파일을 글자로 읽어 비교한다. 목록은 한 줄 배열 글자로 둔다).
// 계획: docs/superpowers/plans/2026-12-04-paint-scope-selection.md 작업 3.

/** 분류 18개. 이 순서(= 묶음 순서)로 요약·물량표에 보인다. */
export const PAINT_CATS=['ceil','walls','entry','doors','win','arch','skirt','clad','render','brick','eaves','fascia','gutter','downpipe','entryExt','doorsExt','winExt','archExt'];

/** 범위가 없는 예전 집이 칠하는 분류(범위 기능 전과 합계가 같다). */
export const LEGACY_SCOPE=['walls','ceil','doors','clad','eaves'];

/** 길이(m)로 재는 분류. 나머지는 면적(m²). m와 m²는 섞어 더하지 않는다. */
export const METRE_CATS=['arch','skirt','fascia','gutter','downpipe','archExt'];
export const unitOf=c=>METRE_CATS.includes(c)?'m':'m2';
export const unitText=c=>METRE_CATS.includes(c)?'m':'m²';

/** 묶음. 색은 묶음마다 한 색 계열(같은 색상, 다른 밝기)이다. 색만으로 전하지 않도록 화면은 늘 이름·수량·단위를 글자로 함께 보인다. */
export const GROUPS=[
 {id:'interior',cats:['ceil','walls'],ko:'실내',en:'Interior'},
 {id:'intTimber',cats:['entry','doors','win','arch','skirt'],ko:'실내 목부',en:'Interior timber'},
 {id:'extWall',cats:['clad','render','brick'],ko:'외벽',en:'External walls'},
 {id:'exterior',cats:['eaves','fascia','gutter','downpipe'],ko:'외부',en:'Exterior'},
 {id:'extTimber',cats:['entryExt','doorsExt','winExt','archExt'],ko:'외부 목부',en:'Exterior timber'},
];
export const groupOf=c=>GROUPS.find(g=>g.cats.includes(c));

/** 분류 이름 [한국어, English]. tile·other는 칠하지 않는 면(범위에 넣을 수 없다)의 이름이다. */
export const CAT_NAMES={
 ceil:['실내 천장','Interior ceilings'],walls:['실내 벽','Interior walls'],
 entry:['현관문 실내 면','Front door · inside face'],doors:['실내 문짝','Doors · inside faces'],win:['창 실내 면','Windows · inside face'],
 arch:['아키트레이브 실내','Architraves · inside'],skirt:['걸레받이','Skirting'],
 clad:['외벽 클래딩','Cladding'],render:['외벽 렌더','Render'],brick:['외벽 벽돌','Brick'],
 eaves:['이브스 하부','Eaves & soffits'],fascia:['페이샤','Fascia'],gutter:['거터','Gutter'],downpipe:['다운파이프','Downpipes'],
 entryExt:['현관문 바깥 면','Front door · outside face'],doorsExt:['문짝 바깥 면','Doors · outside faces'],winExt:['창 바깥 면','Windows · outside face'],
 archExt:['아키트레이브 외부','Architraves · outside'],
 tile:['욕실 타일 벽','Tiled bathroom walls'],other:['외벽 기타 마감','Other external finish'],
};

/** 3D·요약의 색. 실내 = 모래색, 실내 목부 = 적갈색, 외벽 = 초록, 외부(지붕 둘레) = 파랑, 외부 목부 = 자주. */
export const CAT_COLORS={
 ceil:'#ddd0ae',walls:'#c1ae88',
 entry:'#9c5f3c',doors:'#c78e66',win:'#e2b496',arch:'#b5714a',skirt:'#86513a',
 clad:'#658274',render:'#93ab9b',brick:'#4b6558',
 eaves:'#829faf',fascia:'#5c7b8d',gutter:'#a9c2cf',downpipe:'#46606f',
 entryExt:'#7a5c84',doorsExt:'#9b7aa3',winExt:'#c3a8c8',archExt:'#8b6d93',
};

/** 면 재질 → 그 면이 나타낼 수 있는 분류(앞의 것이 먼저). 문·창·문틀처럼 대상에 따라 다른 면은 장부 줄 (층, 분류, 대상)이 있는 분류만 남긴다. */
const FACE_CATS={walls:['walls'],ceiling:['ceil'],skirt:['skirt'],clad:['clad'],render:['render'],brick:['brick'],other:['other'],tile:['tile'],
 soffit:['eaves'],fascia:['fascia'],gutter:['gutter'],door:['doors','doorsExt'],entryDoor:['entry','entryExt'],reveal:['arch','archExt'],frame:['win','winExt','arch','archExt']};
// 외벽 재료 면도 대상(fac+방위)으로 장부 줄을 찾는다. 외부 도면이 없는 집은 paintRows가 그 줄을 빼므로 외벽 면에 도장면 색이 들지 않는다.
const BY_OBJECT=['door','entryDoor','reveal','frame','clad','render','brick'];

/** 외벽 재료 분류. */
export const EXT_WALL=['clad','render','brick'];

/** 뷰어가 쓰는 생성기 장부 줄(뷰어가 장부 줄을 읽는 한 곳). lib/houses/ledger.ts와 같은 규칙:
 *  외부 도면이 없는 집(meta.has.exterior가 false)의 외벽 재료 줄(clad·render·brick)은 없는 것으로 본다.
 *  생성기는 평면만 있어도 층의 외벽 재료·높이로 외벽 줄을 내지만, 그 높이는 도면에서 읽은 값이 아니다.
 *  합계·개수·"도면에서 찾지 못함"·3D 도장면이 모두 이 줄을 쓴다. 사람이 넣은 옵션 항목은 여기에 들지 않으므로 그대로 센다. */
export const paintRows=M=>M.meta&&M.meta.has&&M.meta.has.exterior===false?M.rows.filter(r=>!EXT_WALL.includes(r.c)):M.rows;

/** 장부 줄의 (층|분류|대상) 모음. faceCats에 넘긴다. */
export const rowIndex=rows=>new Set(rows.map(r=>r.l+'|'+r.c+'|'+r.o));

/** 면 묶음(키 층|묶음|재질|대상) d = {l, grp, mat, obj}의 분류 후보. 다운파이프는 지붕 묶음의 frame이라 대상 ID로 가린다(창틀 frame과 섞이지 않게). */
export function faceCats(d,index){
 const roofFrame=d.grp==='roof'&&d.mat==='frame';
 const cands=roofFrame?['downpipe']:FACE_CATS[d.mat]||[];
 return roofFrame||BY_OBJECT.includes(d.mat)?cands.filter(c=>index.has(d.l+'|'+c+'|'+d.obj)):cands;
}

/** 도장 설정에서 범위를 읽는다. 배열이 아니면 null(= 범위 없음, 예전 5개를 쓴다). 모르는 값은 버리고 정해진 순서로. */
export const scopeList=e=>e&&Array.isArray(e.scope)?PAINT_CATS.filter(c=>e.scope.includes(c)):null;
