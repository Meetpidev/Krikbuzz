import { GoogleGenAI } from '@google/genai';
import {
  BallRecord,
  InningsScoreboard,
  InningsSummaryRecord,
  MatchRecord,
  MatchScoreboard,
} from './types.ts';
import { formatOvers } from './cricket.ts';

const MODEL = 'gemini-helium';

let cachedClient: GoogleGenAI | null = null;
let cachedKey: string | undefined;

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  if (!cachedClient || cachedKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedKey = apiKey;
  }
  return cachedClient;
}

// Fast deterministic safety screen used before/alongside Gemini moderation
const ABUSIVE_PATTERNS: RegExp[] = [
  /\b(idiot|moron|bastard|bitch|asshole|fuck(?:ing|er|ed)?|shit(?:head)?|cunt|dickhead|slut|whore|retard(?:ed)?|stfu|kys|kill yourself|die bitch|motherfucker|mc|bc|chutiya|madarchod|bhenchod|harami|kamina|gandu)\b/i,
  /\b(go back to|terrorist|scum|vermin|loser kill)\b/i,
];

export interface ModerationResult {
  abusive: boolean;
  reason: string;
  source: 'rule' | 'gemini' | 'unavailable';
}

export async function moderateChatMessage(text: string): Promise<ModerationResult> {
  const cleaned = text.trim();
  for (const pattern of ABUSIVE_PATTERNS) {
    if (pattern.test(cleaned)) {
      return {
        abusive: true,
        reason: 'Message contains abusive or disrespectful language.',
        source: 'rule',
      };
    }
  }

  const ai = getAiClient();
  if (!ai) {
    return { abusive: false, reason: 'clean', source: 'unavailable' };
  }

  try {
    const interaction = await Promise.race([
      ai.interactions.create({
        model: MODEL,
        store: false,
        system_instruction:
          'You are a strict live-sports chat moderator. Detect harassment, profanity, slurs, hate speech, threats, personal attacks, or sexual abuse directed at players, officials, or fans. Mild cricket banter like "great shot", "terrible over", or "we will chase this" is ALLOWED. Respond only in JSON.',
        input: `Moderate this fan chat message: ${JSON.stringify(cleaned)}`,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              abusive: { type: 'boolean', description: 'True if the message violates chat safety rules.' },
              reason: { type: 'string', description: 'Short 1-sentence reason for the decision.' },
            },
            required: ['abusive', 'reason'],
          },
        },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('MODERATION_TIMEOUT')), 3500)
      ),
    ]);

    const raw = interaction.output_text?.trim();
    if (!raw) return { abusive: false, reason: 'clean', source: 'gemini' };
    const parsed = JSON.parse(raw) as { abusive: boolean; reason: string };
    return {
      abusive: Boolean(parsed.abusive),
      reason: parsed.reason || (parsed.abusive ? 'Blocked by chat moderation.' : 'clean'),
      source: 'gemini',
    };
  } catch (err) {
    console.warn('[ai] Moderation fallback after upstream error:', err instanceof Error ? err.message : err);
    return { abusive: false, reason: 'clean', source: 'unavailable' };
  }
}

