// 4 Bellara Ave, North Narrabeen — 도면(CC-10~CC-41, Issue 03)에서 추출한 데이터
// 좌표: X = grid 6 → grid 1 방향(mm), Z = grid A → grid E 방향(mm). 1:100 PDF 벡터에서 스냅.
// RL(m) = 도면 레벨. 방 폴리곤은 마감 전 벽 내측면(도면 치수 기준, 석고보드 두께 제외).

export const PROJECT = {
  name: '4 Bellara Ave, North Narrabeen',
  drawing: 'ARCHITECTS JK — CC arch set Issue 03 (14/04/26)',
};

// 그리드 (mm)
export const GRID = {
  x: { '6': 0, '5': 3600, '4': 6350, '3': 10430, '2': 14510, '1': 18230 },
  z: { A: 0, B: 2400, C: 4910, D: 8510, E: 12350 },
};

// 방위: +X(grid 1 쪽) = South(도로/가라지), -X = North(후면), -Z(grid A) = East, +Z(grid E) = West
export const FACES = { '+x': 'South (도로·가라지)', '-x': 'North (후면)', '-z': 'East (A열)', '+z': 'West (E열)' };

// 높이 기본값 (단면도 CC-31/32/33 측정값, 화면에서 수정 가능)
export const HEIGHT_DEFAULTS = {
  garage: 2600,      // RL 6.00 → GF 슬래브 하부
  gfFront: 2900,     // Front GF RL 9.00 (Study, Lobby, Bed 01, Bath)
  gfRear: 3050,      // Rear GF RL 10.00 (Living/Dining/Kitchen, LDY) — 단면 AA 치수 3050
  ffEastH: 2850,     // 1F 경사천장: X=13,782mm(Bed 02 동측벽)에서 RL 12.30 기준 천장고
  ffSlope: 0.18,     // 지붕 경사 (≈10.2°), 서쪽(grid 6)으로 갈수록 높아짐
};

// n = 세로 등분 수, mull = 멀리언 위치(mm, 음수는 반대쪽 끝에서), transom = 하단에서 가로대 높이(mm)
// W111·W201·W203·W210은 바닥~2400 전면 창(하부 1000 Fixed + 상부 1400 Awning), W107은 바닥~2300 Fixed.
export const SCHEDULE = {
  W101: { h: 1400, sill: 1000, kind: 'Awning' }, W102: { h: 1400, sill: 1000, kind: 'Awning' },
  W103: { h: 1400, sill: 1000, kind: 'Awning' }, W104: { h: 1700, sill: 1000, kind: 'Awning' },
  W105: { h: 2700, sill: 0, kind: 'Fixed/Sliding door', n: 4 }, W106: { h: 2700, sill: 0, kind: 'Fixed/Sliding door', n: 3 },
  W107: { h: 2300, sill: 0, kind: 'Fixed' }, W108: { h: 1500, sill: 900, kind: 'Bifold window', n: 4 },
  W109: { h: 600, sill: 900, kind: 'Fixed/Sliding', n: 2 }, W110: { h: 2100, sill: 0, kind: 'Swing door (alum)' },
  W111: { h: 2400, sill: 0, kind: 'Fixed(하부)/Awning(상부)', transom: 1000 }, W112: { h: 2700, sill: 0, kind: 'Fixed/Sliding door', n: 2 },
  W113: { h: 2700, sill: 0, kind: 'Fixed', n: 2 },
  W201: { h: 2400, sill: 0, kind: 'Fixed(하부)/Awning(상부)', transom: 1000 }, W202: { h: 1400, sill: 1000, kind: 'Awning' },
  W203: { h: 2400, sill: 0, kind: 'Fixed(하부)/Awning(상부)', transom: 1000 }, W204: { h: 1400, sill: 1000, kind: 'Awning' },
  W205: { h: 1400, sill: 1000, kind: 'Awning/Fixed/Awning', mull: [780, -780] }, W206: { h: 1400, sill: 1000, kind: 'Awning' },
  W207: { h: 1400, sill: 1000, kind: 'Awning' }, W208: { h: 600, sill: 1800, kind: 'Fixed/Sliding', n: 2 },
  W209: { h: 1400, sill: 1000, kind: 'Fixed/Sliding' }, W210: { h: 2400, sill: 0, kind: 'Fixed(하부)/Awning(상부)', transom: 1000 },
  W211: { h: 2400, sill: 0, kind: 'Fixed/Sliding door', n: 2 }, W212: { h: 2400, sill: 0, kind: 'Swing door (alum)' },
  W213: { h: 1400, sill: 1000, kind: 'Awning' },
  D1: { h: 2100, sill: 0, kind: 'Internal swing door', paintLeaf: true },
  D2: { h: 2100, sill: 0, kind: 'Internal swing door (wet area)', paintLeaf: true },
  D3: { h: 2100, sill: 0, kind: 'Cavity sliding door', paintLeaf: true },
  D4: { h: 2700, sill: 0, kind: 'Entry door (external)', paintLeaf: true, external: true },
  D5: { h: 2400, sill: 0, kind: 'Sectional garage door (Deco battens)', paintLeaf: false },
  OPEN: { h: null, sill: 0, kind: '개구부(벽 없음)' },
};

