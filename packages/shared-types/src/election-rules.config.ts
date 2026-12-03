// The election rule winning threshold

export interface ElectionRule {
  quota: number;          // How many group need to be select
  thresholdRate?: number;  // The winning threshold
  walkoverThresholdRate?: number; // Specify walkover threshold
  // 以整數分母表示的比例門檻，避免 1/3 這類比例的浮點誤差。
  // 例如 3 代表「三分之一以上」，比對時以 votes * 3 >= total 計算。
  turnoutDenominator?: number; // 投票數須達選舉人數的 1/N 以上，選舉才成立
  walkoverConsentDenominator?: number; // 一人參選時，同意票須達投票數的 1/N 以上
}

export const ELECTION_RULES: Record<string, ElectionRule> = {
  PRESIDENTIAL: {
    quota: 1,
    walkoverThresholdRate: 0.05,
  },
  DISTRICT_COUNCILOR: {
    quota: 1,
  },
  AT_LARGE_COUNCILOR: {
    quota: 16,
    thresholdRate: 0.01,
  },
  // 國立彰化師範大學研究生聯合自治會組織章程 第十一條
  GRADUATE_PRESIDENT: {
    quota: 1,
    turnoutDenominator: 3,
    walkoverConsentDenominator: 2,
  },
};

export enum VOTE_RULES{
    BLANK_VOTE = "0",
    // 一人參選的同意票制選舉才有「不同意」選項
    DISAGREE = "DISAGREE",
};
