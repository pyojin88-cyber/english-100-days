import { dayProgress, initialProgress, isUnlocked, resolveInitialDay, sanitizeProgress, updateProgress } from "./logic.js";

const main = document.querySelector("#view");
const toast = document.querySelector("#toast");
const preview = document.querySelector("#preview");
const nav = [...document.querySelectorAll("nav button")];
const storageKey = "english-100-days-v1";

let progress = initialProgress();

let days, lesson, quiz;
let view = "study";
let showPronunciation = true;
let showMeaning = true;
let speed = 1;
let confirmReset = false;
let chapter;
let toastTimer;
let playback;
let activeId;
let sequence = false;
const audio = new Audio();

function save(next) {
  progress = next;
  try {
    localStorage.setItem(storageKey, JSON.stringify(progress));
  } catch {
    // In-memory progression is already updated.
  }
}

function notify(message) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toastTimer = setTimeout(() => { toast.textContent = ""; }, 4200);
}

function node(tag, content, className) {
  const element = document.createElement(tag);
  if (content !== undefined) element.textContent = content;
  if (className) element.className = className;
  return element;
}

function button(label, action, className) {
  const element = node("button", label, className);
  element.type = "button";
  element.addEventListener("click", action);
  return element;
}

const iconPaths = {
  play: "M9 5l11 7-11 7z",
  stop: "M7 7h10v10H7z",
  check: "m5 12 5 5L19 7",
  lock: "M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5z",
  arrow: "m9 6 6 6-6 6",
  close: "m6 6 12 12M6 18 18 6",
};

function icon(name) {
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(namespace, "path");
  path.setAttribute("d", iconPaths[name]);
  svg.append(path);
  return svg;
}

function audioControl(control, playing, start, stop) {
  control.replaceChildren(icon(playing ? "stop" : "play"), playing ? stop : start);
}

function progressBar(value, max, label) {
  const bar = node("progress");
  bar.max = max;
  bar.value = value;
  bar.setAttribute("aria-label", label);
  return bar;
}

function hero(title, subtitle, badge) {
  const header = node("header", undefined, "hero");
  if (badge) header.append(node("span", badge, "badge"));
  header.append(node("h1", title));
  if (subtitle) header.append(node("p", subtitle, "muted"));
  main.append(header);
  return header;
}

function navigate(next, day = lesson.day) {
  if (!isUnlocked(progress, day)) return;
  stopAudio();
  if (day !== lesson.day) quiz = newQuiz();
  else if (view === "quiz" && next !== "quiz" && quiz.answer !== null &&
    quiz.index + 1 === lesson.passRule.quizCount) {
    quiz.index++;
    quiz.answer = null;
  }
  lesson = days[day - 1];
  confirmReset = false;
  view = next;
  render();
  window.scrollTo(0, 0);
  main.focus({ preventScroll: true });
}

function render() {
  main.replaceChildren();
  for (const item of nav) {
    if (item.dataset.view === view) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  }
  if (view === "roadmap") renderRoadmap();
  else if (!lesson.ready) {
    hero(`Day ${lesson.day} 준비 중`, `${lesson.day - 1}일차 통과 완료!`, `DAY ${lesson.day}`);
    main.append(button("100일 로드맵 보기", () => navigate("roadmap"), "primary"));
    appendNextLesson();
  } else if (view === "quiz") renderQuiz();
  else renderStudy();
}

function remaining() {
  return Math.max(0, lesson.passRule.minListened - dayProgress(progress, lesson.day).listened.length);
}

function syncStudy() {
  const status = dayProgress(progress, lesson.day);
  for (const card of main.querySelectorAll("[data-sentence]")) {
    const active = card.dataset.sentence === activeId;
    const listened = status.listened.includes(card.dataset.sentence);
    card.dataset.playing = active;
    card.dataset.listened = listened;
    card.querySelector(".play-label").textContent = active ? "재생 중지" : listened ? "다시 듣기 · 듣기 완료" : "문장 듣기";
  }
  const pill = main.querySelector(".listen-pill");
  if (!pill) return;
  const quizStatus = status.bestQuizScore >= lesson.passRule.minQuizCorrect ? "통과" : "미완료";
  pill.textContent = `듣기 ${status.listened.length}/${lesson.passRule.minListened}`;
  main.querySelector(".quiz-pill").textContent = `퀴즈 ${quizStatus}`;
  main.querySelector(".study-progress").value = status.listened.length;
  audioControl(main.querySelector(".sequence"), sequence, "대화 전체 듣기", "전체 듣기 중지");
}

