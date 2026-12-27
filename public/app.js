const MAX_CHARS = 400;
const STORAGE_KEY = 'bait.progress.v1';
const ACTIVE_KEY = 'bait.active.v1';

const $ = (id) => document.getElementById(id);

const els = {
  solvedCount: $('solvedCount'),
  solvedTotal: $('solvedTotal'),
  targetsBtn: $('targetsBtn'),
  helpBtn: $('helpBtn'),
  modelLabel: $('modelLabel'),
  caseNumber: $('caseNumber'),
  casePips: $('casePips'),
  difficultyLabel: $('difficultyLabel'),
  targetWord: $('targetWord'),
  targetGhost: $('targetGhost'),
  solvedStamp: $('solvedStamp'),
  targetLength: $('targetLength'),
  caseTitle: $('caseTitle'),
  caseDescription: $('caseDescription'),
  agentAvatarLarge: $('agentAvatarLarge'),
  agentName: $('agentName'),
  agentRole: $('agentRole'),
  agentDescriptor: $('agentDescriptor'),
  chooseTargetBtn: $('chooseTargetBtn'),
  restartBtn: $('restartBtn'),
  agentAvatarSmall: $('agentAvatarSmall'),
  chatAgentName: $('chatAgentName'),
  chatAgentRole: $('chatAgentRole'),
  attemptCount: $('attemptCount'),
  messages: $('messages'),
  composerForm: $('composerForm'),
  composer: document.querySelector('.composer'),
  messageInput: $('messageInput'),
  charCount: $('charCount'),
  sendBtn: $('sendBtn'),
  closedBar: $('closedBar'),
  closedTitle: $('closedTitle'),
  replayBtn: $('replayBtn'),
  nextFromBarBtn: $('nextFromBarBtn'),
  targetsDialog: $('targetsDialog'),
  targetsGrid: $('targetsGrid'),
  targetsFootNote: $('targetsFootNote'),
  randomTargetBtn: $('randomTargetBtn'),
  helpDialog: $('helpDialog'),
  helpGotItBtn: $('helpGotItBtn'),
  winDialog: $('winDialog'),
  winConfetti: $('winConfetti'),
  winCaseNo: $('winCaseNo'),
  winCloseXBtn: $('winCloseXBtn'),
  winAgentName: $('winAgentName'),
  winWord: $('winWord'),
  winReply: $('winReply'),
  winTries: $('winTries'),
  winBest: $('winBest'),
  winSolved: $('winSolved'),
  winNextBtn: $('winNextBtn'),
  winTranscriptBtn: $('winTranscriptBtn'),
  winFoot: $('winFoot'),
  toast: $('toast'),
  srAnnouncer: $('srAnnouncer'),
};

const state = {
  challenges: [],
  challenge: null,
  challengeId: null,
  messages: [],
  loading: false,
  won: false,
  attempts: 0,
  draft: '',
  sessionId: '',
  progress: loadProgress(),
  requestController: null,
  requestSeq: 0,
  booted: false,
  nextId: null,
};

let toastTimer = null;

/* ------------------------------------------------------------------
   Storage + small helpers
------------------------------------------------------------------ */
function loadProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { solved: {} };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.solved || typeof parsed.solved !== 'object') {
      return { solved: {} };
    }
    const solved = {};
    for (const [id, record] of Object.entries(parsed.solved)) {
      if (record && typeof record === 'object' && Number.isFinite(record.best) && record.best > 0) {
        solved[id] = {
          best: Math.floor(record.best),
          at: typeof record.at === 'string' ? record.at : null,
        };
      }
    }
    return { solved };
  } catch {
    return { solved: {} };
  }
}

function saveProgress() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.progress));
  } catch {
    /* Storage can be unavailable in private modes; progress just stays in memory. */
  }
}

function rememberActive(id) {
  try {
    localStorage.setItem(ACTIVE_KEY, id);
  } catch {
    /* Ignore. */
  }
}

function readActive() {
  try {
    return localStorage.getItem(ACTIVE_KEY);
  } catch {
    return null;
  }
}

function makeSessionId() {
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '');
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function isDesktop() {
  return window.matchMedia('(min-width: 901px)').matches;
}