export async function generateBallCommentary(
  ball: BallRecord,
  context: { battingTeamCode: string; bowlingTeamCode: string; score: string; overs: string }
): Promise<string> {
  const ai = getAiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY_NOT_CONFIGURED');
  }

  const ballFact = {
    over: `${ball.over - 1}.${ball.ballInOver}`,
    innings: ball.innings,
    batter: ball.batter,
    nonStriker: ball.nonStriker,
    bowler: ball.bowler,
    runsOffBat: ball.runsOffBat,
    extraRuns: ball.extraRuns,
    totalRuns: ball.totalRuns,
    extraType: ball.extraType,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    dismissedBatter: ball.dismissedBatter,
    fielder: ball.fielder,
    battingTeam: context.battingTeamCode,
    bowlingTeam: context.bowlingTeamCode,
    scoreAfterBall: context.score,
    oversAfterBall: context.overs,
  };

  const interaction = await ai.interactions.create({
    model: MODEL,
    store: false,
    system_instruction:
      'You are a crisp T20 cricket television commentator. Write EXACTLY one lively sentence (under 24 words) describing ONLY the provided delivery data. Never invent shots, pitch regions, speeds, crowd reactions, or statistics that are not implied by the JSON facts. Plain text only, no quotes, no hashtags, no emojis.',
    input: `Delivery data: ${JSON.stringify(ballFact)}`,
    generation_config: { thinking_level: 'minimal' },
  });

  const text = interaction.output_text?.trim().replace(/^["']|["']$/g, '');
  if (!text) {
    throw new Error('EMPTY_COMMENTARY_OUTPUT');
  }
  return text;
}

export function buildMatchFactSheet(
  match: MatchRecord,
  scoreboard: MatchScoreboard,
  balls: BallRecord[],
  summaries: InningsSummaryRecord[]
) {
  const loopBalls = balls.filter((b) => b.loopNumber === match.currentLoop).sort((a, b) => a.seq - b.seq);
  return {
    match: {
      id: match.id,
      title: match.title,
      series: match.series,
      venue: match.venue,
      format: match.format,
      maxOversPerInnings: match.maxOvers,
      toss: match.toss,
      status: scoreboard.status,
      resultText: scoreboard.resultText,
      activeInnings: scoreboard.activeInnings,
      loopNumber: match.currentLoop,
      totalDeliveriesInCurrentLoop: loopBalls.length,
    },
    topScorer: scoreboard.topScorer,
    topWicketTaker: scoreboard.topWicketTaker,
    innings: scoreboard.innings.map((inn) => ({
      innings: inn.innings,
      battingTeam: `${inn.battingTeam.name} (${inn.battingTeam.code})`,
      bowlingTeam: `${inn.bowlingTeam.name} (${inn.bowlingTeam.code})`,
      score: `${inn.runs}/${inn.wickets}`,
      overs: inn.overs,
      legalBalls: inn.legalBalls,
      runRate: inn.runRate,
      extras: inn.extras,
      target: inn.target,
      requiredRuns: inn.requiredRuns,
      ballsRemaining: inn.ballsRemaining,
      requiredRunRate: inn.requiredRunRate,
      currentCrease: {
        striker: inn.striker,
        nonStriker: inn.nonStriker,
        currentBowler: inn.currentBowler,
      },
      batting: inn.batters.map((b) => ({
        name: b.name,
        runs: b.runs,
        balls: b.balls,
        fours: b.fours,
        sixes: b.sixes,
        strikeRate: b.strikeRate,
        status: b.isOut ? b.dismissal : 'not out',
      })),
      bowling: inn.bowlers
        .filter((b) => b.legalBalls > 0 || b.wides > 0 || b.noBalls > 0)
        .map((b) => ({
          name: b.name,
          overs: b.overs,
          maidens: b.maidens,
          runsConceded: b.runsConceded,
          wickets: b.wickets,
          economy: b.economy,
          wides: b.wides,
          noBalls: b.noBalls,
        })),
      fallOfWickets: inn.fallOfWickets.map((f) => ({
        wicket: f.wicketNumber,
        score: f.score,
        overs: f.overs,
        batter: f.batter,
        dismissal: f.dismissal,
      })),
      overByOver: inn.overBreakdowns.map((o) => ({
        over: o.over,
        runs: o.runs,
        wickets: o.wickets,
        legalBalls: o.legalBalls,
        completed: o.completed,
        balls: o.balls.map((b) => b.label),
      })),
    })),
    lastSixBalls: loopBalls.slice(-6).map((b) => ({
      seq: b.seq,
      innings: b.innings,
      overBall: `${b.over - 1}.${b.ballInOver}`,
      batter: b.batter,
      bowler: b.bowler,
      runs: b.totalRuns,
      extraType: b.extraType,
      isWicket: b.isWicket,
      wicketType: b.wicketType,
      commentary: b.commentary,
    })),
    inningsSummaries: summaries.map((s) => ({
      innings: s.innings,
      scoreLine: s.scoreLine,
      headline: s.headline,
      highlights: s.highlights,
    })),
  };
}

export async function answerMatchQuestion(
  question: string,
  match: MatchRecord,
  scoreboard: MatchScoreboard,
  balls: BallRecord[],
  summaries: InningsSummaryRecord[]
): Promise<{ answer: string; grounded: boolean }> {
  const ai = getAiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY_NOT_CONFIGURED');
  }

  const facts = buildMatchFactSheet(match, scoreboard, balls, summaries);

  const interaction = await ai.interactions.create({
    model: MODEL,
    store: false,
    system_instruction:
      'You are "Ask the Match", a strictly grounded cricket statistics assistant for Krikbuzz Live. ' +
      'Rules:\n' +
      '1. Answer ONLY using the exact facts inside the provided JSON match data.\n' +
      '2. NEVER invent, guess, extrapolate, or recall external numbers, player career stats, weather, pitch reports, future predictions, or other matches.\n' +
      '3. If the stored match data cannot answer the question (for example: no balls bowled yet, career totals, weather, who will win, or unrelated topics), respond cleanly: "I cannot answer that from the current match data." followed by one brief clause explaining what is missing.\n' +
      '4. Keep answers concise (1 to 3 sentences), exact, and cite exact numbers from the JSON.',
    input: `Stored Match Data:\n${JSON.stringify(facts)}\n\nFan Question: ${question}`,
    generation_config: { thinking_level: 'low' },
  });

  const answer = interaction.output_text?.trim();
  if (!answer) {
    throw new Error('EMPTY_ANSWER');
  }
  const refused = /cannot answer that from the current match data/i.test(answer);
  return { answer, grounded: !refused };
}

