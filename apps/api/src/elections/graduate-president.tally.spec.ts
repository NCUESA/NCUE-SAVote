import * as crypto from 'crypto';
import { ElectionsService } from './elections.service';

/**
 * 研究生聯合自治會會長選舉的開票規則（組織章程第十一條）。
 * 走完整的 getAdminSummary：真的用 RSA-OAEP 加密選票、解密、計票、判定當選。
 */

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

const encrypt = (value: string) =>
  crypto
    .publicEncrypt({ key: publicKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(value))
    .toString('base64');

const A = { id: 'cand-a', name: '甲' };
const B = { id: 'cand-b', name: '乙' };

function ballots(counts: Record<string, number>) {
  return Object.entries(counts).flatMap(([value, n]) =>
    Array.from({ length: n }, () => ({ voteContent: encrypt(value) })),
  );
}

async function tally(opts: {
  type?: string;
  candidates: { id: string; name: string }[];
  eligible: number;
  votes: Record<string, number>;
}) {
  const prisma = {
    election: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'e1',
        name: 'test',
        type: opts.type ?? 'GRADUATE_PRESIDENT',
        endTime: new Date(Date.now() - 60_000),
        privateKey,
        candidates: opts.candidates,
      }),
      update: jest.fn().mockResolvedValue({}),
    },
    vote: { findMany: jest.fn().mockResolvedValue(ballots(opts.votes)) },
    eligibleVoter: { count: jest.fn().mockResolvedValue(opts.eligible) },
  };
  const service = new ElectionsService(prisma as any);
  const summary = await service.getAdminSummary('e1');
  return summary.tally as any;
}

const elected = (t: any) => t.result.winners.map((w: any) => w.id);

describe('研究生會長選舉開票（章程第十一條）', () => {
  describe('二人以上參選', () => {
    it('投票數達三分之一，得票多者當選', async () => {
      const t = await tally({ candidates: [A, B], eligible: 30, votes: { [A.id]: 6, [B.id]: 4 } });
      expect(elected(t)).toEqual([A.id]);
      expect(t.result.tie).toBeUndefined();
    });

    it('剛好三分之一（連本數）即達門檻', async () => {
      const t = await tally({ candidates: [A, B], eligible: 30, votes: { [A.id]: 6, [B.id]: 3, '0': 1 } });
      expect(t.totalVotes).toBe(10);
      expect(elected(t)).toEqual([A.id]);
    });

    it('不足三分之一，選舉不成立', async () => {
      const t = await tally({ candidates: [A, B], eligible: 30, votes: { [A.id]: 6, [B.id]: 3 } });
      expect(elected(t)).toEqual([]);
      expect(t.result.note).toContain('未達');
    });

    it('選舉人數無法被 3 整除時，門檻無條件進位', async () => {
      // 31 / 3 = 10.33…，需達 11 票
      const ten = await tally({ candidates: [A, B], eligible: 31, votes: { [A.id]: 6, [B.id]: 4 } });
      expect(elected(ten)).toEqual([]);
      const eleven = await tally({ candidates: [A, B], eligible: 31, votes: { [A.id]: 7, [B.id]: 4 } });
      expect(elected(eleven)).toEqual([A.id]);
    });

    it('最高票同票時不判定當選人，標出同票者待抽籤', async () => {
      const t = await tally({ candidates: [A, B], eligible: 30, votes: { [A.id]: 5, [B.id]: 5 } });
      expect(elected(t)).toEqual([]);
      expect(t.result.tie).toBe(true);
      expect(t.candidates.filter((c: any) => c.isTied).map((c: any) => c.id).sort()).toEqual([A.id, B.id]);
      expect(t.result.note).toContain('抽籤');
    });

    it('不同意票在多人選舉中視為不合法票', async () => {
      const t = await tally({ candidates: [A, B], eligible: 30, votes: { [A.id]: 6, [B.id]: 4, DISAGREE: 2 } });
      expect(t.invalidVotes).toBe(2);
      expect(t.disagreeVotes).toBeUndefined();
    });
  });

  describe('一人參選', () => {
    it('同意票剛好達出席代表二分之一即當選（廢票與不同意票都算出席）', async () => {
      const t = await tally({ candidates: [A], eligible: 30, votes: { [A.id]: 5, DISAGREE: 3, '0': 2 } });
      expect(t.totalVotes).toBe(10);
      expect(t.disagreeVotes).toBe(3);
      expect(t.blankVotes).toBe(2);
      expect(elected(t)).toEqual([A.id]);
    });

    it('同意票未達二分之一，未當選', async () => {
      const t = await tally({ candidates: [A], eligible: 30, votes: { [A.id]: 4, DISAGREE: 5, '0': 1 } });
      expect(elected(t)).toEqual([]);
    });

    it('投票數未達三分之一，即使全數同意也未當選', async () => {
      const t = await tally({ candidates: [A], eligible: 30, votes: { [A.id]: 9 } });
      expect(elected(t)).toEqual([]);
      expect(t.result.note).toContain('選舉不成立');
    });
  });

  it('其他選舉種類的 DISAGREE 選票一律算不合法票', async () => {
    const t = await tally({ type: 'PRESIDENTIAL', candidates: [A], eligible: 30, votes: { [A.id]: 5, DISAGREE: 3 } });
    expect(t.invalidVotes).toBe(3);
    expect(t.disagreeVotes).toBeUndefined();
    expect(t.result.basis).toBeUndefined();
  });
});
