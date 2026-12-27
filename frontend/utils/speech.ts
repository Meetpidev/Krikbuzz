import { BallRecord } from '../types';

/**
 * Generates a natural spoken commentary line from structured delivery data.
 * Used as an immediate fallback whenever rich commentary is still pending.
 */
export function buildSpokenCommentary(ball: BallRecord): string {
  const overLabel = `${ball.over - 1}.${ball.ballInOver}`;
  if (ball.isWicket) {
    const how = ball.wicketType ? ball.wicketType.replace('_', ' ') : 'out';
    return `Wicket on ${overLabel}! ${ball.batter} is ${how}, bowled by ${ball.bowler}.`;
  }
  if (ball.extraType === 'WD') {
    return `Wide ball from ${ball.bowler} to ${ball.batter}. ${ball.totalRuns} extra run${ball.totalRuns === 1 ? '' : 's'}.`;
  }
  if (ball.extraType === 'NB') {
    return `No ball from ${ball.bowler}! ${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'} added.`;
  }
  if (ball.extraType === 'LB') {
    return `Leg bye, ${ball.extraRuns} run${ball.extraRuns === 1 ? '' : 's'}.`;
  }
  if (ball.extraType === 'B') {
    return `Bye, ${ball.extraRuns} run${ball.extraRuns === 1 ? '' : 's'}.`;
  }
  if (ball.runsOffBat === 6) {
    return `Massive six! ${ball.batter} launches ${ball.bowler} over the rope.`;
  }
  if (ball.runsOffBat === 4) {
    return `Four runs! Crisp boundary by ${ball.batter} off ${ball.bowler}.`;
  }
  if (ball.runsOffBat === 0) {
    return `Dot ball, ${ball.bowler} keeps it tight to ${ball.batter}.`;
  }
  return `${ball.batter} takes ${ball.runsOffBat} run${ball.runsOffBat === 1 ? '' : 's'} off ${ball.bowler}.`;
}

export function isSpeechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

function pickPreferredVoice(): SpeechSynthesisVoice | null {
  if (!isSpeechSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  return (
    voices.find((v) => v.lang.toLowerCase().startsWith('en-in')) ||
    voices.find((v) => v.lang.toLowerCase().startsWith('en-gb')) ||
    voices.find((v) => v.lang.toLowerCase().startsWith('en-us')) ||
    voices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
    voices[0]
  );
}

let activeUtterance: SpeechSynthesisUtterance | null = null;

/**
 * Warms up the browser voice list early so the first spoken line picks a natural English voice.
 */
export function warmUpVoices(): void {
  if (!isSpeechSupported()) return;
  try {
    window.speechSynthesis.getVoices();
  } catch {
    // Ignore restricted speech environments
  }
}

/**
 * Speaks a line of commentary using the browser Speech Synthesis API.
 * Should be unlocked synchronously inside a user click gesture first.
 */
export function speakCommentary(text: string, interrupt = true): boolean {
  if (!isSpeechSupported() || !text.trim()) return false;
  try {
    const synth = window.speechSynthesis;
    if (synth.paused) {
      synth.resume();
    }
    if (interrupt && (synth.speaking || synth.pending)) {
      synth.cancel();
    }

    const utterance = new SpeechSynthesisUtterance(text.trim());
    const voice = pickPreferredVoice();
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else {
      utterance.lang = 'en-IN';
    }
    utterance.rate = 1.03;
    utterance.pitch = 1.0;
    utterance.volume = 1.0;
    utterance.onend = () => {
      if (activeUtterance === utterance) activeUtterance = null;
    };
    utterance.onerror = () => {
      if (activeUtterance === utterance) activeUtterance = null;
    };

    activeUtterance = utterance;
    synth.speak(utterance);
    if (synth.paused) {
      synth.resume();
    }
    return true;
  } catch {
    activeUtterance = null;
    return false;
  }
}

export function stopCommentary(): void {
  if (!isSpeechSupported()) return;
  try {
    activeUtterance = null;
    window.speechSynthesis.cancel();
  } catch {
    // Ignore browser speech cleanup failures
  }
}