// 층 레벨
export const LEVELS = [
  { id: 'B', name: 'Garage (지하)', rl: 6.0 },
  { id: 'G', name: 'GF (1층)', rl: 9.0 },
  { id: 'F', name: '1F (2층)', rl: 12.3 },
];

// 방 정의
// ceil: 'garage' | 'gfFront' | 'gfRear' | 'raked' | { fixed: mm }
// wet: true → 벽 타일(미도장), 천장만 도장
// ops: {id, x: 고정X, z:[from,to]} 또는 {id, z: 고정Z, x:[from,to]}
export const ROOMS = [
  // ───────── Garage ─────────
  {
    id: 'garage', name: 'Garage', level: 'B', floor: 6.0, ceil: 'garage',
    note: 'Dincel 벽 Render & Paint(가라지 측). 계단·창고 영역 포함.',
    noteEn: 'Dincel walls, render & paint (garage side). Includes the stair and store areas.',
    poly: [[10910, 6439], [17980, 6439], [17980, 12150], [12079, 12150], [12079, 11638], [10910, 11638]],
    ops: [{ id: 'D5', x: 17980, z: [6947, 11760] }],
  },
  // ───────── GF rear (RL 10.00) ─────────
  {
    id: 'ldk', name: 'Living / Dining / Kitchen', level: 'G', floor: 10.0, ceil: 'gfRear',
    poly: [[237, 237], [6109, 237], [6109, 4911], [5808, 4911], [5808, 6291], [6519, 6291], [6519, 10321],
      [5918, 10321], [5918, 12112], [3840, 12112], [3840, 7921], [2146, 7921], [2146, 4669], [237, 4669]],
    ops: [
      { id: 'W104', x: 6109, z: [830, 2040] },
      { id: 'OPEN', x: 6109, z: [2637, 3675], note: '계단(→1F) 개구' },
      { id: 'OPEN', x: 5808, z: [4911, 6202], note: '로비로 내려가는 계단' },
      { id: 'D2', x: 5918, z: [10421, 11321] },
      { id: 'W109', z: 12112, x: [4547, 5757] },
      { id: 'W108', x: 3840, z: [8869, 12002] },
      { id: 'W107', z: 7921, x: [2146, 3598] },
      { id: 'W106', x: 2146, z: [4911, 7921] },
      { id: 'W105', x: 237, z: [470, 4441] },
    ],
  },
  {
    id: 'stairA', name: 'Stair void (Living→1F)', level: 'G', floor: 10.0, extFloor: 9.0, ceil: { fixed: 2300 }, noCeiling: true, stair: true,
    wallFactor: 0.5, note: '계단 측벽(삼각형) — 면적 50% 반영, 근사치', noteEn: 'Stair side walls (triangular) — counted at 50%, approximate',
    poly: [[6198, 2637], [7950, 2637], [7950, 3675], [6198, 3675]],
    ops: [{ id: 'OPEN', x: 6198, z: [2637, 3675] }],
  },
  {
    id: 'ldy', name: 'Laundry', level: 'G', floor: 10.0, ceil: 'gfRear',
    note: '세탁실 벽은 도장으로 가정(타일 백스플래시 제외 시 끄기)', noteEn: 'Laundry walls assumed painted (untick if tiled)',
    poly: [[6608, 8382], [9017, 8382], [9017, 12112], [6007, 12112], [6007, 10410], [6608, 10410]],
    ops: [
      { id: 'D2', x: 6007, z: [10421, 11321] },
      { id: 'W110', z: 12112, x: [7070, 8039] },
    ],
  },
  // ───────── GF front (RL 9.00) ─────────
  {
    id: 'bathG', name: 'Bath (GF)', level: 'G', floor: 9.0, ceil: 'gfFront', wet: true,
    poly: [[6608, 6291], [9707, 6291], [9707, 8289], [6608, 8289]],
    ops: [{ id: 'D2', x: 9707, z: [7341, 8241] }],
  },
  {
    id: 'study', name: 'Study', level: 'G', floor: 9.0, ceil: 'gfFront',
    poly: [[7950, 2637], [10185, 2637], [10185, 4712], [7950, 4712]],
    ops: [
      { id: 'W103', z: 2637, x: [9347, 10075] },
      { id: 'W102', x: 10185, z: [2747, 3480] },
      { id: 'D3', z: 4712, x: [8666, 9487] },
    ],
  },
  {
    id: 'store', name: 'Storage (계단 하부)', nameEn: 'Storage (under stair)', level: 'G', floor: 9.0, ceil: 'gfFront',
    poly: [[6198, 3763], [7950, 3763], [7950, 4712], [6198, 4712]],
    ops: [{ id: 'OPEN', z: 4712, x: [6400, 7200], note: '수납 입구(도면상 문 없음)' }],
  },
  {
    id: 'lobby', name: 'Lobby / Entry Hall / Stair', level: 'G', floor: 9.0, ceil: 'gfFront',
    floorHole: [[10950, 6420], [11950, 6420], [11950, 9360], [10950, 9360]],
    poly: [[6109, 4801], [14266, 4801], [14266, 6710], [11989, 6710], [11989, 9360], [10909, 9360],
      [10909, 8289], [9796, 8289], [9796, 6202], [5808, 6202], [5808, 4911], [6109, 4911]],
    ops: [
      { id: 'D3', z: 4801, x: [8666, 9487] },
      { id: 'OPEN', z: 4801, x: [6400, 7200] },
      { id: 'W101', z: 4801, x: [10787, 11519] },
      { id: 'D4', x: 14266, z: [4911, 6121] },
      { id: 'W113', x: 11989, z: [7188, 8882] },
      { id: 'D1', z: 8289, x: [9900, 10800] },
      { id: 'D2', x: 9796, z: [7341, 8241] },
      { id: 'OPEN', x: 5808, z: [4911, 6202] },
    ],
  },
  {
    id: 'bed1', name: 'Bed 01 + WD', level: 'G', floor: 9.0, ceil: 'gfFront',
    poly: [[9106, 8382], [10816, 8382], [10816, 9360], [13305, 9360], [13305, 12112], [9106, 12112]],
    ops: [
      { id: 'D1', z: 8382, x: [9900, 10800] },
      { id: 'W112', x: 13305, z: [9711, 11760] },
      { id: 'W111', z: 12112, x: [9826, 10677] },
    ],
  },
  // ───────── 1F rear (RL 13.35) ─────────
  {
    id: 'master', name: 'Master Bed', level: 'F', floor: 13.35, ceil: 'raked',
    poly: [[2900, 97], [6397, 97], [6397, 2498], [6816, 2498], [6816, 4712], [2900, 4712]],
    ops: [
      { id: 'W205', x: 2900, z: [1621, 4420] },
      { id: 'W204', x: 6397, z: [830, 2040] },
      { id: 'D1', x: 6816, z: [3789, 4689] },
      { id: 'W206', z: 4712, x: [3598, 4796] },
      { id: 'D1', z: 4712, x: [5798, 6698] },
    ],
  },
  {
    id: 'wir', name: 'WIR', level: 'F', floor: 13.35, ceil: 'raked',
    poly: [[5097, 4809], [6816, 4809], [6816, 9859], [5097, 9859]],
    ops: [
      { id: 'D1', z: 4809, x: [5798, 6698] },
      { id: 'D2', x: 6816, z: [8429, 9329] },
      { id: 'W207', z: 9859, x: [5800, 6198] },
    ],
  },
  {
    id: 'ens', name: 'Ensuite', level: 'F', floor: 13.35, ceil: 'raked', wet: true, skylight: 1,
    poly: [[6909, 8382], [9017, 8382], [9017, 12251], [6447, 12251], [6447, 9948], [6909, 9948]],
    ops: [
      { id: 'D2', x: 6909, z: [8429, 9329] },
      { id: 'W208', x: 6447, z: [10160, 11760] },
      { id: 'W209', z: 12251, x: [7849, 8247] },
    ],
  },
  // ───────── 1F front (RL 12.30) ─────────
  {
    id: 'hall1', name: 'Hall / Stair landing (1F)', level: 'F', floor: 12.3, ceil: 'raked', skylight: 1,
    floorHole: [[6960, 2600], [8990, 2600], [8990, 3660], [6960, 3660]],
    poly: [[6909, 2498], [10329, 2498], [10329, 9271], [9106, 9271], [9106, 4712], [6909, 4712]],
    ops: [
      { id: 'W203', z: 2498, x: [9347, 10075] },
      { id: 'W202', x: 10329, z: [2747, 3480] },
      { id: 'D1', x: 10329, z: [7121, 8021] },
      { id: 'OPEN', x: 10329, z: [8162, 9271], note: 'Linen 수납' },
      { id: 'D1', z: 9271, x: [9150, 10046] },
      { id: 'D2', x: 9106, z: [5999, 6899] },
      { id: 'D1', x: 6909, z: [3789, 4689] },
    ],
  },
  {
    id: 'bath1', name: 'Bath (1F)', level: 'F', floor: 12.3, ceil: 'raked', wet: true, skylight: 1,
    poly: [[6909, 4801], [9017, 4801], [9017, 8289], [6909, 8289]],
    ops: [{ id: 'D2', x: 9017, z: [5999, 6899] }],
  },
  {
    id: 'bed3', name: 'Bed 03 + WD', level: 'F', floor: 12.3, ceil: 'raked',
    poly: [[10418, 4661], [14647, 4661], [14647, 8069], [13758, 8069], [13758, 8670], [10909, 8670], [10909, 8069], [10418, 8069]],
    ops: [
      { id: 'W201', z: 4661, x: [10787, 11519] },
      { id: 'W213', x: 14647, z: [4911, 6121] },
      { id: 'W212', x: 14647, z: [6858, 7758] },
      { id: 'D1', x: 10418, z: [7121, 8021] },
    ],
  },
  {
    id: 'bed2', name: 'Bed 02 + WD', level: 'F', floor: 12.3, ceil: 'raked',
    poly: [[9106, 9360], [10909, 9360], [10909, 8759], [13758, 8759], [13758, 12251], [9106, 12251]],
    ops: [
      { id: 'D1', z: 9360, x: [9150, 10046] },
      { id: 'W210', z: 12251, x: [9826, 10676] },
      { id: 'W211', x: 13758, z: [9419, 11619] },
    ],
  },
];

