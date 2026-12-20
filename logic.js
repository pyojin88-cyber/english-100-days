export function initialProgress() {
  return { maxUnlockedDay: 1, days: {} };
}

export function sanitizeProgress(raw, days) {
  const clean = initialProgress();
  if (days === undefined) {
    const max = raw?.maxUnlockedDay;
    if (!Number.isInteger(max) || max < 1 || max > 100) return clean;
    clean.maxUnlockedDay = max;
  }
  // Only retain records reached through the pass rules when the curriculum is available.
  for (let day = 1; day <= clean.maxUnlockedDay; day++) {
    const entry = raw?.days?.[day];
    const lesson = days?.[day - 1];
    if (days !== undefined && (lesson?.day !== day || lesson.ready !== true)) break;
    if (!entry || typeof entry !== "object") continue;
    let listened = Array.isArray(entry.listened)
      ? [...new Set(entry.listened.filter(id => typeof id === "string" && id.length))]
      : [];
    const validScore = Number.isFinite(entry.bestQuizScore) && entry.bestQuizScore >= 0;
    let bestQuizScore = validScore ? Math.trunc(entry.bestQuizScore) : 0;
    let passed = entry.passed === true && Array.isArray(entry.listened) && validScore;
    if (lesson) {
      const { minListened, minQuizCorrect, quizCount } = lesson.passRule;
      listened = validListens(lesson, listened);
      bestQuizScore = Math.min(bestQuizScore, quizCount);
      passed = listened.length >= minListened && bestQuizScore >= minQuizCorrect;
      if (passed && day < days.length) clean.maxUnlockedDay++;
    }
    clean.days[day] = { listened, bestQuizScore, passed };
  }
  return clean;
}

export function resolveInitialDay(progress, days) {
  return days.reduce((latest, item) => item.ready === true && isUnlocked(progress, item.day)
    ? Math.max(latest, item.day) : latest, 1);
}

export function dayProgress(progress, day) {
  return progress.days[day] ?? { listened: [], bestQuizScore: 0, passed: false };
}

export function isUnlocked(progress, day) {
  return Number.isInteger(day) && day >= 1 && day <= progress.maxUnlockedDay;
}

function validListens(lesson, listened) {
  const validIds = [...lesson.dialogue, ...lesson.expressions].map(line => line.id);
  return [...new Set(listened)].filter(id => validIds.includes(id));
}

export function updateProgress(progress, lesson, { listenedId, quizScore }) {
  if (!lesson.ready || !isUnlocked(progress, lesson.day)) return progress;

  const previous = dayProgress(progress, lesson.day);
  const listened = validListens(lesson, [...previous.listened, listenedId]);
  const { minListened, minQuizCorrect, quizCount } = lesson.passRule;
  const score = Number.isInteger(quizScore) && quizScore >= 0 && quizScore <= quizCount
    ? quizScore
    : 0;
  const bestQuizScore = Math.max(previous.bestQuizScore, score);
  const passed = listened.length >= minListened && bestQuizScore >= minQuizCorrect;

  return {
    maxUnlockedDay: passed ? Math.max(progress.maxUnlockedDay, Math.min(100, lesson.day + 1)) : progress.maxUnlockedDay,
    days: { ...progress.days, [lesson.day]: { listened, bestQuizScore, passed } },
  };
}
