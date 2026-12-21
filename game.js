// ==================================================
// game.js — 게임 시스템
// (캐릭터/대사/거리 데이터는 story.js에 있다. story.js가 먼저 로드되어야 한다)
//
//   1. 설정값            7. 이벤트 재생
//   2. HTML 요소         8. 이상현상
//   3. 게임 상태         9. 승객 / 캐릭터 모습
//   4. 타이머·대기 관리  10. 엔딩
//   5. 시작 / 초기화     11. 저장 / 불러오기
//   6. 주행과 등장 순서  12. 화면·소리·조작 버튼
// ==================================================


// ==================================================
// 1. 설정값 (자주 바꿀 만한 것들)
// ==================================================

// 제한시간(타임어택) 스위치. true로 바꾸면 제한시간이 있는 이상현상
// (현재: 파로스의 라디오 5초)에서 시간 초과 시 실패 엔딩이 나온다.
const TIME_ATTACK_ENABLED = false;

// 동승 중인 이벤트에서 "달리는 것처럼" 보이게 할지.
// 보이는 것만 바뀌며, 이벤트 중에는 어느 쪽이든 실제 거리가 줄지 않는다.
const DRIVE_LOOK_DURING_EVENTS = true;

// 출발 ~ 도착까지의 전체 거리(km)
const TOTAL_DISTANCE = 466;

// 화면의 "남은 거리"에서 추가로 빼는 값 (목적지를 실제보다 가깝게 보이게 하는 왜곡)
const INITIAL_DISTANCE_OFFSET = 35;

const MAX_SPEED = 100;
const ACCELERATE_STEP = 10;
const BRAKE_STEP = 20;

// 일반 엔딩 후 "다시 시작"을 누르지 않고 기다리면 히든 엔딩으로 넘어가는 시간
const NORMAL_ENDING_WAIT_MS = 50000;

const BGM_MAX_VOLUME = 0.6;
const BGM_FADE_MS = 800;

// 화면에 잠깐 알림창을 띄울 제목들. 여기에 없는 제목은 showMessage를 불러도 뜨지 않는다.
const TOAST_TITLES = ["도착", "저장 완료", "저장 불가", "저장 실패", "불러오기 완료", "불러오기 실패"];
const TOAST_DURATION_MS = 800;

// 거리 기준이 바뀌어 예전 세이브와 호환되지 않으므로 새 이름을 쓴다
const SAVE_KEY = "hitchhikerSaveData_v4";
const SAVE_VERSION = 4;


// ==================================================
// 2. HTML 요소
// ==================================================

const byId = id => document.getElementById(id);

// 상태창 / 대화창
const distanceText = byId("distance");
const speedText = byId("speed");
const messageBox = byId("gameMessage");
const eventTitle = byId("eventTitle");
const message = byId("message");
const speaker = byId("speaker");
const dialogueText = byId("dialogueText");
const choices = byId("choices");

// 버튼
const startButton = byId("startButton");
const accelerator = byId("accelerator");
const brake = byId("brake");
const wiper = byId("wiper");
const radio = byId("radio");
const saveButton = byId("saveButton");
const loadButton = byId("loadButton");

// 화면 연출
const screenElement = byId("screen");
const speedLines = byId("speedLines");
const lightningFlash = byId("lightningFlash");
const blackout = byId("blackout");

// 소리
const bgm = byId("bgm");
const bellSound = byId("bellSound");
const thunder = byId("thunder");
const boom = byId("boom");
const gun = byId("gun");
const door = byId("door");
const start = byId("start");
const rad = byId("rad");

// 이상현상 이미지 (index.html의 id와 같다)
const EFFECT_IMAGES = ["liquid", "hand", "web", "snow", "moon", "sakura"];

// 엔딩 이미지
const ENDING_IMAGES = ["end_b", "end_p", "end_r", "end_a", "end_h"];

// 캐릭터 이미지. alt는 변한 모습 (파로스: 번개 이후 / 렌: 흑백 현상 동안)
const npcImages = npcs.map((_, i) => ({
  base: byId(`npc${i + 1}Image`),
  alt: byId(`npc${i + 1}Image2`)
}));


// ==================================================
// 3. 게임 상태
// ==================================================

// "title"    시작 전
// "driving"  주행 중 (실제 거리가 줄어드는 유일한 상태)
// "event"    대사·선택지·이상현상 진행 중 (거리 고정)
// "ending"   엔딩 진입
// "finished" 게임 끝
let gameState = "title";

// 출발 후 달린 거리(km). 0에서 시작해 TOTAL_DISTANCE까지 늘어난다.
let traveled = 0;

let speed = 0;