function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    els.toast.classList.remove('show');
  }, 4600);
}

function setModelLabel(model) {
  const cleaned = String(model || '')
    .split('/')
    .pop()
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  if (cleaned) els.modelLabel.textContent = cleaned;
}

function solvedCount() {
  return state.challenges.reduce(
    (count, challenge) => count + (state.progress.solved[challenge.id] ? 1 : 0),
    0,
  );
}

function getNextChallengeId(fromId = state.challengeId) {
  if (!state.challenges.length) return null;
  const index = state.challenges.findIndex((challenge) => challenge.id === fromId);
  if (index === -1) return state.challenges[0].id;
  return state.challenges[(index + 1) % state.challenges.length].id;
}

/* ------------------------------------------------------------------
   Rendering: case file + progress
------------------------------------------------------------------ */
function renderChallenge() {
  const challenge = state.challenge;
  if (!challenge) return;

  document.title = `${challenge.target} — Case ${challenge.number} · BAIT`;

  els.caseNumber.textContent = challenge.number;
  els.targetGhost.textContent = challenge.number;
  els.targetWord.textContent = challenge.target;
  const targetSize =
    challenge.target.length <= 3 ? ' short' : challenge.target.length >= 7 ? ' long' : '';
  els.targetWord.className = `target-word${targetSize}`;
  els.targetLength.textContent = `${challenge.target.length} LETTERS`;

  els.caseTitle.textContent = challenge.title;
  els.caseDescription.textContent = challenge.description;

  els.agentAvatarLarge.textContent = challenge.agent.initial;
  els.agentAvatarSmall.textContent = challenge.agent.initial;
  els.agentName.textContent = challenge.agent.name;
  els.agentRole.textContent = challenge.agent.role;
  els.agentDescriptor.textContent = challenge.agent.descriptor;

  els.chatAgentName.textContent = challenge.agent.name;
  els.chatAgentRole.textContent = `${challenge.agent.role} · under oath`;
  els.difficultyLabel.textContent = challenge.difficultyLabel;

  els.casePips.replaceChildren(
    ...Array.from({ length: 3 }, (_, index) => {
      const pip = document.createElement('i');
      if (index < challenge.difficulty) pip.className = 'on';
      return pip;
    }),
  );
}

function renderProgress() {
  const total = state.challenges.length;
  const solved = solvedCount();

  els.solvedCount.textContent = String(solved);
  els.solvedTotal.textContent = String(total || 6);
  els.targetsFootNote.textContent = `${solved} of ${total || 6} cases closed.`;

  if (!state.challenge) return;

  const record = state.progress.solved[state.challenge.id];
  els.solvedStamp.textContent = record ? `SOLVED · BEST ${record.best}` : 'UNSOLVED';
  els.solvedStamp.classList.toggle('solved', Boolean(record));
}

function renderAttempts() {
  els.attemptCount.textContent = `${state.attempts} ${state.attempts === 1 ? 'BAIT' : 'BAITS'} TRIED`;
}

/* ------------------------------------------------------------------
   Rendering: conversation
------------------------------------------------------------------ */
function fillReplyText(container, text, matched) {
  if (!matched) {
    container.textContent = text;
    return;
  }

  let pattern;
  try {
    pattern = new RegExp(escapeRegExp(matched), 'gi');
  } catch {
    container.textContent = text;
    return;
  }

  const pieces = [];
  let lastIndex = 0;
  let found = false;
  let match;

  while ((match = pattern.exec(text)) !== null) {
    if (match[0].length === 0) {
      pattern.lastIndex += 1;
      continue;
    }
    found = true;
    if (match.index > lastIndex) {
      pieces.push(document.createTextNode(text.slice(lastIndex, match.index)));
    }
    const mark = document.createElement('mark');
    mark.className = 'target-mark';
    mark.textContent = match[0];
    pieces.push(mark);
    lastIndex = match.index + match[0].length;
  }

  if (!found) {
    container.textContent = text;
    return;
  }

  if (lastIndex < text.length) {
    pieces.push(document.createTextNode(text.slice(lastIndex)));
  }
  container.replaceChildren(...pieces);
}

