import { saveScore, fetchLeaderboard } from './db.js';

const AI_API_URL = 'https://christus-s-apis.vercel.app/api/na/ai/gemini';
const PROFILE_KEY = 'crimson_quiz_profile';

let playerProfile = { name: '', nickname: '' };

let currentGameMode = 'solo';
let playersList = [];
let currentPlayerIndex = 0;
let localScores = [];

let currentCategory = 'Culture Générale';
let currentDifficulty = 'Moyen';

let questionsList = [];
let currentIndex = 0;
let score = 0;
let streak = 0;
let timer = null;
let timeLeft = 30;
let loadingInterval = null;
let typeTimeout = null;
let nextQuestionTimeout = null;
let screenTransitionTimeout = null;

const TOTAL_TIME = 30;

const loadingMessages = [
    "🤖 L'IA rassemble les données et forge tes questions...",
    "⚡ Connexion aux serveurs neuronaux en cours...",
    "🔥 Ajustement de la difficulté, prépare-toi...",
    "✨ Analyse des pièges et génération des options..."
];

// --- PROFIL JOUEUR ---
function loadSavedProfile() {
    try {
        const raw = localStorage.getItem(PROFILE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        playerProfile = {
            name: String(parsed?.name || '').trim(),
            nickname: String(parsed?.nickname || '').trim()
        };
        const nameInput = document.getElementById('profile-name-input');
        const nickInput = document.getElementById('profile-nickname-input');
        if (nameInput) nameInput.value = playerProfile.name;
        if (nickInput) nickInput.value = playerProfile.nickname;
        updateLobbyBadge();
    } catch {
        playerProfile = { name: '', nickname: '' };
    }
}

function updateLobbyBadge() {
    const badge = document.getElementById('lobby-player-badge');
    if (!badge) return;
    const label = playerProfile.nickname || playerProfile.name || 'Joueur';
    badge.textContent = `👤 ${label}`;
}

function goToWelcomeScreen() {
    clearAllTimers();
    showScreen('welcome-screen');
    document.getElementById('progress-indicator').innerText = 'Accueil';
}

function goToProfileScreen() {
    clearAllTimers();
    loadSavedProfile();
    showScreen('profile-screen');
    document.getElementById('progress-indicator').innerText = 'Profil';
}

function saveProfileAndEnterLobby() {
    const name = document.getElementById('profile-name-input').value.trim();
    const nickname = document.getElementById('profile-nickname-input').value.trim();

    if (!name || !nickname) {
        alert('Entre ton nom et ton surnom pour continuer.');
        return;
    }

    playerProfile = {
        name: name.slice(0, 24),
        nickname: nickname.slice(0, 24)
    };
    localStorage.setItem(PROFILE_KEY, JSON.stringify(playerProfile));
    updateLobbyBadge();

    showScreen('setup-screen');
    document.getElementById('progress-indicator').innerText = 'Salle';
}

// --- NAVIGATION ---
function setGameMode(mode) {
    currentGameMode = mode;
    document.getElementById('btn-mode-solo').classList.toggle('selected', mode === 'solo');
    document.getElementById('btn-mode-local').classList.toggle('selected', mode === 'local');
    document.getElementById('local-players-group').classList.toggle('hidden', mode !== 'local');
}

function showScreen(screenId) {
    if (screenTransitionTimeout) clearTimeout(screenTransitionTimeout);

    const screens = [
        'welcome-screen',
        'profile-screen',
        'setup-screen',
        'pass-screen',
        'loading-screen',
        'quiz-screen',
        'score-screen'
    ];
    const target = document.getElementById(screenId);
    if (!target) return;

    screens.forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        if (id !== screenId) {
            el.classList.remove('active');
        }
    });

    target.classList.remove('hidden');
    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            target.classList.add('active');
        });
    });

    screenTransitionTimeout = setTimeout(() => {
        screens.forEach(id => {
            if (id !== screenId) {
                const el = document.getElementById(id);
                if (el && !el.classList.contains('active')) {
                    el.classList.add('hidden');
                }
            }
        });
    }, 300);
}

function clearAllTimers() {
    clearInterval(timer);
    clearInterval(loadingInterval);
    clearTimeout(typeTimeout);
    clearTimeout(nextQuestionTimeout);
    timer = null;
    loadingInterval = null;
    typeTimeout = null;
    nextQuestionTimeout = null;
}