// 차가 멈춰 보이는지 (속도 표시·이동 효과·주행음에만 영향)
let carStopped = true;

// 화면의 남은 거리 표시: 공개 전에는 "???"
let distanceRevealed = false;
let distanceOffset = INITIAL_DISTANCE_OFFSET;

// 시동음은 처음 가속할 때 한 번만
let engineRunning = false;

// 이벤트 중에도 가속 페달을 쓸 수 있는지 (흑백 현상에서만 true)
let allowAccelerateDuringEvent = false;

// 지금 저장할 수 있는 선택지 화면인지
let choiceOnScreen = false;

// 차에 타고 있는 캐릭터 번호들
let passengers = [];

// 변한 모습(alt 이미지)으로 표시할 캐릭터 번호들
let altLooks = [];

// 지금 이벤트를 진행 중인 캐릭터 번호 (없으면 -1)
let activeNPCIndex = -1;

// 캐릭터별 진행 상태 (createNPCRuntime 참고)
let npcRuntime = [];

let gameTimer = null;

// 캐릭터 한 명의 초기 진행 상태. 쓰이는 곳: startGame
function createNPCRuntime() {
  return {
    triggered: false,   // 등장했는지
    finished: false,    // 모든 이벤트가 끝났는지
    eventIndex: 0,      // 다음에 재생할 이벤트 번호
    resumeAt: null,     // 이 거리(달린 km)에 도달하면 다음 이벤트 재생
    waitingFor: null,   // 이 번호의 캐릭터가 끝날 때까지 양보 중
    resumeGap: 0        // 양보가 끝난 뒤 더 달릴 거리
  };
}

function isGameOver() {
  return gameState === "ending" || gameState === "finished";
}


// ==================================================
// 4. 타이머·대기 관리
// 다시 시작하거나 불러올 때, 이전 진행에서 걸어둔 타이머와
// 버튼 대기가 남아 새 진행에 끼어들지 않도록 한곳에서 취소한다.
// ==================================================

const pendingCancels = new Set();

// 취소 가능한 setTimeout. 쓰이는 곳: 등장 연출, 번개, sleep, 제한시간, 히든 엔딩 대기
function later(fn, ms) {
  const id = setTimeout(() => {
    pendingCancels.delete(cancel);
    fn();
  }, ms);

  const cancel = () => {
    clearTimeout(id);
    pendingCancels.delete(cancel);
  };

  pendingCancels.add(cancel);
  return cancel;
}

// 걸려 있는 대기를 모두 취소. 쓰이는 곳: resetScene
function cancelAllPending() {
  [...pendingCancels].forEach(cancel => cancel());
}

// ms만큼 기다린다. 쓰이는 곳: 이상현상·암전 연출
function sleep(ms) {
  return new Promise(resolve => later(resolve, ms));
}

// 버튼이 눌릴 때까지 제한시간 없이 기다린다.
// 쓰이는 곳: 검은 액체·거미줄(와이퍼), 타임어택이 꺼져 있을 때의 라디오
function waitForButtonClick(button) {
  return new Promise(resolve => {
    const stop = () => {
      button.removeEventListener("click", onClick);
      pendingCancels.delete(stop);
    };
    const onClick = () => {
      stop();
      resolve("clicked");
    };

    button.addEventListener("click", onClick);
    pendingCancels.add(stop);
  });
}

// [타임어택] 제한시간 안에 버튼이 눌리면 "clicked", 넘기면 "timeout"을 돌려준다.
// TIME_ATTACK_ENABLED가 false면 제한시간 없이 기다리기만 한다.
// 쓰이는 곳: 파로스의 라디오 현상(story.js), anomalyKinds.ra
//
// 새로 추가하는 방법 (이상현상 action 안에서):
//   const result = await waitForButtonOrTimeout(wiper, 5000);
//   if (result === "timeout") {
//     triggerAnomalyBadEnding("이상현상", "실패했을 때의 문구");
//     return;
//   }
function waitForButtonOrTimeout(button, timeLimitMs) {
  if (!TIME_ATTACK_ENABLED) {
    return waitForButtonClick(button);
  }

  return new Promise(resolve => {
    const cancelTimer = later(() => {
      button.removeEventListener("click", onClick);
      pendingCancels.delete(stop);
      resolve("timeout");
    }, timeLimitMs);

    const stop = () => {
      cancelTimer();
      button.removeEventListener("click", onClick);
      pendingCancels.delete(stop);
    };
    const onClick = () => {
      stop();
      resolve("clicked");
    };

    button.addEventListener("click", onClick);
    pendingCancels.add(stop);
  });
}