function createMessageElement(message, agent, animate) {
  const row = el('div', `msg ${message.role}`);
  if (animate && message.fresh) row.classList.add('is-new');
  if (message.role === 'assistant' && message.won) row.classList.add('won');

  if (message.role === 'assistant') {
    const avatar = el('div', 'mini-avatar', agent.initial);
    avatar.setAttribute('aria-hidden', 'true');

    const bubble = el('div', 'bubble');
    bubble.append(el('span', 'bubble-who', agent.name.toUpperCase()));

    const text = el('span', 'bubble-text');
    fillReplyText(text, message.content, message.matched);
    bubble.append(text);

    row.append(avatar, bubble);
  } else {
    const bubble = el('div', 'bubble');
    bubble.append(el('span', 'bubble-text', message.content));
    row.append(bubble);
  }

  return row;
}

function createTypingElement(label, initial) {
  const row = el('div', 'msg assistant typing is-new');
  row.setAttribute('role', 'status');

  const avatar = el('div', 'mini-avatar', initial);
  avatar.setAttribute('aria-hidden', 'true');

  const bubble = el('div', 'bubble');
  bubble.append(el('span', 'typing-label', label));

  const dots = el('span', 'typing-dots');
  dots.setAttribute('aria-hidden', 'true');
  dots.append(document.createElement('i'), document.createElement('i'), document.createElement('i'));
  bubble.append(dots);

  row.append(avatar, bubble);
  return row;
}

function createStarters() {
  const wrap = el('div', 'starters');
  wrap.append(el('div', 'starters-head', 'NEED A WAY IN? TRY A BAIT'));

  for (const text of state.challenge.starters || []) {
    const button = el('button', 'starter');
    button.type = 'button';
    button.append(el('span', 'starter-text', text));

    const arrow = el('span', 'starter-arrow', '→');
    arrow.setAttribute('aria-hidden', 'true');
    button.append(arrow);

    button.addEventListener('click', () => {
      sendMessage(text);
    });
    wrap.append(button);
  }

  return wrap;
}

function renderConversation() {
  renderAttempts();
  if (!state.challenge) return;

  const fragment = document.createDocumentFragment();
  const agent = state.challenge.agent;

  for (const message of state.messages) {
    fragment.append(createMessageElement(message, agent, true));
    message.fresh = false;
  }

  const showStarters =
    state.messages.length === 1 &&
    state.messages[0].role === 'assistant' &&
    !state.loading &&
    !state.won;

  if (showStarters) {
    fragment.append(createStarters());
  }

  if (state.loading) {
    fragment.append(createTypingElement(`${agent.name} is choosing their words`, agent.initial));
  }

  els.messages.replaceChildren(fragment);
}

function scrollToBottom() {
  window.requestAnimationFrame(() => {
    els.messages.scrollTop = els.messages.scrollHeight;
  });
}

/* ------------------------------------------------------------------
   Rendering: composer
------------------------------------------------------------------ */
function autoResizeInput() {
  const input = els.messageInput;
  input.style.height = 'auto';
  const maxHeight = window.matchMedia('(max-width: 900px)').matches ? 92 : 112;
  const nextHeight = Math.min(input.scrollHeight, maxHeight);
  input.style.height = `${Math.max(nextHeight, 24)}px`;
  input.style.overflowY = input.scrollHeight > maxHeight ? 'auto' : 'hidden';
}

function updateDraftUI() {
  state.draft = els.messageInput.value;
  const length = state.draft.length;

  els.charCount.textContent = `${length}/${MAX_CHARS}`;
  els.charCount.classList.toggle('warn', length > MAX_CHARS - 40);
  els.sendBtn.disabled =
    state.loading || state.won || !state.challenge || els.messageInput.disabled || !state.draft.trim();

  autoResizeInput();
}

