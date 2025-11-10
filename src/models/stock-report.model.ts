export interface StockReport {
  ticker: string;
  currentPrice: Price;
  summary: string;
  keyFinancials: KeyFinancial[];
  recommendation: Recommendation;
  shortInterest: ShortInterest;
  shortSqueezeSignal: ShortSqueezeSignal;
  securitiesLending: SecuritiesLending;
}

export interface Price {
  value: number;
  currency: string;
  change: number;
  changePercent: number;
}

export interface KeyFinancial {
  metric: string;
  value: string;
}

export interface Recommendation {
  rating: 'Buy' | 'Hold' | 'Sell';
  justification: string;
}

export interface ShortInterest {
  shortPercentageOfFloat: number;
  sharesShort: string;
  settlementDate: string;
}

export interface ShortSqueezeSignal {
  active: boolean;
  message: string;
  details: string[];
}

export interface SecuritiesLending {
  demandLevel: 'High' | 'Moderate' | 'Low';
  suitability: string;
  summary: string;
  utilizationRate: number;
  onLoanValue: string;
  daysToCover: number;
  borrowFeeRate: number;
  rebateRate: number;
  historicalData: HistoricalLendingData[];
}

export interface HistoricalLendingData {
  date: string; // "YYYY-MM-DD"
  borrowFeeRate: number;
  utilizationRate: number;
  closePrice: number;
}