// 속도를 from으로 낮춘 뒤, 플레이어가 goal까지 가속하면 해결된다.
// 이 동안에도 거리는 고정이며, 끝나면 원래 속도로 돌아간다.
// 쓰이는 곳: 렌의 흑백 현상
async function waitForAcceleration(from, goal, promptText) {
  const speedBefore = speed;

  speed = from;
  carStopped = false;
  allowAccelerateDuringEvent = true;
  showPrompt(promptText);
  updateStatus();

  while (speed < goal) {
    await waitForButtonClick(accelerator);
  }

  allowAccelerateDuringEvent = false;
  speed = speedBefore;
  updateStatus();
}


// ==================================================
// 5. 시작 / 초기화
// ==================================================

// 화면과 진행 중이던 연출을 모두 정리한다. 쓰이는 곳: startGame, loadGame
function resetScene() {
  cancelAllPending();
  clearInterval(gameTimer);

  allowAccelerateDuringEvent = false;
  activeNPCIndex = -1;

  startButton.style.display = "none";
  clearChoices();
  applyEffects([]);
  showEndingImage(null);
  blackout.classList.remove("on");
  stopSound(rad);
}

// 처음부터 시작한다. 쓰이는 곳: "운전 시작" / "다시 시작" 버튼
function startGame() {
  resetScene();

  gameState = "driving";
  traveled = 0;
  speed = 0;
  carStopped = false;
  distanceRevealed = false;
  distanceOffset = INITIAL_DISTANCE_OFFSET;
  engineRunning = false;
  passengers = [];
  altLooks = [];
  npcRuntime = npcs.map(createNPCRuntime);

  updateStatus();
  showDialogue("", "목적지까지 가야 한다.");

  gameTimer = setInterval(gameTick, 1000);
}


// ==================================================
// 6. 주행과 등장 순서
//
// 겹침 방지 규칙
//   - 한 번에 한 캐릭터만 "진행권"을 갖는다 (getStageOwner).
//   - 진행권을 가진 캐릭터가 있으면 다음 캐릭터는 등장하지 않는다.
//   - 파로스만 handover로 진행권을 넘겨서, 유우·렌과 함께 타 있는 동안
//     아무 이벤트도 일으키지 않는다.
//   - 이벤트 중(gameState === "event")에는 거리가 늘지 않는다.
// ==================================================

// 진행권을 가진 캐릭터 번호를 돌려준다 (없으면 -1).
// = 등장했고, 아직 안 끝났고, 다른 캐릭터에게 양보 중이 아닌 캐릭터
// 쓰이는 곳: getNextCheckpoint
function getStageOwner() {
  return npcRuntime.findIndex(rt => rt.triggered && !rt.finished && rt.waitingFor === null);
}

// 다음에 일어날 일과 그 거리를 돌려준다. 쓰이는 곳: gameTick
function getNextCheckpoint() {
  const owner = getStageOwner();

  if (owner !== -1) {
    return { at: npcRuntime[owner].resumeAt, run: () => playNPCEvents(owner) };
  }

  const next = npcRuntime.findIndex(rt => !rt.triggered);

  if (next !== -1) {
    return { at: npcs[next].appearAt, run: () => discoverNPC(next) };
  }

  return { at: TOTAL_DISTANCE, run: arriveAtDestination };
}

// 1초마다 실행: 달린 거리를 늘리고, 다음 지점에 닿으면 그 이벤트를 시작한다.
// 지점을 지나치지 않고 정확히 그 거리에서 멈추므로 속도와 관계없이 간격이 일정하다.
// 쓰이는 곳: startGame, loadGame의 타이머
function gameTick() {
  if (gameState !== "driving") {
    return;
  }

  const checkpoint = getNextCheckpoint();
  const moved = traveled + speed / 60;

  if (moved < checkpoint.at) {
    traveled = moved;
  } else {
    traveled = Math.max(traveled, checkpoint.at);
    checkpoint.run();
  }

  updateStatus();
}

// 캐릭터가 길가에 처음 등장: 차를 세우고 첫 이벤트를 시작한다.
// 쓰이는 곳: getNextCheckpoint
function discoverNPC(npcIndex) {
  npcRuntime[npcIndex].triggered = true;

  enterEvent(npcIndex, { stop: true });
  showMessage("히치하이커 발견", `${npcs[npcIndex].name}이(가) 길가에 서 있다.`);

  later(() => playNPCEvents(npcIndex), 500);
}

// 이벤트 상태로 들어간다 (이때부터 거리 고정). 속도 값은 그대로 두고 표시만 바꾼다.
// 쓰이는 곳: discoverNPC, playNPCEvents
function enterEvent(npcIndex, event) {
  gameState = "event";
  activeNPCIndex = npcIndex;
  carStopped = !DRIVE_LOOK_DURING_EVENTS || (event.stop ?? !passengers.includes(npcIndex));

  clearChoices();
  updateStatus();
}