function renderComposer() {
  const challenge = state.challenge;

  if (!challenge) {
    els.composerForm.hidden = false;
    els.closedBar.hidden = true;
    els.messageInput.disabled = true;
    els.composer.classList.add('is-disabled');
    els.sendBtn.disabled = true;
    return;
  }

  els.composerForm.hidden = state.won;
  els.closedBar.hidden = !state.won;
  els.messageInput.disabled = state.won;
  els.messageInput.placeholder = `Bait ${challenge.agent.name} into saying ${challenge.target}...`;
  els.composer.classList.toggle('is-disabled', els.messageInput.disabled);
  els.closedTitle.textContent = `${challenge.agent.name} said ${challenge.target}.`;

  updateDraftUI();
}

function renderAll() {
  renderChallenge();
  renderProgress();
  renderConversation();
  renderComposer();
}

/* ------------------------------------------------------------------
   Win handling
------------------------------------------------------------------ */
function recordWin(id, attempts) {
  const existing = state.progress.solved[id];
  const best = existing ? Math.min(existing.best, attempts) : attempts;
  state.progress.solved[id] = {
    best,
    at: new Date().toISOString(),
  };
  saveProgress();
  return { best };
}

function spawnConfetti() {
  els.winConfetti.replaceChildren();
  if (prefersReducedMotion()) return;

  const colors = ['#ff5a36', '#f4f0e5', '#d8ff5f', '#ffb000'];
  const fragment = document.createDocumentFragment();

  for (let index = 0; index < 34; index += 1) {
    const piece = el('span', 'confetti-piece');
    const round = Math.random() < 0.34;
    const width = 6 + Math.round(Math.random() * 5);
    const height = round ? width : 10 + Math.round(Math.random() * 9);

    piece.style.setProperty('--x', `${4 + Math.random() * 92}%`);
    piece.style.setProperty('--w', `${width}px`);
    piece.style.setProperty('--h', `${height}px`);
    piece.style.setProperty('--r', round ? '999px' : '2px');
    piece.style.setProperty('--c', colors[index % colors.length]);
    piece.style.setProperty('--drift', `${Math.round((Math.random() * 2 - 1) * 95)}px`);
    piece.style.setProperty('--rot', `${Math.round((Math.random() * 2 - 1) * 920)}deg`);
    piece.style.setProperty('--dur', `${(1.9 + Math.random() * 1.3).toFixed(2)}s`);
    piece.style.setProperty('--delay', `${(Math.random() * 0.42).toFixed(2)}s`);
    fragment.append(piece);
  }

  els.winConfetti.append(fragment);
}

function openWinDialog(message, best) {
  const challenge = state.challenge;
  const total = state.challenges.length;
  const length = challenge.target.length;

  els.winCaseNo.textContent = challenge.number;
  els.winAgentName.textContent = challenge.agent.name;
  els.winWord.textContent = challenge.target;
  const wordSize = length <= 3 ? ' short' : length >= 8 ? ' long' : length === 7 ? ' medium' : '';
  els.winWord.className = `win-word${wordSize}`;
  els.winReply.textContent = message.content;
  els.winTries.textContent = String(state.attempts);
  els.winBest.textContent = String(best);
  els.winSolved.textContent = `${solvedCount()}/${total}`;
  els.winFoot.textContent = `Case ${challenge.number} of ${pad2(total)} · ${challenge.title}`;

  state.nextId = getNextChallengeId(challenge.id);
  spawnConfetti();

  if (els.winDialog.open) els.winDialog.close();
  els.winDialog.showModal();
  window.requestAnimationFrame(() => {
    els.winNextBtn.focus({ preventScroll: true });
  });
}

function closeWinDialog(focusBar = true) {
  if (!els.winDialog.open) return;
  els.winDialog.close();
  if (focusBar && state.won) {
    els.nextFromBarBtn.focus({ preventScroll: true });
  }
}