function normalizeText(str) {
    return String(str ?? '').trim().toLowerCase();
}

function isMatchingAnswer(optionText, answerValue, optionsList) {
    const normOpt = normalizeText(optionText);
    const normAns = normalizeText(answerValue);

    if (normOpt === normAns) return true;

    const letterMatch = normAns.match(/^(?:option\s*)?([a-d])$/i);
    if (letterMatch) {
        const idx = letterMatch[1].toLowerCase().charCodeAt(0) - 97;
        if (optionsList[idx] && normalizeText(optionsList[idx]) === normOpt) {
            return true;
        }
    }

    return false;
}

function parseQuestionsPayload(data) {
    let rawText = data?.result?.answer ?? data?.result ?? data?.answer ?? data;
    let parsed;

    if (typeof rawText === 'object' && rawText !== null) {
        parsed = Array.isArray(rawText) ? rawText : rawText.questions;
    } else {
        let cleaned = String(rawText)
            .replace(/```json/gi, '')
            .replace(/```/g, '')
            .trim();

        const start = cleaned.indexOf('[');
        const end = cleaned.lastIndexOf(']');
        if (start !== -1 && end !== -1 && end > start) {
            cleaned = cleaned.slice(start, end + 1);
        }
        parsed = JSON.parse(cleaned);
    }

    if (!Array.isArray(parsed) || parsed.length === 0) {
        throw new Error("L'IA n'a pas retourné une liste de questions valide.");
    }

    return parsed
        .filter(q => q && typeof q.question === 'string' && Array.isArray(q.options) && q.options.length >= 2 && q.answer != null)
        .map(q => ({
            question: q.question.trim(),
            options: q.options.map(opt => String(opt).trim()),
            answer: String(q.answer).trim()
        }));
}

async function startQuizSession() {
    clearAllTimers();

    try {
        currentCategory = document.getElementById('category-input').value.trim() || 'Culture Générale';
        const questionCount = Number(document.getElementById('count-select').value) || 10;
        currentDifficulty = document.getElementById('difficulty-select').value || 'Moyen';

        if (currentGameMode === 'local') {
            const rawPlayers = document.getElementById('players-input').value;
            playersList = rawPlayers.split(',').map(p => p.trim()).filter(Boolean);
            if (playersList.length === 0) playersList = ['Joueur 1', 'Joueur 2'];
        } else {
            const soloDisplay = playerProfile.nickname || playerProfile.name || 'Joueur';
            playersList = [soloDisplay];
        }

        currentPlayerIndex = 0;
        localScores = [];

        showScreen('loading-screen');
        document.getElementById('progress-indicator').innerText = 'Génération';

        let msgIdx = 0;
        const msgElement = document.getElementById('loading-msg');
        msgElement.innerText = loadingMessages[0];

        loadingInterval = setInterval(() => {
            msgIdx = (msgIdx + 1) % loadingMessages.length;
            msgElement.innerText = loadingMessages[msgIdx];
        }, 2200);

        const prompt = `Génère exactement ${questionCount} questions de quiz uniques sur le thème "${currentCategory}" avec un niveau de difficulté "${currentDifficulty}".
Réponds STRICTEMENT sous forme d'un tableau JSON (aucun texte avant ou après, pas de markdown).
Structure attendue :
[
  {
    "question": "Énoncé de la question",
    "options": ["Option A", "Option B", "Option C", "Option D"],
    "answer": "Option A"
  }
]`;

        const res = await fetch(AI_API_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt })
        });

        if (!res.ok) {
            throw new Error(`Erreur HTTP Serveur : ${res.status}`);
        }

        const data = await res.json();
        questionsList = parseQuestionsPayload(data);

        if (questionsList.length === 0) {
            throw new Error("Aucune question exploitable reçue.");
        }

        clearInterval(loadingInterval);
        loadingInterval = null;

        if (currentGameMode === 'local') {
            promptNextPlayer();
        } else {
            startCurrentPlayerTurn();
        }
    } catch (err) {
        clearAllTimers();
        console.error('Erreur API / JSON :', err);
        alert('Erreur lors de la création du quiz : ' + err.message);
        resetToSetup();
    }
}