// 이벤트를 끝내고 원래 속도로 주행을 재개한다.
// 쓰이는 곳: driveUntilNextEvent, handOver, finishNPC
function resumeDriving(text) {
  gameState = "driving";
  activeNPCIndex = -1;
  carStopped = false;

  clearChoices();
  showDialogue("", text);
  updateStatus();
}

// wait 이벤트: move km를 달린 뒤 다음 이벤트가 나오도록 예약한다.
// 쓰이는 곳: playNPCEvents
function driveUntilNextEvent(rt, event) {
  rt.resumeAt = Math.min(TOTAL_DISTANCE, traveled + event.move);
  resumeDriving(event.text);
}

// handover 이벤트: until 캐릭터가 끝날 때까지 진행권을 넘긴다.
// 쓰이는 곳: playNPCEvents (파로스 → 유우·렌)
function handOver(rt, event) {
  rt.waitingFor = event.until;
  rt.resumeGap = event.move;
  rt.resumeAt = null;
  resumeDriving(event.text);
}

// 캐릭터의 모든 이벤트가 끝났을 때. 이 캐릭터를 기다리던 캐릭터가 있으면 진행권을 돌려준다.
// 쓰이는 곳: playNPCEvents
function finishNPC(npcIndex) {
  npcRuntime[npcIndex].finished = true;

  npcRuntime.forEach(rt => {
    if (rt.waitingFor === npcIndex) {
      rt.waitingFor = null;
      rt.resumeAt = Math.min(TOTAL_DISTANCE, traveled + rt.resumeGap);
    }
  });

  resumeDriving("다음 사건까지 운전한다.");
}


// ==================================================
// 7. 이벤트 재생
// ==================================================

// 캐릭터의 이벤트를 차례대로 재생한다. wait/handover를 만나면 주행으로 돌아가고,
// 예약된 거리에 도달했을 때 gameTick이 다시 불러 이어서 재생한다.
// 쓰이는 곳: discoverNPC, getNextCheckpoint, loadGame
async function playNPCEvents(npcIndex) {
  const npc = npcs[npcIndex];
  const rt = npcRuntime[npcIndex];

  while (rt.eventIndex < npc.events.length) {
    const event = npc.events[rt.eventIndex];

    if (event.type === "wait" || event.type === "handover") {
      rt.eventIndex++;
      (event.type === "wait" ? driveUntilNextEvent : handOver)(rt, event);
      return;
    }

    enterEvent(npcIndex, event);

    switch (event.type) {
      case "dialogue":
        await playLines(event.lines ?? [event], npc.name);
        break;

      case "choice":
        await playChoice(event, npc);
        break;

      case "anomaly":
        await (event.action ? event.action() : runAnomaly(event));
        break;

      case "effect":
        event.action?.();
        break;
    }

    // 이벤트 도중 엔딩으로 넘어갔다면 더 진행하지 않는다
    if (isGameOver()) {
      return;
    }

    rt.eventIndex++;
  }

  finishNPC(npcIndex);
}

// 대사 여러 줄을 순서대로 재생. line.action은 그 줄에서 "다음"을 누른 직후 실행된다.
// 쓰이는 곳: dialogue 이벤트, 선택지의 답변, 이상현상 대사, 히든 엔딩
async function playLines(lines, defaultSpeaker = "") {
  for (const line of lines) {
    await waitForNext(line.speaker ?? defaultSpeaker, line.text);
    line.action?.();
  }
}

// 대사 한 줄과 "다음" 버튼을 보여주고, 눌릴 때까지 기다린다.
// 쓰이는 곳: playLines, story.js의 이상현상·작별 장면
function waitForNext(speakerName, text) {
  return new Promise(resolve => {
    showDialogue(speakerName, text);
    clearChoices();
    addChoice("다음", resolve);
  });
}

// choice 이벤트: 선택지를 보여주고, 고른 답변까지 재생한다. 이 화면에서는 저장할 수 있다.
// 쓰이는 곳: playNPCEvents
async function playChoice(event, npc) {
  showDialogue(npc.name, event.text);

  const picked = await pickOption(event.choices, true);

  if (picked.action) {
    await picked.action();
  } else {
    const replies = picked.replies ?? [{ text: picked.reply }];
    await playLines(replies, picked.speaker ?? npc.name);
  }
}

// 이상현상 도중에 쓰는 선택지 (저장 불가). 고른 쪽의 lines까지 재생한 뒤 끝난다.
// 쓰이는 곳: story.js의 이상현상 장면
async function waitForChoiceThen(promptText, options) {
  showDialogue("", promptText);

  const picked = await pickOption(options);
  await playLines(picked.lines);
}