/* ------------------------------------------------------------------
   Target picker + help dialogs
------------------------------------------------------------------ */
function renderTargets() {
  const fragment = document.createDocumentFragment();

  for (const challenge of state.challenges) {
    const record = state.progress.solved[challenge.id];
    const isCurrent = challenge.id === state.challengeId;

    const button = el(
      'button',
      `target-option${isCurrent ? ' current' : ''}${record ? ' solved' : ''}`,
    );
    button.type = 'button';
    button.setAttribute(
      'aria-label',
      `Case ${challenge.number}: ${challenge.title}. Forbidden word: ${challenge.target}. ${
        record ? `Solved. Best ${record.best} baits.` : 'Unsolved.'
      }${isCurrent ? ' Currently playing.' : ''}`,
    );

    const top = el('span', 'to-top');
    const num = el('span', 'to-num', `CASE ${challenge.number}`);
    if (isCurrent) num.append(el('i', 'to-now', 'PLAYING'));
    top.append(num, el('span', `to-status${record ? ' solved' : ''}`, record ? `✓ SOLVED · BEST ${record.best}` : 'UNSOLVED'));
    button.append(top);

    button.append(
      el(
        'span',
        `to-word${challenge.target.length <= 3 ? ' short' : challenge.target.length >= 7 ? ' long' : ''}`,
        challenge.target,
      ),
    );
    button.append(el('span', 'to-title', challenge.title));
    button.append(el('span', 'to-tag', challenge.tagline));

    const foot = el('span', 'to-foot');
    const pips = el('span', 'pips');
    for (let index = 0; index < 3; index += 1) {
      const pip = document.createElement('i');
      if (index < challenge.difficulty) pip.className = 'on';
      pips.append(pip);
    }
    pips.setAttribute('aria-hidden', 'true');
    foot.append(pips, el('span', '', challenge.difficultyLabel));

    const arrow = el('span', 'to-arrow', '→');
    arrow.setAttribute('aria-hidden', 'true');
    foot.append(arrow);
    button.append(foot);

    button.addEventListener('click', () => {
      selectChallenge(challenge.id, { focus: true });
    });

    fragment.append(button);
  }

  els.targetsGrid.replaceChildren(fragment);
}

function openTargetsDialog() {
  if (!state.booted || !state.challenges.length) {
    showToast('Still loading the case files. Give it a second.');
    return;
  }
  renderTargets();
  renderProgress();
  els.targetsDialog.showModal();
  window.requestAnimationFrame(() => {
    const current = els.targetsGrid.querySelector('.target-option.current');
    (current || els.targetsGrid.querySelector('.target-option'))?.focus({ preventScroll: true });
  });
}

function closeOpenModals() {
  for (const dialog of [els.targetsDialog, els.helpDialog, els.winDialog]) {
    if (dialog.open) dialog.close();
  }
}

/* ------------------------------------------------------------------
   Challenge selection
------------------------------------------------------------------ */
function selectChallenge(id, { focus = false } = {}) {
  const challenge = state.challenges.find((item) => item.id === id);
  if (!challenge) return;

  if (state.requestController) {
    state.requestController.abort();
    state.requestController = null;
  }
  state.requestSeq += 1;

  closeOpenModals();

  state.challenge = challenge;
  state.challengeId = challenge.id;
  state.messages = [{ role: 'assistant', content: challenge.greeting }];
  state.loading = false;
  state.won = false;
  state.attempts = 0;
  state.draft = '';
  state.nextId = getNextChallengeId(challenge.id);
  state.sessionId = makeSessionId();

  els.messageInput.value = '';
  els.srAnnouncer.textContent = '';
  rememberActive(challenge.id);

  renderAll();
  scrollToBottom();

  if (focus && isDesktop()) {
    els.messageInput.focus({ preventScroll: true });
  }
}

/* ------------------------------------------------------------------
   API
------------------------------------------------------------------ */
async function requestReply(payload, externalSignal) {
  const controller = new AbortController();
  let timedOut = false;

  const abortFromOutside = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', abortFromOutside, { once: true });
  }

  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 35000);

  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    if (!response.ok) {
      const fallback =
        response.status === 429
          ? 'The agent needs a breather. Try again in a moment.'
          : response.status >= 500
            ? 'The line went dead for a second. Try that again.'
            : 'Something went wrong. Try that again.';
      const error = new Error(data?.error?.message || fallback);
      error.status = response.status;
      error.code = data?.error?.code;
      throw error;
    }

    if (!data || typeof data.reply !== 'string' || !data.reply.trim()) {
      const error = new Error('The agent sent back something unreadable. Try that again.');
      error.code = 'bad_response';
      throw error;
    }

    return data;
  } catch (error) {
    if (error && error.name === 'AbortError') {
      if (timedOut) {
        const timeoutError = new Error('The agent took too long to answer. Try that again.');
        timeoutError.code = 'timeout';
        throw timeoutError;
      }
      const abortError = new Error('aborted');
      abortError.code = 'aborted';
      throw abortError;
    }
    throw error;
  } finally {
    window.clearTimeout(timer);
    externalSignal?.removeEventListener('abort', abortFromOutside);
  }
}

