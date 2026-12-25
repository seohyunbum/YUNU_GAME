import { TOUCH_SPRINT_THRESHOLD } from "../game/constants";
import { isInFrame, toggleFullscreen } from "../game/platform";

// 모바일 터치 컨트롤(가로 모드) — 좌 조이스틱(이동)·우측 드래그(시점)·화면 버튼(점프/공격/스킬/핫바/메뉴).
// 순수 표현+입력 리프(main.ts import 금지). 게임과는 좁은 콜백으로만 통신.
// 설계 정본: docs/mobile-support-design.md. 데스크톱 동작은 건드리지 않는다(터치 기기에서만 생성).

export interface TouchControlsCallbacks {
  setKey(code: string, pressed: boolean): void; // 이동/점프/달리기 → main 이 keys Set 조작(updateMovement 재사용)
  look(dx: number, dy: number): void; // 시점 드래그 px 델타 → main 이 감도 적용 후 rotateCameraByMouse
  interact(): void; // 공격/상호작용(데스크톱 좌클릭/E 와 동일 경로)
  useSkill(slot: 1 | 2 | 3): void;
  useItem(): void; // 선택한 핫바 아이템 사용(먹기·구급상자·설치·전직 아이템 등) — 데스크톱 숫자키 재사용분
  togglePanel(panel: "inventory" | "map" | "character"): void;
  saveGame(): void; // 데스크톱 Ctrl+S 와 동일 — 모바일은 save-controls 가 숨겨지므로 버튼으로 제공
  isPlaying(): boolean; // 게임 진행 중(타이틀/패널 아님)일 때만 조이스틱·시점 활성
  openParty(): void; // 인게임 파티 패널 열기(데스크톱 'O' 키 대체)
}

export interface TouchControlsHandle {
  destroy(): void;
}

const MOVE_DEADZONE = 0.35; // 조이스틱 정규화 벡터가 이 값을 넘어야 해당 방향 키 ON

// 조이스틱 정규화 벡터(nx,ny ∈ -1..1, 화면 아래가 +y)·크기(mag 0..1) → 이동 키 상태. (순수 — 테스트 가능)
// NaN/Infinity 입력(레이아웃 전 radius=0 등)은 모든 비교가 false 가 되어 "정지"로 안전하게 처리된다.
export function joystickKeyState(nx: number, ny: number, mag: number) {
  return {
    KeyW: ny < -MOVE_DEADZONE,
    KeyS: ny > MOVE_DEADZONE,
    KeyA: nx < -MOVE_DEADZONE,
    KeyD: nx > MOVE_DEADZONE,
    ShiftLeft: ny < -MOVE_DEADZONE && mag > TOUCH_SPRINT_THRESHOLD, // 앞으로 꽉 밀면 달리기
  };
}

function btn(label: string, cls: string): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = `touch-btn ${cls}`;
  b.textContent = label;
  b.setAttribute("aria-label", label);
  return b;
}

// 게임 시작/로딩(동기 ~5초) 오버레이 — 메시지를 먼저 그린 뒤(double-rAF) 무거운 작업 실행. 재탭은 오버레이가 차단. 데스크톱·모바일 공통.
export function runWithLoading(parent: HTMLElement, fn: () => void): void {
  if (parent.querySelector(".loading-overlay")) return; // 중복 시작 방지
  const overlay = document.createElement("div");
  overlay.className = "loading-overlay";
  overlay.innerHTML = '<div class="loading-box">⏳ 게임을 불러오는 중입니다…<br><small>잠시만 기다려 주세요 (약 5초)</small></div>';
  parent.append(overlay);
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      try {
        fn();
      } finally {
        overlay.remove();
      }
    }),
  );
}

// 설치물(제작대/제련대/분쇄기) 탭 시 사용/줍기 컨텍스트 선택창 — 터치 전용, 그 순간만 표시(상시 버튼 없음).
export function showStationChoice(parent: HTMLElement, onUse: () => void, onPickup: () => void, useLabel = "🔨 사용"): void {
  parent.querySelector(".station-choice")?.remove();
  const overlay = document.createElement("div");
  overlay.className = "station-choice";
  const make = (label: string, fn: () => void) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "station-choice-btn";
    b.textContent = label;
    b.addEventListener("touchstart", (e) => { e.preventDefault(); e.stopPropagation(); overlay.remove(); fn(); }, { passive: false });
    return b;
  };
  overlay.append(make(useLabel, onUse), make("✋ 줍기", onPickup));
  overlay.addEventListener("touchstart", (e) => { if (e.target === overlay) { e.preventDefault(); overlay.remove(); } }, { passive: false });
  parent.append(overlay);
}