// 선택지 버튼을 만들고, 고른 항목을 돌려준다. 쓰이는 곳: playChoice, waitForChoiceThen
function pickOption(options, canSave = false) {
  return new Promise(resolve => {
    clearChoices();
    choiceOnScreen = canSave;

    options.forEach(option => {
      addChoice(option.text, () => {
        clearChoices();
        resolve(option);
      });
    });
  });
}


// ==================================================
// 8. 이상현상
// ==================================================

// 간단한 이상현상 목록. story.js에 아래처럼 한 줄만 적으면 runAnomaly가 재생한다.
//   { type: "anomaly", kind: "blood", text: "첫 문구", dialogueLines: [{ speaker, text }] }
// (지금 스토리의 이상현상은 모두 action으로 직접 쓰여 있고, 이 목록은 새로 추가할 때를 위한 것)
//
//   effect : 켜고 끌 화면 효과     autoMs    : "다음" 없이 자동으로 넘어가는 시간
//   sound  : 재생할 소리           challenge : 눌러야 하는 버튼과 제한시간
const anomalyKinds = {
  bell: { sound: bellSound, autoMs: 2700 },
  bw: { effect: "bw" },
  lq: { effect: "liquid" },
  blood: { effect: "hand" },
  spider: { effect: "web" },
  nyx: { effect: "moon" },
  snowing: { effect: "snow" },
  he: { effect: "sakura" },
  ra: {
    sound: rad,
    challenge: { button: radio, limitMs: 5000, prompt: "라디오 버튼을 눌러 꺼야 한다!" },
    badEnding: { title: "이상현상", text: "치지직거리는 소리가 점점 커지더니, 정신이 아득해졌다." }
  }
};

// anomalyKinds에 등록된 이상현상 하나를 처음부터 끝까지 재생한다.
// 쓰이는 곳: playNPCEvents (action 없이 kind만 적은 anomaly 이벤트)
async function runAnomaly({ kind, text, dialogueLines = [] }) {
  const { effect, sound, autoMs, challenge, badEnding } = anomalyKinds[kind];

  if (sound) playSound(sound);
  if (effect) setEffect(effect, true);

  if (autoMs) {
    showPrompt(text);
    await sleep(autoMs);
  } else {
    await waitForNext("", text);
  }

  if (challenge) {
    showPrompt(challenge.prompt);
    const result = await waitForButtonOrTimeout(challenge.button, challenge.limitMs);
    stopSound(sound);

    if (result === "timeout") {
      if (effect) setEffect(effect, false);
      triggerAnomalyBadEnding(badEnding.title, badEnding.text);
      return;
    }
  }

  await playLines(dialogueLines);

  if (effect) setEffect(effect, false);
}

// [타임어택] 제한시간을 넘겼을 때의 실패 엔딩.
// 쓰이는 곳: 라디오 현상(story.js), runAnomaly — TIME_ATTACK_ENABLED가 true일 때만 도달
function triggerAnomalyBadEnding(title, text) {
  endDriving();
  showMessage(title, text);
  showDialogue("", text);
  addFinishButton();
}

// 화면 효과 하나를 켜고 끈다. name은 EFFECT_IMAGES 중 하나 또는 "bw"(흑백)
// 쓰이는 곳: story.js의 이상현상, runAnomaly, applyEffects
function setEffect(name, on) {
  if (name === "bw") {
    screenElement.classList.toggle("bw-filter", on);
  } else {
    byId(name).style.display = on ? "block" : "none";
  }
}

// 켜져 있는 효과 이름 목록. 쓰이는 곳: saveGame
function getActiveEffects() {
  const active = EFFECT_IMAGES.filter(name => byId(name).style.display === "block");
  return screenElement.classList.contains("bw-filter") ? [...active, "bw"] : active;
}

// 목록에 있는 효과만 켜고 나머지는 끈다. 쓰이는 곳: resetScene, loadGame
function applyEffects(names) {
  [...EFFECT_IMAGES, "bw"].forEach(name => setEffect(name, names.includes(name)));
}


// ==================================================
// 9. 승객 / 캐릭터 모습
// ==================================================

// 캐릭터를 차에 태운다. 쓰이는 곳: story.js의 탑승 대사
function addPassenger(npcIndex) {
  if (passengers.includes(npcIndex)) {
    return;
  }

  passengers.push(npcIndex);
  playSound(door, { rate: 1.5 });
  updateNPCImages();
}

// 캐릭터를 내린다. 쓰이는 곳: story.js의 작별 장면, specialEnding
function removePassenger(npcIndex) {
  passengers = passengers.filter(index => index !== npcIndex);
  playSound(door, { rate: 1.5 });
  npcs[npcIndex].onLeave?.();
  updateNPCImages();
}