function stopAudio() {
  sequence = false;
  playback?.abort();
  playback = undefined;
  activeId = undefined;
  if (lesson?.ready && view === "study") syncStudy();
  syncQuizAudio();
}

function syncQuizAudio() {
  const control = main.querySelector(".quiz-audio");
  if (control) audioControl(control, activeId, "문제 음성 듣기", "문제 음성 중지");
}

async function playLines(lines, countListening, playAll = false) {
  stopAudio();
  const controller = new AbortController();
  playback = controller;
  sequence = playAll;
  try {
    for (const line of lines) {
      audio.src = line.audio;
      audio.playbackRate = speed;
      activeId = line.id;
      if (view === "study") syncStudy();
      syncQuizAudio();
      const result = await new Promise(resolve => {
        let settled = false;
        const finish = value => {
          if (settled) return;
          settled = true;
          controller.signal.removeEventListener("abort", cancel);
          audio.onended = audio.onerror = audio.onplaying = null;
          audio.pause();
          resolve(value);
        };
        const cancel = () => finish("cancelled");
        controller.signal.addEventListener("abort", cancel, { once: true });
        audio.onended = () => finish("ended");
        audio.onerror = () => finish("error");
        audio.onplaying = () => {
          if (!countListening) return;
          save(updateProgress(progress, lesson, { listenedId: line.id }));
          syncStudy();
        };
        audio.play().catch(error => finish(error.name === "NotAllowedError" ? "blocked" : "error"));
      });
      if (result === "cancelled") break;
      if (result !== "ended") {
        notify(result === "blocked"
          ? "브라우저 자동재생이 차단됐어요. 문장을 한 번 더 눌러 주세요."
          : "음성 파일을 불러오지 못했어요.");
        break;
      }
    }
  } finally {
    if (playback === controller) stopAudio();
  }
}

function sentenceCard(line, index) {
  const character = lesson.characters[line.speaker];
  const card = button(undefined, () => {
    if (activeId === line.id) stopAudio();
    else playLines([line], true);
  }, "sentence");
  card.dataset.sentence = line.id;
  if (index === undefined) card.dataset.speaker = line.speaker;
  const marker = index === undefined ? node("img") : node("span", dayNumber(index + 1), "expression-number");
  if (index === undefined) {
    marker.src = character.avatar;
    marker.alt = "";
  }
  const words = node("span");
  if (index === undefined) words.append(node("small", character.name, "speaker"));
  appendPhrase(words, line, showPronunciation, showMeaning);
  if (line.tip) {
    const tip = node("span", undefined, "tip");
    tip.append(node("b", "실전 팁"), " ", line.tip);
    words.append(tip);
  }
  const play = node("span", undefined, "play-state");
  play.setAttribute("aria-hidden", "true");
  play.append(icon("play"), icon("check"), node("span", undefined, "equalizer"));
  card.append(marker, words, play, node("span", undefined, "sr-only play-label"));
  return card;
}

function appendPhrase(words, line, pronunciation = true, meaning = true) {
  const english = node("strong", line.en);
  english.lang = "en";
  words.append(english);
  if (pronunciation) words.append(node("small", line.pronunciation, "pronunciation"));
  if (meaning) words.append(node("small", line.ko, "meaning"));
}