// 인벤토리 슬롯 터치 액션 선택창(우클릭/드래그 대체) — 옮기기 / 설치(설치물일 때만) / 버리기 / 취소.
export function showSlotActionChoice(parent: HTMLElement, cb: { onMove: () => void; onUseOrPlace?: () => void; onDrop: () => void }): void {
  parent.querySelector(".station-choice")?.remove();
  const overlay = document.createElement("div");
  overlay.className = "station-choice";
  const make = (label: string, fn: () => void) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "station-choice-btn";
    b.textContent = label;
    b.addEventListener("touchstart", (e) => { e.preventDefault(); e.stopPropagation(); overlay.remove(); fn(); }, { passive: false });
    return b;
  };
  overlay.append(make("↔ 옮기기", cb.onMove));
  if (cb.onUseOrPlace) overlay.append(make("🪛 설치", cb.onUseOrPlace));
  overlay.append(make("🗑 버리기", cb.onDrop), make("✖ 취소", () => {}));
  overlay.addEventListener("touchstart", (e) => { if (e.target === overlay) { e.preventDefault(); overlay.remove(); } }, { passive: false });
  parent.append(overlay);
}

export interface TouchMenuItem {
  icon: string;
  label: string;
  hint?: string; // 있으면 아래 한 줄을 따로 차지하는 버튼(되돌리기 어려운 동작 — 다른 버튼과 떨어뜨린다)
  run: () => void;
}

// '메뉴' 창 — 자주 안 쓰는 버튼(저장·불러오기·파티·전체화면·새로시작)을 큰 버튼으로 모아 그 순간만 띄운다.
// click 으로 받는다: 누른 채 손가락을 밖으로 빼면 취소되고, 전체화면 요청도 click 이어야 브라우저가 허락한다.
export function showTouchMenu(parent: HTMLElement, items: TouchMenuItem[]): void {
  parent.querySelector(".touch-sheet")?.remove();
  const overlay = document.createElement("div");
  overlay.className = "touch-sheet";
  const box = document.createElement("div");
  box.className = "touch-sheet-box";
  const head = document.createElement("div");
  head.className = "touch-sheet-head";
  head.textContent = "메뉴";
  const make = (cls: string, icon: string, label: string, hint: string | undefined, run: () => void) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = cls;
    b.textContent = `${icon} ${label}`;
    if (hint) {
      const small = document.createElement("small");
      small.textContent = hint;
      b.append(small);
    }
    b.addEventListener("click", (e) => { e.stopPropagation(); overlay.remove(); run(); });
    return b;
  };
  head.append(make("touch-sheet-close", "✕", "닫기", undefined, () => {}));
  box.append(head, ...items.map((item) => make(`touch-sheet-btn${item.hint ? " wide" : ""}`, item.icon, item.label, item.hint, item.run)));
  overlay.append(box);
  overlay.addEventListener("click", (e) => { if (e.target === overlay) overlay.remove(); });
  parent.append(overlay);
}

// 디버그 HUD — URL 에 ?debug 있으면 FPS·프레임당 드로우콜 실시간 표시(WebGL draw 후킹). 모바일 실측용(콘솔 불필요).
export function initDebugHud(): void {
  if (document.getElementById("dbg-hud")) return;
  let calls = 0;
  const protos: any[] = [WebGLRenderingContext.prototype];
  if (typeof WebGL2RenderingContext !== "undefined") protos.push(WebGL2RenderingContext.prototype);
  for (const p of protos) {
    for (const m of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"]) {
      if (p[m] && !p[m].__dh) {
        const o = p[m];
        p[m] = function (this: unknown, ...args: unknown[]) { calls++; return (o as (...a: unknown[]) => unknown).apply(this, args); };
        p[m].__dh = true;
      }
    }
  }
  const hud = document.createElement("div");
  hud.id = "dbg-hud";
  hud.style.cssText = "position:fixed;top:2px;left:2px;z-index:99;background:rgba(0,0,0,.72);color:#3f6;font:bold 12px monospace;padding:3px 7px;border-radius:5px;white-space:pre;pointer-events:none";
  document.body.appendChild(hud);
  let f = 0, last = performance.now(), mx = 0, sum = 0, n = 0;
  (function tick() {
    const c = calls; calls = 0; f++; if (c > mx) mx = c; sum += c; n++;
    const t = performance.now();
    if (t - last >= 500) {
      hud.textContent = `FPS ${Math.round((f * 1000) / (t - last))}\ndraws ${Math.round(sum / n)} (max ${mx})`;
      f = 0; last = t; mx = 0; sum = 0; n = 0;
    }
    requestAnimationFrame(tick);
  })();
}