// 외곽선(외벽 외측면) — 렌더링 및 외부 도장 계산
export const OUTLINES = {
  B: { t: 200, finish: 'render', stoneFaces: ['+x'], pts: [[10711, 6240], [18230, 6240], [18230, 12349], [11880, 12349], [11880, 11841], [10711, 11841]] },
  G: { t: 240, finish: 'render', pts: [[0, 0], [6346, 0], [6346, 2400], [10427, 2400], [10427, 4559], [14508, 4559], [14508, 6951],
    [12226, 6951], [12226, 9119], [13547, 9119], [13547, 12349], [3598, 12349], [3598, 8272], [2036, 8272], [2036, 4911], [0, 4911]] },
  F: { t: 100, finish: 'cladding', pts: [[2798, 0], [6498, 0], [6498, 2400], [10427, 2400], [10427, 4559], [14749, 4559], [14749, 8170],
    [13856, 8170], [13856, 12349], [6346, 12349], [6346, 9961], [5000, 9961], [5000, 4809], [2798, 4809]] },
};

// 지붕 (CC-13 Roof plan) — Colorbond 지붕, Fascia/Gutter Colorbond(미도장), Eaves(처마 하부) 도장
export const ROOFS = {
  main: { name: 'Main roof (1F 위)', pts: [[2202, -601], [7100, -601], [7100, 1799], [11029, 1799], [11029, 3958], [16109, 3958],
    [16109, 12950], [5750, 12950], [5750, 10562], [4400, 10562], [4400, 5410], [2202, 5410]] },
  lower: { name: 'Lower roof (GF 후면·Verandah)', pts: [[-577, -600], [2202, -600], [2202, 5410], [4400, 5410], [4400, 10562],
    [5750, 10562], [5750, 12950], [2900, 12950], [2900, 8920], [-577, 8920]] },
};