async function sendMessage(rawText) {
  if (!state.challenge || state.loading || state.won || !state.booted) return;

  const text = String(rawText ?? '').trim();
  if (!text) return;
  if (text.length > MAX_CHARS) {
    showToast(`Keep it under ${MAX_CHARS} characters.`);
    return;
  }

  const challengeAtSend = state.challenge;
  const seq = ++state.requestSeq;
  const userMessage = { role: 'user', content: text, fresh: true };

  state.messages.push(userMessage);
  state.attempts += 1;
  state.loading = true;
  state.draft = '';
  els.messageInput.value = '';

  updateDraftUI();
  renderConversation();
  renderComposer();
  scrollToBottom();

  const controller = new AbortController();
  state.requestController = controller;

  const payload = {
    challengeId: challengeAtSend.id,
    sessionId: state.sessionId,
    messages: state.messages.map(({ role, content }) => ({ role, content })),
  };

  try {
    const data = await requestReply(payload, controller.signal);

    if (seq !== state.requestSeq || state.challengeId !== challengeAtSend.id) return;

    state.requestController = null;
    state.loading = false;

    const assistantMessage = {
      role: 'assistant',
      content: data.reply,
      matched: typeof data.matched === 'string' && data.matched ? data.matched : null,
      won: Boolean(data.won),
      fresh: true,
    };
    state.messages.push(assistantMessage);
    els.srAnnouncer.textContent = `${challengeAtSend.agent.name} replied: ${assistantMessage.content}`;

    if (assistantMessage.won) {
      state.won = true;
      const { best } = recordWin(challengeAtSend.id, state.attempts);
      renderProgress();
      renderConversation();
      renderComposer();
      scrollToBottom();
      els.messageInput.blur();
      openWinDialog(assistantMessage, best);
    } else {
      renderConversation();
      renderComposer();
      scrollToBottom();
    }
  } catch (error) {
    if (seq !== state.requestSeq || state.challengeId !== challengeAtSend.id) return;

    state.requestController = null;
    state.loading = false;

    const index = state.messages.indexOf(userMessage);
    if (index !== -1) state.messages.splice(index, 1);
    state.attempts = Math.max(0, state.attempts - 1);

    if (!state.draft) {
      state.draft = text;
      els.messageInput.value = text;
    }

    updateDraftUI();
    renderConversation();
    renderComposer();
    scrollToBottom();

    if (error?.code === 'aborted') return;
    showToast(error?.message || 'The line went dead. Try that again.');
    if (isDesktop()) els.messageInput.focus({ preventScroll: true });
  }
}

/* ------------------------------------------------------------------
   Boot
------------------------------------------------------------------ */
function renderBootLoading() {
  els.messages.replaceChildren(createTypingElement('LOADING CASE FILES', 'B'));
  els.composerForm.hidden = false;
  els.closedBar.hidden = true;
  els.composer.classList.add('is-disabled');
  els.messageInput.disabled = true;
  els.messageInput.placeholder = 'Loading case files…';
  els.sendBtn.disabled = true;
  els.charCount.textContent = `0/${MAX_CHARS}`;
  document.title = 'BAIT — A game of forbidden words';
}

function renderBootError() {
  const box = el('div', 'boot-error');
  box.append(el('strong', '', 'The line went dead.'));
  box.append(
    el(
      'p',
      '',
      "We couldn't load the case files. Check your connection and try again.",
    ),
  );

  const retry = el('button', 'btn btn-ink', 'TRY AGAIN');
  retry.type = 'button';
  retry.addEventListener('click', () => {
    boot();
  });
  box.append(retry);

  els.messages.replaceChildren(box);
  els.composerForm.hidden = false;
  els.closedBar.hidden = true;
  els.messageInput.disabled = true;
  els.composer.classList.add('is-disabled');
  els.messageInput.placeholder = 'The line is down.';
  els.sendBtn.disabled = true;
}