export function createTouchControls(parent: HTMLElement, cb: TouchControlsCallbacks): TouchControlsHandle {
  document.body.classList.add("touch-mode");
  if (new URLSearchParams(window.location.search).has("debug")) initDebugHud();

  // 시점 드래그 영역(우측 절반) — 버튼들 아래에 깔린다.
  const lookZone = document.createElement("div");
  lookZone.className = "touch-look";

  // 컨트롤 컨테이너 — pointer-events:none, 실제 컨트롤만 auto (빈 곳은 lookZone 으로 통과).
  const controls = document.createElement("div");
  controls.className = "touch-controls";

  const joystick = document.createElement("div");
  joystick.className = "touch-joystick";
  const stick = document.createElement("div");
  stick.className = "touch-stick";
  joystick.appendChild(stick);

  const actions = document.createElement("div");
  actions.className = "touch-actions";
  const attackBtn = btn("👊 공격", "touch-attack"); // 안내 문구의 '👊 버튼'과 같은 그림
  // 점프·사용·R/T/F 버튼 제거 — 사용은 핫바 탭(=사용), 스킬은 스킬바 아이콘 탭(skillBar.ts).
  actions.append(attackBtn);

  // 핫바는 기존 데스크톱 핫바(.hotbar)가 이미 탭(click) 가능 + 아이템 아이콘 표시 → 재사용. 별도 생성 안 함.

  const menu = document.createElement("div");
  menu.className = "touch-menu";
  const invBtn = btn("가방", "touch-menu-btn");
  const charBtn = btn("캐릭터", "touch-menu-btn"); // 캐릭터창(K) — 목걸이 착용·스탯 분배
  const moreBtn = btn("메뉴", "touch-menu-btn"); // 나머지(저장·불러오기·파티·전체화면·새로시작)는 메뉴 창으로 — 화면을 덜 가리고 크게 누른다
  menu.append(invBtn, charBtn, moreBtn); // '지도' 버튼 제거 — 미니맵 탭으로 지도 열기(minimap.ts onTap)

  controls.append(joystick, actions, menu);
  parent.append(lookZone, controls);

  // '다음 할 일' 안내를 퀘스트 카드 바로 아래 줄로 — 같은 세로 칸에 쌓이므로 글이 길어져도 서로 겹치지 않는다.
  const coach = parent.querySelector(".coach-beacon");
  const hudColumn = parent.querySelector(".right-hud-column");
  if (coach && hudColumn) hudColumn.append(coach);

  // ===== 입력 상태(스크래치 — 매 이동마다 할당 금지) =====
  let joystickId: number | null = null;
  let joystickCx = 0;
  let joystickCy = 0;
  let joystickRadius = 60;
  let lookId: number | null = null;
  let lookLastX = 0;
  let lookLastY = 0;
  const moveCodes = ["KeyW", "KeyA", "KeyS", "KeyD", "ShiftLeft"] as const;
  const moveState: Record<string, boolean> = { KeyW: false, KeyA: false, KeyS: false, KeyD: false, ShiftLeft: false };

  function setMove(code: string, on: boolean) {
    if (moveState[code] === on) return;
    moveState[code] = on;
    cb.setKey(code, on);
  }

  function clearMove() {
    for (const code of moveCodes) setMove(code, false);
  }

  function updateJoystick(clientX: number, clientY: number) {
    if (!cb.isPlaying()) {
      clearMove();
      stick.style.transform = "translate(0px, 0px)";
      return;
    }
    let dx = clientX - joystickCx;
    let dy = clientY - joystickCy;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, joystickRadius);
    if (dist > 0.0001) {
      dx = (dx / dist) * clamped;
      dy = (dy / dist) * clamped;
    }
    stick.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
    const nx = dx / joystickRadius; // -1..1
    const ny = dy / joystickRadius; // -1..1 (화면 아래가 +)
    const mag = clamped / joystickRadius;
    const ks = joystickKeyState(nx, ny, mag);
    setMove("KeyW", ks.KeyW);
    setMove("KeyS", ks.KeyS);
    setMove("KeyA", ks.KeyA);
    setMove("KeyD", ks.KeyD);
    setMove("ShiftLeft", ks.ShiftLeft);
  }

  function resetJoystick() {
    joystickId = null;
    stick.style.transform = "translate(0px, 0px)";
    clearMove();
  }

  // ===== 터치 이벤트 — 시작은 요소별, 이동/끝은 window 에서 식별자로 라우팅(멀티터치) =====
  const onJoystickStart = (e: TouchEvent) => {
    e.preventDefault();
    if (joystickId !== null) return;
    const t = e.changedTouches[0];
    joystickId = t.identifier;
    const rect = joystick.getBoundingClientRect();
    joystickCx = rect.left + rect.width / 2;
    joystickCy = rect.top + rect.height / 2;
    joystickRadius = rect.width / 2;
    updateJoystick(t.clientX, t.clientY);
  };

  const onLookStart = (e: TouchEvent) => {
    e.preventDefault();
    if (lookId !== null) return;
    const t = e.changedTouches[0];
    lookId = t.identifier;
    lookLastX = t.clientX;
    lookLastY = t.clientY;
  };

  const onWindowMove = (e: TouchEvent) => {
    let tracked = false; // 조이스틱/시점 터치가 움직일 때만 preventDefault → 패널 목록 스크롤은 방해 안 함
    for (let i = 0; i < e.changedTouches.length; i += 1) {
      const t = e.changedTouches[i];
      if (t.identifier === joystickId) {
        updateJoystick(t.clientX, t.clientY);
        tracked = true;
      } else if (t.identifier === lookId) {
        // 빠른 스와이프의 시점 점프 방지 — 한 이벤트당 델타를 ±100px 로 제한
        const dx = Math.max(-100, Math.min(100, t.clientX - lookLastX));
        const dy = Math.max(-100, Math.min(100, t.clientY - lookLastY));
        lookLastX = t.clientX;
        lookLastY = t.clientY;
        if (cb.isPlaying()) cb.look(dx, dy);
        tracked = true;
      }
    }
    if (tracked && e.cancelable) e.preventDefault();
  };

  const onWindowEnd = (e: TouchEvent) => {
    for (let i = 0; i < e.changedTouches.length; i += 1) {
      const id = e.changedTouches[i].identifier;
      if (id === joystickId) resetJoystick();
      else if (id === lookId) lookId = null;
    }
  };

  // 한 번만 발동하는 버튼(공격/스킬/핫바/메뉴) — touchstart 로 즉시 반응(클릭 300ms 지연 회피).
  const tap = (el: HTMLElement, fn: () => void) => {
    const handler = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      fn();
    };
    el.addEventListener("touchstart", handler, { passive: false });
    return () => el.removeEventListener("touchstart", handler);
  };

  joystick.addEventListener("touchstart", onJoystickStart, { passive: false });
  lookZone.addEventListener("touchstart", onLookStart, { passive: false });
  window.addEventListener("touchmove", onWindowMove, { passive: false });
  window.addEventListener("touchend", onWindowEnd, { passive: false });
  window.addEventListener("touchcancel", onWindowEnd, { passive: false });

  // 전체화면(주소창 숨김) — 메뉴 창의 버튼 + 첫 조작 터치 1회 자동(미지원은 무시). 오락실 앱 액자 안에서는 바깥 앱이 맡으므로 요청하지 않는다.
  let fsAuto = false;
  const autoFullscreen = () => {
    if (fsAuto || isInFrame() || document.fullscreenElement) return;
    fsAuto = true;
    void document.documentElement.requestFullscreen?.().catch(() => {});
  };
  lookZone.addEventListener("touchstart", autoFullscreen, { passive: true });
  joystick.addEventListener("touchstart", autoFullscreen, { passive: true });

  const cleanups = [
    tap(attackBtn, () => cb.interact()),
    tap(invBtn, () => cb.togglePanel("inventory")),
    tap(charBtn, () => cb.togglePanel("character")),
    tap(moreBtn, () => showTouchMenu(parent, [
      { icon: "💾", label: "저장", run: () => cb.saveGame() },
      // 불러오기·새로시작: 숨겨진 데스크톱 버튼 재사용(콜백/main.ts 무수정) — 새로시작은 onNewGame 의 확인창을 그대로 거친다
      { icon: "📂", label: "불러오기", run: () => (document.querySelector("[data-load-game]") as HTMLElement | null)?.click() },
      { icon: "👥", label: "파티", run: () => cb.openParty() },
      ...(isInFrame() ? [] : [{ icon: "⛶", label: document.fullscreenElement ? "전체화면 끄기" : "전체화면", run: toggleFullscreen }]),
      { icon: "🏠", label: "새로시작", hint: "첫 화면으로 돌아가요", run: () => (document.querySelector("[data-new-game]") as HTMLElement | null)?.click() },
    ])),
    () => {
      lookZone.removeEventListener("touchstart", autoFullscreen);
      joystick.removeEventListener("touchstart", autoFullscreen);
    },
  ];

  return {
    destroy() {
      joystick.removeEventListener("touchstart", onJoystickStart);
      lookZone.removeEventListener("touchstart", onLookStart);
      window.removeEventListener("touchmove", onWindowMove);
      window.removeEventListener("touchend", onWindowEnd);
      window.removeEventListener("touchcancel", onWindowEnd);
      for (const off of cleanups) off();
      if (coach) parent.append(coach);
      lookZone.remove();
      controls.remove();
      document.body.classList.remove("touch-mode");
    },
  };
}
