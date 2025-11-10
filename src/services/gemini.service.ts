import { Injectable } from '@angular/core';
import { GoogleGenAI } from '@google/genai';
import { StockReport } from '../models/stock-report.model';

@Injectable({
  providedIn: 'root',
})
export class GeminiService {
  private readonly ai = new GoogleGenAI({ apiKey: process.env.API_KEY! });
  private readonly model = 'gemini-2.5-flash';

  async generateStockReport(
    identifier: string
  ): Promise<{ report: StockReport; sources: any[] }> {
    const prompt = `Generate a comprehensive short interest and securities lending report for the stock identified by the following ticker or ISIN: "${identifier}".
Act as a quantitative analyst specializing in short squeeze signals. Your analysis must be data-driven, precise, and actionable for a professional trader or broker.
Use real-time or the latest available data for all metrics.

The output MUST be a single, raw JSON object without any markdown formatting (e.g., no \`\`\`json).
The JSON object must conform strictly to this TypeScript interface:

interface StockReport {
  ticker: string; // The official ticker symbol.
  currentPrice: { 
    value: number; 
    currency: string;
    change: number; // Daily change
    changePercent: number; // Daily change in percent
  };
  summary: string; // A concise summary of the overall short interest and lending situation.
  keyFinancials: Array<{ metric: string; value: string; }>; // e.g., Market Cap, P/E Ratio
  recommendation: { 
    rating: 'Buy' | 'Hold' | 'Sell'; // Your overall recommendation based on the data.
    justification: string; 
  };
  shortInterest: {
    shortPercentageOfFloat: number; // e.g. 21.5
    sharesShort: string; // e.g., "15.2M"
    settlementDate: string; // "YYYY-MM-DD", latest available date for short interest data.
  };
  shortSqueezeSignal: {
    active: boolean; // True if a short squeeze risk is detected.
    message: string; // A clear, concise message about the signal. e.g., "Elevated Short Squeeze Risk Detected."
    details: string[]; // Bullet points explaining why the signal is active. e.g., ["Short interest is critically high (>20%)", "Borrow costs are increasing, indicating high demand for shorting."]
  };
  securitiesLending: {
    demandLevel: 'High' | 'Moderate' | 'Low';
    suitability: string; // A qualitative assessment of suitability for borrowing.
    summary: string; // Summary of lending activity.
    utilizationRate: number; // as a percentage, e.g. 85.5
    onLoanValue: string; // e.g., "$1.2B"
    daysToCover: number; // e.g., 3.5
    borrowFeeRate: number; // as a percentage, e.g., 12.75
    rebateRate: number; // as a percentage, e.g., -0.5
    historicalData: Array<{ 
      date: string; // "YYYY-MM-DD"
      borrowFeeRate: number; 
      utilizationRate: number;
      closePrice: number; // Daily closing price
    }>; // Provide daily data points for the last 30 days.
  };
}

// Logic for shortSqueezeSignal.active:
// Set to 'true' if (shortPercentageOfFloat > 20) AND (daysToCover > 3) AND (borrowFeeRate > 10).
// Otherwise set to 'false'. The message and details should reflect the findings.
`;

    try {
      const result = await this.ai.models.generateContent({
        model: this.model,
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      });

      const sources =
        result.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];

      let report: StockReport;
      try {
        const responseText = result.text.trim();
        const jsonText = responseText.startsWith('```json')
          ? responseText.substring(7, responseText.length - 3).trim()
          : responseText;
        report = JSON.parse(jsonText);
      } catch (e) {
        console.error('Failed to parse Gemini response as JSON:', result.text, e);
        throw new Error(
          'The AI returned an invalid data format. Please try again.'
        );
      }

      return { report, sources };
    } catch (error) {
      console.error('Error generating stock report:', error);
      if (error instanceof Error) {
        throw error;
      }
      throw new Error(
        'An unknown error occurred while communicating with the Gemini API.'
      );
    }
  }
}