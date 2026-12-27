import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calculateRunRate,
  computeMatchScoreboard,
  formatBallBadge,
  formatOvers,
  getBucketForRuns,
  isLegalDelivery,
  scorePrediction,
} from '../cricket.ts';
import { KrikbuzzStore } from '../store.ts';
import { BallRecord } from '../types.ts';

function makeBall(overrides: Partial<BallRecord> & { seq: number }): BallRecord {
  return {
    id: `b_${overrides.seq}`,
    matchId: 'demo',
    loopNumber: 1,
    innings: 1,
    over: 1,
    ballInOver: 1,
    legalBallIndex: 1,
    batter: 'Rohit Sharma',
    nonStriker: 'Yashasvi Jaiswal',
    bowler: 'Mitchell Starc',
    runsOffBat: 0,
    extraRuns: 0,
    totalRuns: 0,
    extraType: null,
    isLegal: true,
    isWicket: false,
    wicketType: null,
    dismissedBatter: null,
    fielder: null,
    commentary: null,
    commentaryStatus: 'pending',
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('Cricket scoring engine', () => {
  it('formats overs from legal balls only', () => {
    assert.equal(formatOvers(0), '0.0');
    assert.equal(formatOvers(1), '0.1');
    assert.equal(formatOvers(5), '0.5');
    assert.equal(formatOvers(6), '1.0');
    assert.equal(formatOvers(35), '5.5');
    assert.equal(formatOvers(36), '6.0');
  });

  it('distinguishes legal deliveries from wides and no-balls', () => {
    assert.equal(isLegalDelivery(null), true);
    assert.equal(isLegalDelivery('B'), true);
    assert.equal(isLegalDelivery('LB'), true);
    assert.equal(isLegalDelivery('WD'), false);
    assert.equal(isLegalDelivery('NB'), false);
  });

  it('calculates run rate safely including zero legal balls edge case', () => {
    assert.equal(calculateRunRate(10, 0), 0);
    assert.equal(calculateRunRate(6, 6), 6);
    assert.equal(calculateRunRate(10, 4), 15);
    assert.equal(calculateRunRate(14, 12), 7);
  });

  it('maps over runs to prediction buckets and scores exact (10), adjacent (3), and miss (0)', () => {
    assert.equal(getBucketForRuns(0), '0-5');
    assert.equal(getBucketForRuns(5), '0-5');
    assert.equal(getBucketForRuns(6), '6-10');
    assert.equal(getBucketForRuns(10), '6-10');
    assert.equal(getBucketForRuns(11), '11+');
    assert.equal(getBucketForRuns(24), '11+');

    assert.deepEqual(scorePrediction('0-5', '0-5'), { points: 10, outcome: 'exact' });
    assert.deepEqual(scorePrediction('6-10', '6-10'), { points: 10, outcome: 'exact' });
    assert.deepEqual(scorePrediction('11+', '11+'), { points: 10, outcome: 'exact' });
    assert.deepEqual(scorePrediction('0-5', '6-10'), { points: 3, outcome: 'adjacent' });
    assert.deepEqual(scorePrediction('11+', '6-10'), { points: 3, outcome: 'adjacent' });
    assert.deepEqual(scorePrediction('0-5', '11+'), { points: 0, outcome: 'miss' });
    assert.deepEqual(scorePrediction('11+', '0-5'), { points: 0, outcome: 'miss' });
  });

  it('handles wides, no-balls, byes, wickets, and run rate accurately in scoreboard computation', () => {
    const store = new KrikbuzzStore({ persistPath: null });
    const match = store.getMatch('demo')!;
    const balls: BallRecord[] = [
      makeBall({ seq: 1, over: 1, ballInOver: 1, legalBallIndex: 1, runsOffBat: 4, totalRuns: 4 }),
      makeBall({ seq: 2, over: 1, ballInOver: 1, legalBallIndex: 1, extraType: 'WD', extraRuns: 1, totalRuns: 1, isLegal: false }),
      makeBall({ seq: 3, over: 1, ballInOver: 1, legalBallIndex: 1, extraType: 'NB', extraRuns: 1, runsOffBat: 2, totalRuns: 3, isLegal: false }),
      makeBall({ seq: 4, over: 1, ballInOver: 2, legalBallIndex: 2, extraType: 'LB', extraRuns: 1, totalRuns: 1, isLegal: true }),
      makeBall({ seq: 5, over: 1, ballInOver: 3, legalBallIndex: 3, isWicket: true, wicketType: 'bowled', dismissedBatter: 'Rohit Sharma' }),
    ];

    const sb = computeMatchScoreboard(match, balls);
    const inn1 = sb.innings[0];
    assert.equal(inn1.runs, 9);
    assert.equal(inn1.wickets, 1);
    assert.equal(inn1.legalBalls, 3); // WD and NB did not count
    assert.equal(inn1.overs, '0.3');
    assert.equal(inn1.runRate, 18); // 9 runs in 0.5 overs = 18.00
    assert.equal(inn1.extras.total, 3);
    assert.equal(inn1.extras.wides, 1);
    assert.equal(inn1.extras.noBalls, 1);
    assert.equal(inn1.extras.legByes, 1);
    assert.equal(inn1.fallOfWickets.length, 1);
    assert.equal(inn1.fallOfWickets[0].score, 9);
    assert.equal(inn1.fallOfWickets[0].overs, '0.3');
    assert.equal(sb.topScorer?.name, 'Rohit Sharma');
    assert.equal(sb.topScorer?.runs, 6);
    assert.equal(sb.topWicketTaker?.name, 'Mitchell Starc');
    assert.equal(sb.topWicketTaker?.wickets, 1);
  });

  it('formats badges clearly for extras and wickets', () => {
    assert.equal(formatBallBadge({ runsOffBat: 0, extraRuns: 1, totalRuns: 1, extraType: 'WD', isWicket: false }), 'WD');
    assert.equal(formatBallBadge({ runsOffBat: 4, extraRuns: 1, totalRuns: 5, extraType: 'NB', isWicket: false }), '4NB');
    assert.equal(formatBallBadge({ runsOffBat: 0, extraRuns: 0, totalRuns: 0, extraType: null, isWicket: true }), 'W');
    assert.equal(formatBallBadge({ runsOffBat: 6, extraRuns: 0, totalRuns: 6, extraType: null, isWicket: false }), '6');
  });
});