// 발코니 (1F, RL 12.15) — Bed 03 남측 벽(X 14749) 바깥 + Bed 02 남측. 하부 소핏은 옵션
export const BALCONY = { pts: [[14749, 6574], [15807, 6574], [15807, 12349], [13856, 12349], [13856, 8170], [14749, 8170]], rl: 12.15 };
export const TERRACE = { pts: [[14508, 6300], [17900, 6300], [17900, 12349], [13547, 12349], [13547, 9119], [12226, 9119], [12226, 6951], [14508, 6951]], rl: 8.85 };
export const PORCH = { pts: [[14508, 4559], [16373, 4559], [16373, 6300], [14508, 6300]], rl: 8.85 };
export const VERANDAH = { pts: [[0, 4911], [2036, 4911], [2036, 8272], [3598, 8272], [3598, 12349], [237, 12349], [-300, 8920]], rl: 9.85 };

// 계단 (평면 CC-10/11/12, 단면 CC-32 기준 근사) — 견적에는 미포함, 표시용
// axis: 진행 방향 축, up: +1이면 좌표가 커지는 쪽으로 올라감
export const STAIRS = [
  { id: 'stGarage', name: 'Stair Garage→GF', level: 'B', x: [10950, 11950], z: [6420, 10689], axis: 'z', up: -1, rl: [6.0, 9.0], n: 17 },
  { id: 'stLiving', name: 'Stair Living→1F', level: 'G', x: [6198, 9017], z: [2690, 3620], axis: 'x', up: 1, rl: [10.0, 12.3], n: 13 },
  { id: 'st1F', name: 'Stair 1F (12.30→13.35)', level: 'F', x: [7400, 9017], z: [3720, 4650], axis: 'x', up: -1, rl: [12.3, 13.35], n: 6,
    landing: { x: [6909, 7400], z: [3720, 4700] } },
];