// 변한 모습(alt 이미지)으로 바꾸거나 되돌린다.
// 쓰이는 곳: transformPharos, 렌의 흑백 현상(story.js)
function setAltLook(npcIndex, on) {
  altLooks = altLooks.filter(index => index !== npcIndex);
  if (on) altLooks.push(npcIndex);
  updateNPCImages();
}

// 번개가 치면서 파로스의 모습이 바뀐다 (이후 계속 유지). 쓰이는 곳: 파로스의 effect 이벤트
function transformPharos() {
  playSound(thunder);

  // 클래스를 뗐다 붙여 애니메이션을 처음부터 다시 재생
  lightningFlash.classList.remove("lightning-active");
  void lightningFlash.offsetWidth;
  lightningFlash.classList.add("lightning-active");

  // 화면이 번쩍이는 순간에 이미지 교체
  later(() => setAltLook(PHAROS, true), 120);
}

// 탑승 상태와 모습에 맞춰 캐릭터 이미지를 표시한다.
// 쓰이는 곳: 승객·모습이 바뀔 때, updateStatus
function updateNPCImages() {
  npcImages.forEach(({ base, alt }, index) => {
    const riding = passengers.includes(index);
    const changed = alt !== null && altLooks.includes(index);

    base.style.display = riding && !changed ? "block" : "none";
    if (alt) alt.style.display = riding && changed ? "block" : "none";
  });
}


// ==================================================
// 10. 엔딩
// ==================================================

// 주행을 완전히 멈추고 엔딩 상태로 바꾼다. 쓰이는 곳: 모든 엔딩
function endDriving() {
  gameState = "ending";
  clearInterval(gameTimer);
  speed = 0;
  carStopped = true;
  clearChoices();
  updateStatus();
}

// 엔딩 이미지 하나만 표시한다 (null이면 모두 숨김). 쓰이는 곳: 각 엔딩, resetScene
function showEndingImage(id) {
  ENDING_IMAGES.forEach(name => {
    byId(name).style.display = name === id ? "block" : "none";
  });
}

function showRestartButton() {
  startButton.textContent = "다시 시작";
  startButton.style.display = "block";
}

// "끝내기" 버튼 → "다시 시작" 버튼. 쓰이는 곳: 특수 엔딩, 실패 엔딩
function addFinishButton() {
  addChoice("끝내기", () => {
    gameState = "finished";
    clearChoices();
    showRestartButton();
  });
}

// 특수 엔딩: 캐릭터와 함께 내린다. 쓰이는 곳: 유우·렌·료지의 마지막 선택지(story.js)
function specialEnding(npcIndex, imageId) {
  endDriving();
  removePassenger(npcIndex);
  showEndingImage(imageId);
  showMessage("특수 엔딩", `${npcs[npcIndex].name}과(와) 함께 차에서 내렸다.`);
  addFinishButton();
}

// 일반 엔딩. "다시 시작"을 누르지 않고 기다리면 히든 엔딩으로 이어진다.
// 쓰이는 곳: 아이기스의 마지막 대사(story.js), arriveAtDestination
function normalEnding() {
  endDriving();
  gameState = "finished";

  showMessage("END", "목적지에 도착했다. 나는 답을 찾았다.");
  showDialogue("", "분명 이건 해피엔딩이라 불릴 수 있겠지.");
  showRestartButton();

  later(hiddenTrueEnding, NORMAL_ENDING_WAIT_MS);
}

// 히든 엔딩: 암전 → 대사(story.js의 HIDDEN_ENDING_LINES) → 엔딩 이미지.
// 쓰이는 곳: normalEnding의 대기 타이머
async function hiddenTrueEnding() {
  startButton.style.display = "none";

  await fadeBlack(true, 1000);
  await playLines(HIDDEN_ENDING_LINES);

  clearChoices();
  showEndingImage("end_h");
  await fadeBlack(false, 1000);

  showRestartButton();
}

// 모든 캐릭터의 이벤트가 끝난 뒤 도착 지점에 닿았을 때.
// 지금 스토리는 아이기스의 대사에서 엔딩으로 넘어가므로, 이벤트 구성을 바꿨을 때를 위한 안전장치다.
// 쓰이는 곳: getNextCheckpoint
function arriveAtDestination() {
  endDriving();
  showMessage("도착", "목적지에 도착했다.");
  showDialogue("", "차를 세웠다.");
  addChoice("끝내기", () => {
    clearChoices();
    normalEnding();
  });
}


// ==================================================
// 11. 저장 / 불러오기
// 주행 중이거나 choice 이벤트의 선택지가 떠 있을 때만 저장할 수 있다.
// ==================================================