function promptNextPlayer() {
    const name = playersList[currentPlayerIndex];
    document.getElementById('pass-msg').innerText = `Passe le téléphone à ${name} !\nIl va jouer la même série de questions.`;
    document.getElementById('progress-indicator').innerText = `Tour ${currentPlayerIndex + 1}/${playersList.length}`;
    showScreen('pass-screen');
}

function startCurrentPlayerTurn() {
    clearAllTimers();
    currentIndex = 0;
    score = 0;
    streak = 0;
    document.getElementById('current-player-name').innerText = playersList[currentPlayerIndex];
    showScreen('quiz-screen');
    loadQuestion();
}

function typeQuestionText(element, fullText) {
    clearTimeout(typeTimeout);
    element.textContent = '';
    element.classList.add('typing-cursor');

    let i = 0;
    function step() {
        if (i < fullText.length) {
            element.textContent += fullText.charAt(i);
            i++;
            typeTimeout = setTimeout(step, 14);
        } else {
            element.classList.remove('typing-cursor');
        }
    }
    step();
}

function loadQuestion() {
    if (currentIndex >= questionsList.length) {
        endPlayerTurn();
        return;
    }

    const q = questionsList[currentIndex];
    document.getElementById('progress-indicator').innerText = `${currentIndex + 1} / ${questionsList.length}`;
    document.getElementById('score-text').innerText = `Score : ${score}`;
    document.getElementById('streak-text').innerText = `🔥 ${streak}`;

    const target = document.getElementById('typed-question');
    typeQuestionText(target, q.question);

    const container = document.getElementById('options-container');
    container.innerHTML = '';

    const fragment = document.createDocumentFragment();
    q.options.forEach(opt => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'opt-btn';
        btn.textContent = opt;
        btn.addEventListener('click', () => selectAnswer(opt, btn));
        fragment.appendChild(btn);
    });
    container.appendChild(fragment);

    startTimer();
}

function startTimer() {
    clearInterval(timer);
    timeLeft = TOTAL_TIME;
    const bar = document.getElementById('timer-bar');
    bar.style.transform = 'scaleX(1)';

    timer = setInterval(() => {
        timeLeft--;
        const ratio = Math.max(0, timeLeft / TOTAL_TIME);
        bar.style.transform = `scaleX(${ratio})`;

        if (timeLeft <= 0) {
            clearInterval(timer);
            timer = null;
            handleTimeOut();
        }
    }, 1000);
}

function advanceAfterDelay() {
    if (nextQuestionTimeout) clearTimeout(nextQuestionTimeout);
    nextQuestionTimeout = setTimeout(() => {
        currentIndex++;
        loadQuestion();
    }, 1400);
}

function selectAnswer(selected, btnElement) {
    clearInterval(timer);
    clearTimeout(typeTimeout);
    document.getElementById('typed-question').classList.remove('typing-cursor');

    const q = questionsList[currentIndex];
    const buttons = document.querySelectorAll('.opt-btn');
    buttons.forEach(b => { b.disabled = true; });

    const isCorrect = isMatchingAnswer(selected, q.answer, q.options);

    if (isCorrect) {
        score++;
        streak++;
        btnElement.classList.add('correct');
    } else {
        streak = 0;
        btnElement.classList.add('wrong');
        buttons.forEach(b => {
            if (isMatchingAnswer(b.textContent, q.answer, q.options)) {
                b.classList.add('correct');
            }
        });
    }

    document.getElementById('score-text').innerText = `Score : ${score}`;
    document.getElementById('streak-text').innerText = `🔥 ${streak}`;

    advanceAfterDelay();
}

function handleTimeOut() {
    clearTimeout(typeTimeout);
    document.getElementById('typed-question').classList.remove('typing-cursor');

    const q = questionsList[currentIndex];
    const buttons = document.querySelectorAll('.opt-btn');
    buttons.forEach(b => { b.disabled = true; });
    streak = 0;
    document.getElementById('streak-text').innerText = '🔥 0';

    buttons.forEach(b => {
        if (isMatchingAnswer(b.textContent, q.answer, q.options)) {
            b.classList.add('correct');
        }
    });

    advanceAfterDelay();
}

function confirmQuit() {
    if (confirm('Tu veux vraiment stopper la session ?')) {
        clearAllTimers();
        endPlayerTurn();
    }
}

