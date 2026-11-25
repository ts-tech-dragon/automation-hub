export interface marketData {
  nifty: string;
  sensex: string;
  timestamp: string;
}

export interface JobDataResponse {
  company: string;
  title: string;
  location: string;
  link: string;
  source: string;
  mail?: string | null;
}

export interface WatchlistStock {
  "sr.": number;
  name: string;
  symbol: string; // e.g. 'NSE:LAURUSLABS' or 'BOM:539336'
  price: number;
  priceBeforeOneWeek: number;
  weekChange: number; // 1W change as decimal (e.g. 0.0207 = 2.07%)
  todayChange: number; // 1D change as decimal (e.g. 0.0320 = 3.20%)
  cleanName: string;
  cleanSymbol: string;
  change: number; // 1D change as percentage (e.g. 3.21)
}