function renderStudy() {
  const header = hero(lesson.theme, lesson.subtitle, `DAY ${lesson.day} · ${lesson.category}`);
  const bar = progressBar(0, lesson.passRule.minListened, "문장 듣기 진도");
  bar.className = "study-progress";
  const metrics = node("div", undefined, "metrics");
  metrics.append(node("span", undefined, "pill listen-pill"), node("span", undefined, "pill quiz-pill"));
  header.append(metrics, bar);
  const controls = node("div", undefined, "controls");
  for (const [label, enabled, toggle] of [
    ["한글 발음", showPronunciation, () => { showPronunciation = !showPronunciation; }],
    ["한국어 뜻", showMeaning, () => { showMeaning = !showMeaning; }],
    ["0.75x", speed === .75, () => { speed = speed === 1 ? .75 : 1; }],
  ]) {
    const control = button(label === "0.75x" ? `${speed.toFixed(speed === 1 ? 1 : 2)}x` : label, () => {
      if (label === "0.75x") stopAudio();
      toggle();
      render();
      main.querySelectorAll(".controls button")[index].focus();
    });
    const index = controls.children.length;
    control.setAttribute("aria-pressed", String(enabled));
    if (label === "0.75x") control.setAttribute("aria-label", "느린 재생 0.75배");
    controls.append(control);
  }
  controls.append(button("대화 전체 듣기", () => {
    if (sequence) stopAudio();
    else playLines(lesson.dialogue, true, true);
  }, "sequence"));
  main.append(controls);
  for (const [title, lines, numbered] of [["오늘의 대화", lesson.dialogue, false], ["핵심 표현", lesson.expressions, true]]) {
    const cards = node("div", undefined, "cards");
    cards.append(...lines.map((line, index) => sentenceCard(line, numbered ? index : undefined)));
    main.append(node("h2", title), cards);
  }
  main.append(button("통과 테스트 하러 가기", () => navigate("quiz"), "primary"));
  appendNextLesson();
  syncStudy();
}

function appendNextLesson() {
  const next = days[lesson.day];
  if (next) {
    main.append(node("h2", "다음 학습 미리보기"), dayCard(next, true));
  }
}

function newQuiz() {
  return { index: 0, score: 0, chips: [], answer: null };
}

function renderQuiz() {
  const { minListened, minQuizCorrect, quizCount } = lesson.passRule;
  const status = dayProgress(progress, lesson.day);
  const finalDay = lesson.day === days.length;
  const quizPassed = status.bestQuizScore >= minQuizCorrect;
  hero("통과 테스트", `듣기 ${minListened}문장 · 퀴즈 ${quizCount}문제 중 ${minQuizCorrect}문제 정답`, `DAY ${lesson.day}`);
  if (quiz.index === quizCount || ((status.passed || (finalDay && quizPassed)) &&
    quiz.index === 0 && quiz.answer === null && !quiz.chips.length)) {
    const result = node("section", undefined, status.passed ? "panel celebration" : "panel");
    const passedTitle = finalDay ? "🎉 100일의 기적 완주 축하해요!" : `Day ${lesson.day} 통과!`;
    result.append(node("h2", status.passed ? passedTitle : "테스트 결과"));
    if (quiz.index === quizCount) result.append(node("p", `이번 점수 ${quiz.score}/${quizCount}`));
    result.append(node("p", `최고 점수 ${status.bestQuizScore}/${quizCount}`));
    if (status.passed && finalDay) {
      result.append(button("100일 로드맵 보기", () => navigate("roadmap"), "primary"));
    } else if (status.passed) {
      result.append(button(`Day ${lesson.day + 1}로 이동`, () => navigate("study", lesson.day + 1), "primary"));
    } else if (quizPassed) {
      const goal = finalDay ? "100일 완주예요!" : `Day ${lesson.day + 1}가 열려요`;
      result.append(node("p", `퀴즈 통과! 남은 문장 ${remaining()}개만 더 들으면 ${goal}`));
      result.append(button("오늘 학습으로 돌아가기", () => navigate("study"), "primary"));
    } else {
      result.append(node("p", `통과하려면 듣기 ${minListened}문장과 퀴즈 ${minQuizCorrect}점이 필요해요.`));
      result.append(button("다시 풀기", () => { quiz = newQuiz(); refreshQuiz(); }, "primary"));
    }
    main.append(result);
    return;
  }

  const question = lesson.quiz[quiz.index];
  const panel = node("section", undefined, "panel");
  panel.append(node("small", `문제 ${quiz.index + 1} / ${quizCount}`), node("h2", question.prompt));
  if (question.listen) {
    const line = [...lesson.dialogue, ...lesson.expressions].find(item => item.id === question.listen);
    const control = button(undefined, () => {
      if (activeId) stopAudio();
      else playLines([line], false);
    }, "secondary quiz-audio");
    audioControl(control, activeId, "문제 음성 듣기", "문제 음성 중지");
    panel.append(control);
  }
  if (question.type === "choice") {
    const choices = node("div", undefined, "choices");
    for (const option of question.options) {
      const choice = button(option, () => submitAnswer(option));
      choice.disabled = quiz.answer !== null;
      if (quiz.answer !== null && option === question.answer) choice.className = "correct";
      choices.append(choice);
    }
    panel.append(choices);
  } else {
    const answer = node("div", undefined, "answer chips");
    answer.setAttribute("aria-label", "고른 단어");
    if (!quiz.chips.length) answer.append(node("small", "아래 단어를 순서대로 눌러 주세요."));
    for (const index of quiz.chips) {
      const chip = button(question.options[index], () => {
        quiz.chips = quiz.chips.filter(item => item !== index);
        refreshQuiz(`.chips [data-chip="${index}"]`);
      });
      chip.disabled = quiz.answer !== null;
      answer.append(chip);
    }
    const pool = node("div", undefined, "chips");
    for (const [index, word] of question.options.entries()) {
      const chip = button(word, () => {
        quiz.chips.push(index);
        refreshQuiz(".chips button:not(:disabled), .check-answer:not(:disabled)");
      });
      chip.dataset.chip = index;
      chip.disabled = quiz.chips.includes(index) || quiz.answer !== null;
      pool.append(chip);
    }
    const check = button("정답 확인", () => {
      submitAnswer(quiz.chips.map(index => question.options[index]).join(" "));
    }, "secondary check-answer");
    check.disabled = quiz.chips.length !== question.options.length;
    panel.append(answer, pool);
    if (quiz.answer === null) panel.append(check);
  }
  if (quiz.answer !== null) {
    const expected = Array.isArray(question.answer) ? question.answer.join(" ") : question.answer;
    const correct = quiz.answer === expected;
    const feedback = node("p", correct ? "정답이에요!" : `정답은 ${expected}`, `feedback ${correct ? "correct" : "incorrect"}`);
    feedback.tabIndex = -1;
    panel.append(feedback);
    panel.append(button(quiz.index + 1 === quizCount ? "결과 보기" : "다음 문제", () => {
      stopAudio();
      quiz.index++;
      quiz.answer = null;
      quiz.chips = [];
      refreshQuiz();
    }, "primary"));
  }
  main.append(panel);
}

