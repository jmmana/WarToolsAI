import { ToolExecutionError } from '../runtime/errors.js';
import { round4, tokenize } from '../lib/textkit.js';
import type { ToolHandlerMap } from './context.js';

const MAX_CHARS = 200000;

const LANGS = ['en', 'es', 'pt', 'fr', 'de', 'it'];

const STOPWORDS: Record<string, string> = {
  en: 'the and of to is are was with that this for you it have be at from hello thanks',
  es: 'el los las y en es su al pero muy esta son hola gracias no',
  pt: 'o os as em um uma com nao mais sao voce ele ela obrigado ola do da dos das',
  fr: 'le les une des et est dans pour pas qui vous nous avec sur bonjour merci',
  de: 'der die das und ist nicht ein eine mit von zu den dem auf ich sie wir hallo danke',
  it: 'il gli di che non per sono ma questo ciao grazie del della',
};

const MARKERS: Record<string, string> = {
  es: 'ñ¿¡',
  pt: 'ãõ',
  de: 'ßäöü',
  fr: 'êëîôûœ',
  it: 'ìòù',
};

const URGENCY_HIGH = new Set(
  'urgent urgente urgence urgencia urgentemente emergency emergencia asap immediately inmediatamente immediatement sofort dringend subito critical critico critique kritisch'.split(' '),
);
const URGENCY_MEDIUM = new Set(
  'important importante wichtig soon pronto bientot presto bald priority prioridad prioridade'.split(' '),
);

const STOP_SETS: Record<string, Set<string>> = {};
for (const l of LANGS) STOP_SETS[l] = new Set(STOPWORDS[l].split(' '));

export const textLanguageHandlers: ToolHandlerMap = {
  'text.detect_language': (ctx) => {
    const text = (ctx.input as Record<string, any>).text;
    if (typeof text !== 'string' || text.trim() === '' || text.length > MAX_CHARS) {
      throw new ToolExecutionError('INVALID_INPUT', `text must be a non-empty string (max ${MAX_CHARS} chars).`);
    }
    const tokens = tokenize(text);
    const scores: Record<string, number> = {};
    for (const l of LANGS) {
      let s = 0;
      for (const t of tokens) if (STOP_SETS[l].has(t)) s += 1;
      scores[l] = s;
    }
    const lower = text.toLowerCase();
    for (const ch of lower) {
      for (const l of Object.keys(MARKERS)) if (MARKERS[l].includes(ch)) scores[l] += 2;
    }
    let best = 'und';
    let bestScore = 0;
    let total = 0;
    for (const l of LANGS) {
      total += scores[l];
      if (scores[l] > bestScore) {
        bestScore = scores[l];
        best = l;
      }
    }
    const confidence = bestScore === 0 ? 0 : round4((bestScore * Math.min(bestScore, 3)) / (total * 3));
    let urgency = 'low';
    let bangs = 0;
    for (const ch of text) if (ch === '!') bangs += 1;
    if (tokens.some((t) => URGENCY_HIGH.has(t))) urgency = 'high';
    else if (bangs >= 3 || tokens.some((t) => URGENCY_MEDIUM.has(t))) urgency = 'medium';
    return { language: best, confidence, urgency };
  },
};
