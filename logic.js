export function initialProgress() {
  return { maxUnlockedDay: 1, days: {} };
}

export function dayProgress(progress, day) {
  return progress.days[day] ?? { listened: [], bestQuizScore: 0, passed: false };
}

export function isUnlocked(progress, day) {
  return day >= 1 && day <= progress.maxUnlockedDay;
}

export function updateProgress(progress, lesson, { listenedId, quizScore }) {
  if (!lesson.ready || !isUnlocked(progress, lesson.day)) return progress;

  const previous = dayProgress(progress, lesson.day);
  const validIds = [...lesson.dialogue, ...lesson.expressions].map(line => line.id);
  const listened = [...new Set([...previous.listened, listenedId])]
    .filter(id => validIds.includes(id));
  const { minListened, minQuizCorrect, quizCount } = lesson.passRule;
  const score = Number.isInteger(quizScore) && quizScore >= 0 && quizScore <= quizCount
    ? quizScore
    : 0;
  const bestQuizScore = Math.max(previous.bestQuizScore, score);
  const passed = listened.length >= minListened && bestQuizScore >= minQuizCorrect;

  return {
    maxUnlockedDay: passed ? Math.max(progress.maxUnlockedDay, lesson.day + 1) : progress.maxUnlockedDay,
    days: { ...progress.days, [lesson.day]: { listened, bestQuizScore, passed } },
  };
}