function submitAnswer(answer) {
  const expected = lesson.quiz[quiz.index].answer;
  quiz.answer = answer;
  if (answer === (Array.isArray(expected) ? expected.join(" ") : expected)) quiz.score++;
  if (quiz.index + 1 === lesson.passRule.quizCount) {
    save(updateProgress(progress, lesson, { quizScore: quiz.score }));
  }
  refreshQuiz(".feedback");
}

function refreshQuiz(focus = "main") {
  render();
  (main.querySelector(focus) ?? main).focus();
}

function dayNumber(day) {
  return String(day).padStart(2, "0");
}

function dayCard(item, next = false) {
  const unlocked = isUnlocked(progress, item.day);
  const passed = unlocked && dayProgress(progress, item.day).passed;
  const state = passed ? "done" : unlocked ? "current" : "locked";
  const label = next ? (unlocked ? "열림" : "잠김")
    : passed ? "완료" : unlocked ? (item.ready ? "학습하기" : "준비 중") : "미리보기";
  const card = button(undefined, () => {
    if (unlocked) navigate("study", item.day);
    else {
      card.focus({ preventScroll: true });
      openPreview(item);
    }
  }, `day-card ${state}`);
  const badge = node("span", `D${dayNumber(item.day)}`, "day-badge");
  const body = node("span", undefined, "day-body");
  if (next) body.append(node("small", `NEXT · DAY ${item.day}`, "next-label"));
  body.append(node("strong", item.title), node("span", item.category, "category"));
  const action = node("span", undefined, "state-badge");
  action.append(icon(!unlocked ? "lock" : passed ? "check" : "arrow"), label);
  card.append(badge, body, action, node("span", item.teaser, "teaser"));
  return card;
}

