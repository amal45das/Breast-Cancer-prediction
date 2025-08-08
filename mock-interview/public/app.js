const els = {
  setup: document.getElementById('setup'),
  interview: document.getElementById('interview'),
  role: document.getElementById('role'),
  level: document.getElementById('level'),
  numQuestions: document.getElementById('numQuestions'),
  startBtn: document.getElementById('startBtn'),
  endBtn: document.getElementById('endBtn'),
  sendBtn: document.getElementById('sendBtn'),
  answerInput: document.getElementById('answerInput'),
  messages: document.getElementById('messages'),
  progress: document.getElementById('progress'),
  scores: document.getElementById('scores'),
};

const state = {
  sessionId: null,
  role: 'frontend',
  level: 'mid',
  total: 5,
  index: 0,
  conversation: [], // {role: 'assistant'|'user', content: string}
  lastQuestion: null,
  scores: [],
  sending: false,
};

function scrollToBottom() {
  els.messages.scrollTop = els.messages.scrollHeight;
}

function setProgress() {
  els.progress.textContent = `${Math.min(state.index, state.total)} / ${state.total}`;
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function addMessage(role, content) {
  const wrapper = document.createElement('div');
  wrapper.className = `message ${role}`;
  wrapper.innerHTML = `<div class="role">${role === 'assistant' ? 'Interviewer' : 'You'}</div><div class="content">${escapeHtml(content)}</div>`;
  els.messages.appendChild(wrapper);
  scrollToBottom();
}

function addScore(score, title) {
  const li = document.createElement('li');
  li.innerHTML = `<span>${escapeHtml(title)}</span><strong style="color:${score >= 7 ? '#71d6a8' : score >= 5 ? '#e6c15b' : '#ff6b6b'}">${score}/10</strong>`;
  els.scores.appendChild(li);
}

async function api(path, payload) {
  const resp = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(text || `${resp.status}`);
  }
  return resp.json();
}

async function startInterview() {
  state.role = els.role.value;
  state.level = els.level.value;
  state.total = Number(els.numQuestions.value);
  state.index = 0;
  state.conversation = [];
  state.lastQuestion = null;
  state.scores = [];
  els.scores.innerHTML = '';
  els.messages.innerHTML = '';
  setProgress();

  els.startBtn.disabled = true;
  try {
    const res = await api('/api/start', { role: state.role, level: state.level, conversation: state.conversation });
    state.sessionId = res.sessionId;
    state.lastQuestion = res.question;
    addMessage('assistant', res.question.question);
    state.index = 1;
    setProgress();
    els.setup.classList.add('hidden');
    els.interview.classList.remove('hidden');
    els.answerInput.focus();
  } catch (e) {
    alert('Failed to start interview: ' + e.message);
  } finally {
    els.startBtn.disabled = false;
  }
}

async function sendAnswer() {
  if (state.sending) return;
  const answer = els.answerInput.value.trim();
  if (!answer) return;
  state.sending = true;
  els.sendBtn.disabled = true;

  // Show user answer
  addMessage('user', answer);
  els.answerInput.value = '';

  try {
    const payload = {
      role: state.role,
      level: state.level,
      conversation: state.conversation,
      question: state.lastQuestion,
      answer,
    };
    const res = await api('/api/answer', payload);

    const { evaluation, nextQuestion } = res;
    // Show feedback
    const feedbackLines = [
      `Score: ${evaluation.score}/10`,
      evaluation.strengths?.length ? `Strengths: ${evaluation.strengths.join('; ')}` : '',
      evaluation.improvements?.length ? `Improvements: ${evaluation.improvements.join('; ')}` : '',
      evaluation.modelAnswer ? `Model answer: ${evaluation.modelAnswer}` : '',
    ].filter(Boolean);

    addMessage('assistant', feedbackLines.join('\n'));
    addScore(evaluation.score, `Q${state.index}`);
    state.scores.push(evaluation.score);

    if (state.index >= state.total) {
      const avg = state.scores.reduce((a, b) => a + b, 0) / state.scores.length;
      addMessage('assistant', `Interview complete. Average score: ${avg.toFixed(1)}/10. Thanks for practicing!`);
      els.answerInput.disabled = true;
      els.sendBtn.disabled = true;
      return;
    }

    // Next question
    state.lastQuestion = nextQuestion;
    state.index += 1;
    setProgress();
    addMessage('assistant', nextQuestion.question);
  } catch (e) {
    addMessage('assistant', 'There was an error evaluating your answer. Please try again.');
    console.error(e);
  } finally {
    state.sending = false;
    els.sendBtn.disabled = false;
    els.answerInput.focus();
  }
}

function endInterview() {
  const avg = state.scores.length ? (state.scores.reduce((a, b) => a + b, 0) / state.scores.length).toFixed(1) : '0.0';
  addMessage('assistant', `Session ended. Average score: ${avg}/10.`);
  els.answerInput.disabled = true;
  els.sendBtn.disabled = true;
}

// Wire up events
els.startBtn.addEventListener('click', startInterview);
els.sendBtn.addEventListener('click', sendAnswer);
els.endBtn.addEventListener('click', endInterview);
els.answerInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendAnswer();
  }
});

// Initialize
setProgress();