import { dayProgress, initialProgress, isUnlocked, updateProgress } from "./logic.js";

const main = document.querySelector("#view");
const toast = document.querySelector("#toast");
const nav = [...document.querySelectorAll("nav button")];
const storageKey = "english-100-days-v1";

let progress = initialProgress();
try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (saved?.days && Number.isInteger(saved.maxUnlockedDay)) progress = saved;
} catch {
  // In-memory progression stays available if storage is blocked.
}

let days, lesson, quiz;
let view = "study";
let showPronunciation = true;
let showMeaning = true;
let speed = 1;
let confirmReset = false;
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

function hero(title, subtitle, badge) {
  const header = node("header", undefined, "hero");
  if (badge) header.append(node("span", badge, "badge"));
  header.append(node("h1", title));
  if (subtitle) header.append(node("p", subtitle, "muted"));
  main.append(header);
  return header;
}

function navigate(next, day = lesson.day) {
  stopAudio();
  if (day !== lesson.day) quiz = newQuiz();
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
    card.setAttribute("aria-current", String(active));
    card.querySelector(".play-state").textContent =
      active ? "♪ 재생 중" : status.listened.includes(card.dataset.sentence) ? "✓ 들음" : "▶";
  }
  const pill = main.querySelector(".pill");
  if (!pill) return;
  const quizStatus = status.bestQuizScore >= lesson.passRule.minQuizCorrect ? "통과" : "미완료";
  pill.textContent = `듣기 ${status.listened.length}/${lesson.passRule.minListened} · 퀴즈 ${quizStatus}`;
  main.querySelector(".remaining").textContent = remaining() ? `듣기 ${remaining()}문장 남음` : "듣기 완료";
  main.querySelector(".sequence").textContent = sequence ? "전체 듣기 중지" : "▶ 대화 전체 듣기";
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
  if (control) control.textContent = activeId ? "■ 문제 음성 중지" : "▶ 문제 음성 듣기";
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
        audio.play().catch(() => finish("error"));
      });
      if (result === "cancelled") break;
      if (result === "error") {
        notify("음성을 재생할 수 없어요. 음성 파일을 확인해 주세요.");
        break;
      }
    }
  } finally {
    if (playback === controller) stopAudio();
  }
}

function sentenceCard(line) {
  const character = lesson.characters[line.speaker];
  const card = button(undefined, () => playLines([line], true), "sentence");
  card.dataset.sentence = line.id;
  card.dataset.speaker = line.speaker;
  const avatar = node("img");
  avatar.src = character.avatar;
  avatar.alt = "";
  const words = node("span");
  words.append(node("small", `${character.name} · ${character.role}`));
  const english = node("strong", line.en);
  english.lang = "en";
  words.append(english);
  if (showPronunciation) words.append(node("small", line.pronunciation));
  if (showMeaning) words.append(node("small", line.ko));
  if (line.tip && showPronunciation) words.append(node("small", line.tip, "tip"));
  card.append(avatar, words, node("small", undefined, "play-state"));
  return card;
}

function renderStudy() {
  const header = hero(lesson.theme, lesson.subtitle, `DAY ${lesson.day}`);
  header.append(node("p", undefined, "pill"));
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
  main.append(controls, button("▶ 대화 전체 듣기", () => {
    if (sequence) stopAudio();
    else playLines(lesson.dialogue, true, true);
  }, "secondary sequence"));
  for (const [title, lines] of [["오늘의 대화", lesson.dialogue], ["핵심 표현", lesson.expressions]]) {
    const cards = node("div", undefined, "cards");
    cards.append(...lines.map(sentenceCard));
    main.append(node("h2", title), cards);
  }
  main.append(button("통과 테스트 하러 가기", () => navigate("quiz"), "primary"));
  main.append(node("p", undefined, "muted remaining"));
  syncStudy();
}

function newQuiz() {
  return { index: 0, score: 0, chips: [], answer: null };
}

function renderQuiz() {
  const { minListened, minQuizCorrect, quizCount } = lesson.passRule;
  const status = dayProgress(progress, lesson.day);
  hero("통과 테스트", `듣기 ${minListened}문장 · 퀴즈 ${quizCount}문제 중 ${minQuizCorrect}문제 정답`, `DAY ${lesson.day}`);
  if (quiz.index === quizCount || (status.passed && quiz.answer === null)) {
    const result = node("section", undefined, status.passed ? "panel celebration" : "panel");
    result.append(node("h2", status.passed ? `🎉 Day ${lesson.day} 통과!` : "테스트 결과"));
    if (quiz.index === quizCount) result.append(node("p", `이번 점수 ${quiz.score}/${quizCount}`));
    result.append(node("p", `최고 점수 ${status.bestQuizScore}/${quizCount}`));
    if (status.passed && days[lesson.day]) {
      result.append(button(`Day ${lesson.day + 1}로 이동`, () => navigate("study", lesson.day + 1), "primary"));
    } else if (!status.passed && status.bestQuizScore >= minQuizCorrect) {
      result.append(node("p", `퀴즈 통과! 남은 문장 ${remaining()}개만 더 들으면 Day ${lesson.day + 1}가 열려요`));
      result.append(button("오늘 학습으로 돌아가기", () => navigate("study"), "primary"));
    } else if (!status.passed) {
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
    panel.append(button(activeId ? "■ 문제 음성 중지" : "▶ 문제 음성 듣기", () => {
      if (activeId) stopAudio();
      else playLines([line], false);
    }, "secondary quiz-audio"));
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

function renderRoadmap() {
  const completed = days.filter(item => dayProgress(progress, item.day).passed).length;
  const header = hero("100일 로드맵", `${completed} / ${days.length}일 완료`);
  const bar = node("progress");
  bar.max = days.length;
  bar.value = completed;
  bar.setAttribute("aria-label", "전체 학습 진도");
  header.append(bar);

  const grid = node("div", undefined, "grid");
  for (const item of days) {
    const unlocked = isUnlocked(progress, item.day);
    const passed = dayProgress(progress, item.day).passed;
    const cell = button(String(item.day), () => {
      if (!unlocked) notify("이전 날짜를 통과해야 열려요!");
      else navigate("study", item.day);
    }, passed ? "done" : unlocked ? "current" : "locked");
    const status = passed ? "완료" : unlocked ? "열림" : "잠김";
    cell.append(node("span", passed ? "✓" : unlocked ? "열림" : "잠김"));
    cell.setAttribute("aria-label", `Day ${item.day} ${item.title} · ${status}`);
    grid.append(cell);
  }
  main.append(grid);
  if (confirmReset) {
    const panel = node("div", undefined, "panel");
    panel.append(node("p", "진도를 초기화하면 모든 듣기 기록과 퀴즈 점수가 지워져요."));
    const actions = node("div", undefined, "actions");
    actions.append(button("취소", () => { confirmReset = false; render(); main.querySelector(".reset").focus(); }));
    actions.append(button("초기화하기", () => {
      save(initialProgress());
      quiz = newQuiz();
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
  lesson = days[0];
  quiz = newQuiz();
  for (const item of nav) item.addEventListener("click", () => navigate(item.dataset.view));
  render();
} catch {
  main.replaceChildren(node("p", "학습 자료를 불러올 수 없어요. 서버를 확인하고 새로고침해 주세요."));
}