function openPreview(item) {
  stopAudio();
  const currentDay = resolveInitialDay(progress, days);
  const content = node("section", undefined, "sheet");
  const close = button(undefined, () => preview.close(), "close");
  close.setAttribute("aria-label", "미리보기 닫기");
  close.autofocus = true;
  close.append(icon("close"));
  const title = node("h2", item.title);
  title.id = "preview-title";
  content.append(close, node("span", `DAY ${item.day} · ${item.category}`, "category"), title, node("p", item.teaser, "teaser"));
  if (item.ready) {
    const expressions = node("ul", undefined, "preview-phrases");
    for (const line of item.expressions.slice(0, 3)) {
      const phrase = node("li");
      appendPhrase(phrase, line);
      expressions.append(phrase);
    }
    content.append(node("h3", "핵심 표현 미리보기"), expressions);
  }
  const lock = node("p", undefined, "lock-banner");
  lock.append(icon("lock"), `Day ${item.day - 1} 통과 시 전체 대화·음성·테스트가 열려요`);
  content.append(lock, button(`현재 학습(Day ${currentDay})으로 가기`, () => {
    preview.close();
    navigate("study", currentDay);
  }, "primary"));
  preview.replaceChildren(content);
  preview.showModal();
}

preview.addEventListener("click", event => {
  if (event.target === preview) preview.close();
});

function renderRoadmap() {
  const completed = days.filter(item => dayProgress(progress, item.day).passed).length;
  const currentDay = progress.maxUnlockedDay;
  const header = hero("100일 로드맵", completed === days.length ? "100일 완주!" : `현재 Day ${currentDay} 진행 중`);
  header.classList.add("roadmap-hero");
  header.append(node("strong", `${completed} / ${days.length}일 완료`), progressBar(completed, days.length, "전체 학습 진도"));

  const filters = node("div", undefined, "chapter-filters");
  filters.setAttribute("role", "group");
  filters.setAttribute("aria-label", "학습 구간");
  const cards = node("div", undefined, "cards");
  function selectChapter(start) {
    for (const filter of filters.children) filter.setAttribute("aria-pressed", String(Number(filter.value) === start));
    const items = start ? days.slice(start - 1, start + 9) : days;
    cards.replaceChildren(...items.map(item => dayCard(item)));
  }
  for (const start of [...Array.from({ length: 10 }, (_, index) => index * 10 + 1), 0]) {
    const filter = button(start ? `${start}–${start + 9}` : "전체", () => {
      chapter = start;
      selectChapter(start);
    });
    filter.value = start;
    filters.append(filter);
  }
  main.append(filters, cards);
  selectChapter(chapter ?? Math.floor((currentDay - 1) / 10) * 10 + 1);
  const selected = filters.querySelector('[aria-pressed="true"]');
  filters.scrollLeft = selected.offsetLeft - 4;
  if (confirmReset) {
    const panel = node("div", undefined, "panel");
    panel.append(node("p", "진도를 초기화하면 모든 듣기 기록과 퀴즈 점수가 지워져요."));
    const actions = node("div", undefined, "actions");
    actions.append(button("취소", () => { confirmReset = false; render(); main.querySelector(".reset").focus(); }));
    actions.append(button("초기화하기", () => {
      save(initialProgress());
      quiz = newQuiz();
      chapter = undefined;
      navigate("roadmap", 1);
      notify("진도를 초기화했어요.");
    }));
    panel.append(actions);
    main.append(panel);
  } else {
    main.append(button("진도 초기화", () => {
      confirmReset = true;
      render();
      main.querySelector(".actions button").focus();
    }, "reset"));
  }
}

try {
  const response = await fetch("data/days.json");
  if (!response.ok) throw new Error("Curriculum unavailable");
  ({ days } = await response.json());
  try {
    progress = sanitizeProgress(JSON.parse(localStorage.getItem(storageKey)), days);
  } catch {
    // In-memory progression stays available if storage is blocked.
  }
  lesson = days[resolveInitialDay(progress, days) - 1];
  quiz = newQuiz();
  for (const item of nav) item.addEventListener("click", () => navigate(item.dataset.view));
  render();
} catch {
  main.replaceChildren(node("p", "학습 자료를 불러올 수 없어요. 서버를 확인하고 새로고침해 주세요."));
}