export async function generateInningsSummary(
  match: MatchRecord,
  inn: InningsScoreboard
): Promise<Omit<InningsSummaryRecord, 'id' | 'generatedAt'>> {
  const ai = getAiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY_NOT_CONFIGURED');
  }

  const scoreLine = `${inn.battingTeam.code} ${inn.runs}/${inn.wickets} (${formatOvers(inn.legalBalls)} ov)`;
  const facts = {
    match: match.title,
    innings: inn.innings,
    battingTeam: inn.battingTeam.name,
    bowlingTeam: inn.bowlingTeam.name,
    scoreLine,
    runRate: inn.runRate,
    extras: inn.extras,
    batters: inn.batters.filter((b) => b.balls > 0).map((b) => ({ name: b.name, runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes, out: b.isOut })),
    bowlers: inn.bowlers.filter((b) => b.legalBalls > 0).map((b) => ({ name: b.name, overs: b.overs, wickets: b.wickets, runs: b.runsConceded })),
    overs: inn.overBreakdowns.map((o) => ({ over: o.over, runs: o.runs, wickets: o.wickets })),
    fallOfWickets: inn.fallOfWickets,
  };

  const interaction = await ai.interactions.create({
    model: MODEL,
    store: false,
    system_instruction:
      'Summarize the completed cricket innings using ONLY the provided JSON stats. Do not invent facts or numbers. Return a punchy headline and exactly 3 concise highlight bullets.',
    input: JSON.stringify(facts),
    generation_config: { thinking_level: 'low' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          headline: { type: 'string', description: 'Short 1-line innings headline.' },
          highlights: {
            type: 'array',
            items: { type: 'string' },
            description: 'Exactly 3 crisp factual highlights grounded in the innings stats.',
          },
        },
        required: ['headline', 'highlights'],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('EMPTY_SUMMARY');
  const parsed = JSON.parse(raw) as { headline: string; highlights: string[] };
  return {
    matchId: match.id,
    loopNumber: match.currentLoop,
    innings: inn.innings,
    battingTeamCode: inn.battingTeam.code,
    scoreLine,
    headline: parsed.headline,
    highlights: (parsed.highlights || []).slice(0, 3),
  };
}