// 쓰이는 곳: "저장" 버튼
function saveGame() {
  if (gameState !== "driving" && !choiceOnScreen) {
    showMessage("저장 불가", "운전 중이거나 선택지가 표시된 상태에서만 저장할 수 있습니다.");
    return;
  }

  const saveData = {
    version: SAVE_VERSION,
    gameState,
    traveled,
    speed,
    distanceRevealed,
    distanceOffset,
    passengers,
    altLooks,
    activeNPCIndex,
    npcRuntime,
    effects: getActiveEffects()
  };

  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(saveData));
    showMessage("저장 완료", "현재 진행 상황이 저장되었습니다.");
    updateLoadButtonState();
  } catch (e) {
    showMessage("저장 실패", "저장하는 중 오류가 발생했습니다.");
  }
}

// 저장 데이터를 읽고 형식을 확인한다. 문제가 있으면 이유를 error로 돌려준다.
// 쓰이는 곳: loadGame
function readSaveData() {
  const raw = localStorage.getItem(SAVE_KEY);

  if (!raw) {
    return { error: "저장된 데이터가 없습니다." };
  }

  let data;

  try {
    data = JSON.parse(raw);
  } catch (e) {
    return { error: "저장 데이터가 손상되었습니다." };
  }

  const valid =
    data?.version === SAVE_VERSION &&
    typeof data.traveled === "number" &&
    Array.isArray(data.passengers) &&
    Array.isArray(data.npcRuntime) &&
    data.npcRuntime.length === npcs.length;

  return valid ? { data } : { error: "저장 데이터 형식이 올바르지 않습니다." };
}

// 쓰이는 곳: "불러오기" 버튼
function loadGame() {
  const { data, error } = readSaveData();

  if (error) {
    showMessage("불러오기 실패", error);
    return;
  }

  resetScene();

  traveled = data.traveled;
  speed = data.speed;
  distanceRevealed = data.distanceRevealed;
  distanceOffset = data.distanceOffset;
  passengers = data.passengers;
  altLooks = data.altLooks;
  npcRuntime = data.npcRuntime;

  // 이미 달리던 상태였다면 시동음이 다시 나오지 않게
  engineRunning = speed > 0;

  applyEffects(data.effects);

  if (data.gameState === "event") {
    // 선택지 화면에서 저장했으므로 같은 선택지를 다시 띄운다
    playNPCEvents(data.activeNPCIndex);
  } else {
    resumeDriving("운전을 다시 이어간다.");
    showMessage("불러오기 완료", "저장된 지점부터 다시 시작합니다.");
  }

  gameTimer = setInterval(gameTick, 1000);
}

// 저장 데이터가 있을 때만 불러오기 버튼을 켠다. 쓰이는 곳: 페이지 로드, saveGame
function updateLoadButtonState() {
  loadButton.disabled = !localStorage.getItem(SAVE_KEY);
}


// ==================================================
// 12. 화면·소리·조작 버튼
// ==================================================

// ---------- 상태 표시 ----------

// 속도·남은 거리·이동 효과·주행음·캐릭터 이미지를 현재 상태에 맞춘다.
// 쓰이는 곳: 상태가 바뀌는 거의 모든 곳
function updateStatus() {
  const visibleSpeed = carStopped ? 0 : speed;
  const remaining = TOTAL_DISTANCE - traveled - distanceOffset;

  speedText.textContent = Math.round(visibleSpeed);
  distanceText.textContent = distanceRevealed ? Math.max(0, Math.ceil(remaining)) : "???";

  updateSpeedLines(visibleSpeed);
  setBGM(visibleSpeed > 0);
  updateNPCImages();
}

// 속도에 따라 창밖이 흐르는 효과를 조절한다. 쓰이는 곳: updateStatus
function updateSpeedLines(visibleSpeed) {
  const intensity = Math.min(visibleSpeed / MAX_SPEED, 1);
  const moving = visibleSpeed > 0;

  speedLines.style.opacity = moving ? 0.15 + intensity * 0.5 : 0;
  speedLines.style.animationDuration = moving ? `${Math.max(0.15, 0.6 - intensity * 0.45)}s` : "0s";
}

// 남은 거리 "???"를 실제 숫자로 공개한다. 쓰이는 곳: 료지와의 작별
function revealDistance() {
  distanceRevealed = true;
  updateStatus();
}

// 남은 거리의 왜곡 값을 바꾼다. 쓰이는 곳: 아이기스의 달 현상 이후
function setDistanceOffset(offset) {
  distanceOffset = offset;
  updateStatus();
}

// ---------- 대화창 / 선택지 / 알림 ----------