export const SKYLIGHT_AREA = 0.6 * 1.4; // m², 600x1400

// ───────── 외부 디테일 (입면도 CC-21~24, 평면 CC-11/12에서 측정) ─────────
// 1F 클래딩(AC) 하단 = 입면도의 AC/CW 경계 RL. 뒤쪽(X < rearX)은 13.12, 앞쪽은 11.80. Axon 홈 간격 400mm.
export const CLAD = { rearX: 6600, rearBottom: 13.12, frontBottom: 11.8, groove: 400 };

// 프라이버시 스크린 (TM: Deco 배튼, 목재 무늬 알루미늄 — 미도장). rl[1]='roof'면 지붕 하부까지
export const SCREENS = [
  { id: 'scrBal', level: 'F', name: '발코니 서측 스크린', a: [13880, 12300], b: [15536, 12300], rl: [12.15, 'roof'] },
  { id: 'scrTer', level: 'G', name: '테라스 서측 스크린', a: [13560, 12300], b: [15000, 12300], rl: [8.85, 11.8] },
  { id: 'scrW112', level: 'G', name: 'W112 슬라이딩 스크린', a: [13650, 10245], b: [13650, 11727], rl: [9.0, 11.7] },
  { id: 'scrLdy', level: 'G', name: '세탁실 출입구 스크린', a: [6357, 13490], b: [8373, 13490], rl: [8.0, 12.36] },
  { id: 'scrPorch', level: 'G', name: '포치 동측 스크린', a: [14520, 4620], b: [15000, 4620], rl: [9.85, 11.8] },
];

// 1m 유리 난간 (rl = 바닥 RL)
export const BALUSTRADES = [
  { level: 'F', a: [15780, 6600], b: [15780, 12300], rl: 12.15 },
  { level: 'G', a: [14508, 6300], b: [17900, 6300], rl: 8.85 },
  { level: 'G', a: [15000, 12300], b: [17900, 12300], rl: 8.85 },
  { level: 'G', a: [6350, 13380], b: [8160, 13380], rl: 9.85 },
];

// 1m 파라펫·낮은 벽 (미도장: 석재 또는 컬러 렌더)
export const PARAPETS = [
  { level: 'G', finish: 'stone', x: [17900, 18230], z: [6240, 12349], rl: [8.85, 9.85] },
  { level: 'G', finish: 'render', x: [8160, 8430], z: [12349, 13450], rl: [8.0, 10.85] },
  { level: 'G', finish: 'render', x: [14520, 16373], z: [4559, 4680], rl: [8.85, 9.85] },
];