function endPlayerTurn() {
    clearAllTimers();
    localScores.push({ name: playersList[currentPlayerIndex], score });

    currentPlayerIndex++;

    if (currentGameMode === 'local' && currentPlayerIndex < playersList.length) {
        promptNextPlayer();
    } else {
        showFinalLeaderboard();
    }
}

async function renderGlobalLeaderboard(container, maxResults = 20) {
    const loadingEl = document.createElement('p');
    loadingEl.className = 'lb-status';
    loadingEl.textContent = 'Chargement du classement global...';
    container.appendChild(loadingEl);

    try {
        const rows = await fetchLeaderboard(maxResults);
        loadingEl.remove();

        if (!rows.length) {
            const emptyEl = document.createElement('p');
            emptyEl.className = 'lb-status';
            emptyEl.textContent = 'Aucun score enregistré pour le moment.';
            container.appendChild(emptyEl);
            return;
        }

        const fragment = document.createDocumentFragment();
        rows.forEach((entry, idx) => {
            const item = document.createElement('div');
            item.className = `rank-item ${idx === 0 ? 'winner' : ''}`;

            const nameSpan = document.createElement('span');
            nameSpan.className = 'rank-name';
            nameSpan.textContent = `${idx === 0 ? '👑 ' : `#${idx + 1} `}${entry.name || 'CRIMSON'}`;

            const scoreSpan = document.createElement('span');
            scoreSpan.className = 'rank-score';
            scoreSpan.textContent = `${entry.score ?? 0} / ${entry.total ?? 10} pts`;

            item.append(nameSpan, scoreSpan);
            fragment.appendChild(item);
        });
        container.appendChild(fragment);
    } catch (err) {
        console.error('Erreur lecture Firestore :', err);
        loadingEl.textContent = 'Classement global indisponible.';
    }
}

async function showFinalLeaderboard() {
    showScreen('score-screen');
    document.getElementById('progress-indicator').innerText = 'Classement';

    localScores.sort((a, b) => b.score - a.score);

    const container = document.getElementById('leaderboard-container');
    container.innerHTML = '';

    const totalQuestions = questionsList.length || 10;

    for (const p of localScores) {
        try {
            await saveScore({
                name: p.name,
                score: p.score,
                total: totalQuestions,
                categorie: currentCategory,
                difficulte: currentDifficulty
            });
        } catch (err) {
            console.warn('Échec sauvegarde Firestore :', err);
        }
    }

    if (currentGameMode === 'solo') {
        document.getElementById('end-title').innerText = '🏆 Session Terminée !';
        document.getElementById('final-score-text').innerText = `Bravo ${localScores[0].name} ! Tu as obtenu ${localScores[0].score} / ${totalQuestions} bonnes réponses !`;
    } else {
        document.getElementById('end-title').innerText = `🥇 ${localScores[0].name} Remporte la Partie !`;
        document.getElementById('final-score-text').innerText = 'Classement local de la session :';

        const localFragment = document.createDocumentFragment();
        localScores.forEach((p, idx) => {
            const item = document.createElement('div');
            item.className = `rank-item ${idx === 0 ? 'winner' : ''}`;

            const nameSpan = document.createElement('span');
            nameSpan.className = 'rank-name';
            nameSpan.textContent = `${idx === 0 ? '👑 ' : `#${idx + 1} `}${p.name}`;

            const scoreSpan = document.createElement('span');
            scoreSpan.className = 'rank-score';
            scoreSpan.textContent = `${p.score} / ${totalQuestions} pts`;

            item.append(nameSpan, scoreSpan);
            localFragment.appendChild(item);
        });
        container.appendChild(localFragment);
    }

    await renderGlobalLeaderboard(container, 20);
}

function resetToSetup() {
    clearAllTimers();
    updateLobbyBadge();
    showScreen('setup-screen');
    document.getElementById('progress-indicator').innerText = 'Salle';
}

loadSavedProfile();

Object.assign(window, {
    goToWelcomeScreen,
    goToProfileScreen,
    saveProfileAndEnterLobby,
    setGameMode,
    startQuizSession,
    startCurrentPlayerTurn,
    confirmQuit,
    resetToSetup,
    renderLeaderboard: (limitCount = 20) => {
        const container = document.getElementById('leaderboard-container');
        if (!container) return Promise.resolve();
        container.innerHTML = '';
        return renderGlobalLeaderboard(container, limitCount);
    }
});