function showDialogue(speakerName, text) {
  speaker.textContent = speakerName;
  dialogueText.textContent = text;
}

// 버튼 없이 안내 문구만 보여준다. 쓰이는 곳: 와이퍼·라디오·가속으로 해결하는 이상현상
function showPrompt(text) {
  showDialogue("", text);
  clearChoices();
}

function addChoice(text, action) {
  const button = document.createElement("button");
  button.textContent = text;
  button.addEventListener("click", action);
  choices.appendChild(button);
}

function clearChoices() {
  choices.innerHTML = "";
  choiceOnScreen = false;
}

let toastTimer = null;

// 게임 화면 위에 알림창을 잠깐 띄운다. TOAST_TITLES에 있는 제목만 실제로 보인다.
// 쓰이는 곳: 저장/불러오기, 도착
function showMessage(title, text) {
  if (!TOAST_TITLES.includes(title)) {
    return;
  }

  eventTitle.textContent = title;
  message.textContent = text;
  messageBox.classList.remove("toast-hidden");

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => messageBox.classList.add("toast-hidden"), TOAST_DURATION_MS);
}

// ---------- 암전 ----------

// on=true: 어두워짐, false: 밝아짐. 쓰이는 곳: 달 현상(story.js), 히든 엔딩
function fadeBlack(on, ms = 800) {
  blackout.style.transition = `opacity ${ms}ms`;
  blackout.classList.toggle("on", on);
  return sleep(ms);
}

// ---------- 소리 ----------

// 효과음을 처음부터 재생한다. 재생에 실패해도 게임은 계속된다.
// 쓰이는 곳: 문·번개·총격·종·라디오·시동음
function playSound(audio, { volume = 1, rate = 1, loop = false, stopAfter = 0 } = {}) {
  audio.currentTime = 0;
  audio.volume = volume;
  audio.playbackRate = rate;
  audio.loop = loop;
  audio.play().catch(() => {});

  if (stopAfter) {
    setTimeout(() => audio.pause(), stopAfter);
  }
}

function stopSound(audio) {
  audio.pause();
  audio.loop = false;
}

let bgmOn = false;
let bgmFadeTimer = null;

// 주행음을 켜고 끈다 (서서히). 차가 달리는 것처럼 보일 때만 켜진다. 쓰이는 곳: updateStatus
function setBGM(on) {
  if (on === bgmOn) {
    return;
  }

  bgmOn = on;

  if (!on) {
    fadeBGM(0, () => bgm.pause());
    return;
  }

  if (bgm.paused) {
    bgm.volume = 0;
  }

  // 브라우저가 자동재생을 막으면 다음 updateStatus에서 다시 시도한다
  bgm.play()
    .then(() => bgmOn && fadeBGM(BGM_MAX_VOLUME))
    .catch(() => { bgmOn = false; });
}

// 주행음 볼륨을 목표값까지 서서히 바꾼다. 쓰이는 곳: setBGM
function fadeBGM(targetVolume, onDone) {
  const steps = 20;
  const from = bgm.volume;
  let step = 0;

  clearInterval(bgmFadeTimer);

  bgmFadeTimer = setInterval(() => {
    step++;
    bgm.volume = Math.max(0, Math.min(1, from + (targetVolume - from) * (step / steps)));

    if (step >= steps) {
      clearInterval(bgmFadeTimer);
      onDone?.();
    }
  }, BGM_FADE_MS / steps);
}

// ---------- 조작 버튼 ----------

accelerator.addEventListener("click", () => {
  if (gameState !== "driving" && !allowAccelerateDuringEvent) {
    return;
  }

  if (!engineRunning) {
    engineRunning = true;
    playSound(start);
  }

  speed = Math.min(MAX_SPEED, speed + ACCELERATE_STEP);
  showMessage("운전 중", "가속 페달을 밟았다.");
  updateStatus();
});

brake.addEventListener("click", () => {
  if (gameState !== "driving") {
    return;
  }

  speed = Math.max(0, speed - BRAKE_STEP);
  showMessage("운전 중", "브레이크를 밟았다.");
  updateStatus();
});

// 와이퍼·라디오로 이상현상을 해결하는 처리는 waitForButtonClick / waitForButtonOrTimeout이 맡는다
wiper.addEventListener("click", () => {
  if (gameState === "driving") {
    showMessage("와이퍼", "와이퍼가 움직였다.");
  }
});

radio.addEventListener("click", () => {
  if (gameState === "driving") {
    showMessage("라디오", "치직... 치직...");
  }
});

startButton.addEventListener("click", startGame);
saveButton.addEventListener("click", saveGame);
loadButton.addEventListener("click", loadGame);

updateLoadButtonState();