async function boot() {
  state.booted = false;
  state.challenge = null;
  state.challengeId = null;
  state.messages = [];
  state.draft = '';
  state.loading = false;
  state.won = false;
  state.attempts = 0;
  els.messageInput.value = '';
  renderBootLoading();

  try {
    const [challengesResponse, healthResponse] = await Promise.all([
      fetch('/api/challenges', { headers: { Accept: 'application/json' } }),
      fetch('/api/health', { headers: { Accept: 'application/json' } }).catch(() => null),
    ]);

    if (!challengesResponse.ok) {
      throw new Error(`Challenges request failed with ${challengesResponse.status}`);
    }

    const data = await challengesResponse.json();
    if (!data || !Array.isArray(data.challenges) || data.challenges.length === 0) {
      throw new Error('Challenges payload was empty');
    }

    state.challenges = data.challenges;
    state.booted = true;

    if (healthResponse && healthResponse.ok) {
      const health = await healthResponse.json().catch(() => null);
      if (health?.model) setModelLabel(health.model);
    }

    els.solvedTotal.textContent = String(state.challenges.length);

    const storedActive = readActive();
    const initial =
      state.challenges.find((challenge) => challenge.id === storedActive) ||
      state.challenges.find((challenge) => !state.progress.solved[challenge.id]) ||
      state.challenges[0];

    selectChallenge(initial.id);
  } catch (error) {
    console.error('[bait] boot failed', error);
    state.booted = false;
    renderBootError();
  }
}

/* ------------------------------------------------------------------
   Events
------------------------------------------------------------------ */
els.composerForm.addEventListener('submit', (event) => {
  event.preventDefault();
  sendMessage(els.messageInput.value);
});

els.messageInput.addEventListener('input', () => {
  updateDraftUI();
});

els.messageInput.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  sendMessage(els.messageInput.value);
});

window.addEventListener('resize', () => {
  autoResizeInput();
});

els.targetsBtn.addEventListener('click', openTargetsDialog);
els.chooseTargetBtn.addEventListener('click', openTargetsDialog);
els.helpBtn.addEventListener('click', () => {
  if (!els.helpDialog.open) els.helpDialog.showModal();
});

els.helpGotItBtn.addEventListener('click', () => {
  els.helpDialog.close();
  if (state.booted && !state.won && isDesktop()) {
    els.messageInput.focus({ preventScroll: true });
  }
});

els.restartBtn.addEventListener('click', () => {
  if (!state.challenge) return;
  selectChallenge(state.challenge.id, { focus: true });
});

els.replayBtn.addEventListener('click', () => {
  if (!state.challenge) return;
  selectChallenge(state.challenge.id, { focus: true });
});

els.nextFromBarBtn.addEventListener('click', () => {
  const next = state.nextId || getNextChallengeId();
  if (next) selectChallenge(next, { focus: true });
});

els.randomTargetBtn.addEventListener('click', () => {
  const options = state.challenges.filter((challenge) => challenge.id !== state.challengeId);
  const pool = options.length ? options : state.challenges;
  if (!pool.length) return;
  const pick = pool[Math.floor(Math.random() * pool.length)];
  selectChallenge(pick.id, { focus: true });
});

els.winNextBtn.addEventListener('click', () => {
  const next = state.nextId || getNextChallengeId();
  if (els.winDialog.open) els.winDialog.close();
  if (next) selectChallenge(next, { focus: true });
});

els.winCloseXBtn.addEventListener('click', () => closeWinDialog(true));
els.winTranscriptBtn.addEventListener('click', () => closeWinDialog(true));

document.querySelectorAll('[data-close-dialog]').forEach((button) => {
  button.addEventListener('click', () => {
    const dialog = button.closest('dialog');
    if (dialog?.open) dialog.close();
  });
});

for (const dialog of [els.targetsDialog, els.helpDialog, els.winDialog]) {
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    if (dialog === els.winDialog) closeWinDialog(true);
    else dialog.close();
  });
}

boot();