// 현관 유리 캐노피 (RL 12.0)
export const CANOPY = { x: [14749, 15807], z: [4559, 6470], rl: 12.0 };

// 굴뚝 (Wt6A, 렌더) + 연통
export const CHIMNEY = { x: [2518, 3829], z: [-590, 0], rl: [9.7, 11.5], flue: { x: 3170, z: -295, r: 85, split: 13.0, top: 18.15 } };

// 발코니 날개벽·기둥벽 (평면 Wt4, 동측 입면 AC 표기 → 클래딩 양면 도장). rl = 바깥면 하단
export const WINGS = [
  { id: 'wingE', name: '발코니 동측 날개벽', x: [14749, 15807], z: [6470, 6574] },
  { id: 'pierSW', name: '발코니 남서 기둥벽', x: [15536, 15807], z: [12249, 12349] },
];

// 스카이라이트 600×1400 (1F 평면 "SKYLIGHT ABOVE")
export const SKYLIGHTS = [
  { room: 'bath1', x: [7749, 8349], z: [5855, 7252] },
  { room: 'hall1', x: [9393, 9993], z: [6702, 8099] },
  { room: 'ens', x: [7749, 8349], z: [9426, 10830] },
];

// 외부 계단·랜딩·기둥 (표시용)
export const EXT_STEPS = [
  { id: 'stPorch', name: '포치 → 보도', level: 'G', x: [16373, 18600], z: [4600, 6300], axis: 'x', up: -1, rl: [7.1, 8.85], n: 10 },
  { id: 'stLdy', name: '세탁실 랜딩 계단', level: 'G', x: [5600, 6350], z: [12349, 13360], axis: 'x', up: 1, rl: [9.4, 9.85], n: 3 },
];
export const LANDING = { pts: [[6350, 12349], [8160, 12349], [8160, 13400], [6350, 13400]], rl: 9.85 };
export const POSTS = [{ x: 190, z: 8310, s: 100, rl: 9.85 }];

// 다운파이프 Ø90 (평면 CC-11/12의 DP 표시 위치를 가까운 벽면에 맞춤). gx = 물을 받는 거터의 X, bot = 하단 RL(없으면 지반)
// 재질 표기가 없어 Fascia·Gutter와 같은 Colorbond(미도장)로 가정
export const DOWNPIPES = [
  { x: 6400, z: -130, roof: 'main', gx: 7100 },
  { x: 10495, z: 2520, roof: 'main', gx: 11029 },
  { x: 14460, z: 4430, roof: 'main', gx: 16109, bot: 8.85 },
  { x: -130, z: 250, roof: 'lower', gx: -577, bot: 9.85 },
  { x: 3470, z: 12120, roof: 'lower', gx: 2900, bot: 9.85 },
];

// 지형: 입면도(CC-23 West, CC-24 East) 지반선에서 읽은 [X, RL]. east = 동측면(Z ≤ zEast), west = 서측면(Z ≥ zWest), 그 사이는 선형 보간
export const SITE = {
  east: [[-3500, 9.85], [0, 9.75], [3830, 9.67], [6500, 9.0], [10440, 8.62], [12600, 8.46], [14000, 8.27], [16900, 7.7], [18600, 7.1], [19000, 7.0], [21500, 6.05]],
  west: [[-3500, 10.1], [-1100, 9.72], [1000, 9.4], [5600, 9.4], [7600, 8.15], [9000, 7.9], [14000, 7.26], [18230, 6.7], [21500, 6.0]],
  zEast: 4559, zWest: 12349,
  bounds: { x: [-3500, 21500], z: [-2500, 15000] },
  driveway: { x: [18230, 21300], z: [6240, 12349], rl: 6.0 },
  // 건물·외부 바닥·진입로를 합친 외곽선 — 지형에서 도려내는 부분
  cut: [[0, 0], [2518, 0], [2518, -590], [3829, -590], [3829, 0], [6346, 0], [6346, 2400], [10427, 2400], [10427, 4559], [16373, 4559],
    [16373, 6240], [21300, 6240], [21300, 12349], [8430, 12349], [8430, 13450], [5600, 13450], [5600, 12349], [237, 12349], [-300, 8920], [0, 4911]],
};
