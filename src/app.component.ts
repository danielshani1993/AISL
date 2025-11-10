import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { CommonModule, CurrencyPipe } from '@angular/common';
import { GeminiService } from './services/gemini.service';
import {
  HistoricalLendingData,
  StockReport,
} from './models/stock-report.model';

// Declaring external libraries for TypeScript
declare var jsPDF: any;
declare var html2canvas: any;

interface ChartData {
  width: number;
  height: number;
  pathFee: string;
  pathPrice: string;
  gradientPathPrice: string;
  points: Array<{ cx: number; cyFee: number; cyPrice: number; data: HistoricalLendingData }>;
  yAxisLabelsFee: Array<{ y: number; label: string }>;
  yAxisLabelsPrice: Array<{ y: number; label: string }>;
  startDate: string;
  endDate: string;
}

interface Tooltip {
  visible: boolean;
  content: HistoricalLendingData | null;
  x: number;
  y: number;
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, CurrencyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class AppComponent implements OnInit {
  private readonly geminiService = inject(GeminiService);
  private readonly storageKey = 'ai_stock_report_last_identifier';

  identifier = signal('');
  loading = signal(false);
  isDownloadingPdf = signal(false);
  error = signal<string | null>(null);
  report = signal<StockReport | null>(null);
  sources = signal<any[]>([]);
  tooltip = signal<Tooltip>({ visible: false, content: null, x: 0, y: 0 });
  hoveredPointIndex = signal<number | null>(null);

  // Chart interaction signals
  zoomLevel = signal(1); // 1 = 100% view, > 1 is zoomed in
  panOffset = signal(0); // index offset from the start of the data array

  chartData = computed<ChartData | null>(() => {
    const rpt = this.report();
    if (!rpt?.securitiesLending?.historicalData?.length) {
      return null;
    }

    const fullData = rpt.securitiesLending.historicalData.slice().reverse();
    const totalPoints = fullData.length;
    
    const zoom = this.zoomLevel();
    const visiblePointsCount = Math.max(5, Math.floor(totalPoints / zoom));
    const maxOffset = Math.max(0, totalPoints - visiblePointsCount);
    const pan = Math.min(this.panOffset(), maxOffset);
    const data = fullData.slice(pan, pan + visiblePointsCount);

    if (data.length < 2) return null;

    const width = 500;
    const height = 200;
    const padding = { top: 10, right: 40, bottom: 20, left: 35 };

    const maxFee = Math.max(...data.map((d) => d.borrowFeeRate ?? 0), 0);
    const yMaxFee = maxFee > 0 ? Math.ceil(maxFee / 2) * 2 + 2 : 10;
    const yScaleFee = (value: number) => height - padding.bottom - ((value ?? 0) / yMaxFee) * (height - padding.top - padding.bottom);

    const prices = data.map(d => d.closePrice ?? 0);
    const minPrice = Math.min(...prices);
    const maxPrice = Math.max(...prices);
    const priceRange = maxPrice - minPrice;
    const yMaxPrice = maxPrice + priceRange * 0.1;
    const yMinPrice = Math.max(0, minPrice - priceRange * 0.1);
    
    const yScalePrice = (value: number) => {
      const range = yMaxPrice - yMinPrice;
      if (range === 0) {
        return height - padding.bottom - (height - padding.top - padding.bottom) / 2;
      }
      return height - padding.bottom - (((value ?? 0) - yMinPrice) / range) * (height - padding.top - padding.bottom);
    };

    const xScale = (index: number) => padding.left + (index / (data.length - 1)) * (width - padding.left - padding.right);

    const points = data.map((d, i) => ({
      cx: xScale(i),
      cyFee: yScaleFee(d.borrowFeeRate ?? 0),
      cyPrice: yScalePrice(d.closePrice ?? 0),
      data: d,
    }));

    const pathFee = points.map((p, i) => (i === 0 ? 'M' : 'L') + `${p.cx},${p.cyFee}`).join(' ');
    const pathPrice = points.map((p, i) => (i === 0 ? 'M' : 'L') + `${p.cx},${p.cyPrice}`).join(' ');
      
    const gradientPathPrice = `${pathPrice} L${points[points.length - 1].cx},${height - padding.bottom} L${points[0].cx},${height - padding.bottom} Z`;

    const yAxisLabelsFee = [0, yMaxFee / 2, yMaxFee].map((value) => ({
      y: yScaleFee(value),
      label: `${(value ?? 0).toFixed(1)}%`,
    }));
    
    const priceLabelCount = 3;
    const yAxisLabelsPrice = Array.from({ length: priceLabelCount + 1 }).map((_, i) => {
        const value = yMinPrice + (i / priceLabelCount) * (yMaxPrice - yMinPrice);
        return {
            y: yScalePrice(value),
            label: `${(value ?? 0).toFixed(2)}`,
        }
    });

    return {
      width,
      height,
      pathFee,
      pathPrice,
      gradientPathPrice,
      points,
      yAxisLabelsFee,
      yAxisLabelsPrice,
      startDate: new Date(data[0].date).toLocaleDateString('en-US', { month: 'short', day: 'numeric'}),
      endDate: new Date(data[data.length - 1].date).toLocaleDateString('en-US', { month: 'short', day: 'numeric'}),
    };
  });

  canPanLeft = computed(() => this.panOffset() > 0);
  canPanRight = computed(() => {
    const dataLength = this.report()?.securitiesLending.historicalData.length ?? 0;
    if (dataLength === 0) return false;
    const visiblePoints = Math.max(5, Math.floor(dataLength / this.zoomLevel()));
    return this.panOffset() < dataLength - visiblePoints;
  });
  canZoomIn = computed(() => this.zoomLevel() < 5);
  canZoomOut = computed(() => this.zoomLevel() > 1);

  ngOnInit() {
    const lastIdentifier = localStorage.getItem(this.storageKey);
    if (lastIdentifier) {
      this.identifier.set(lastIdentifier);
      this.generateReport();
    }
  }

  async generateReport(event?: Event) {
    if (event) event.preventDefault();
    const identifierValue = this.identifier().trim();
    if (!identifierValue) return;

    localStorage.setItem(this.storageKey, identifierValue);
    this.loading.set(true);
    this.error.set(null);
    this.report.set(null);
    this.sources.set([]);
    this.resetZoom();

    try {
      const { report, sources } = await this.geminiService.generateStockReport(identifierValue);
      this.report.set(report);
      this.sources.set(sources);
    } catch (e: any) {
      this.error.set(e.message || 'An unexpected error occurred.');
    } finally {
      this.loading.set(false);
    }
  }

  zoomIn() {
    const currentZoom = this.zoomLevel();
    const newZoom = Math.min(currentZoom * 1.5, 5);
    if (newZoom === currentZoom) return;

    const dataLength = this.report()?.securitiesLending.historicalData.length ?? 0;
    const oldVisibleCount = Math.max(5, Math.floor(dataLength / currentZoom));
    const newVisibleCount = Math.max(5, Math.floor(dataLength / newZoom));
    
    const currentCenterIndex = this.panOffset() + oldVisibleCount / 2;
    const newPanOffset = Math.round(currentCenterIndex - newVisibleCount / 2);
    
    const maxOffset = Math.max(0, dataLength - newVisibleCount);
    const clampedOffset = Math.max(0, Math.min(newPanOffset, maxOffset));
    
    this.panOffset.set(clampedOffset);
    this.zoomLevel.set(newZoom);
  }

  zoomOut() {
      const currentZoom = this.zoomLevel();
      const newZoom = Math.max(currentZoom / 1.5, 1);
      if (newZoom === currentZoom) return;

      if (newZoom <= 1) {
          this.resetZoom();
          return;
      }

      const dataLength = this.report()?.securitiesLending.historicalData.length ?? 0;
      const oldVisibleCount = Math.max(5, Math.floor(dataLength / currentZoom));
      const newVisibleCount = Math.max(5, Math.floor(dataLength / newZoom));

      const currentCenterIndex = this.panOffset() + oldVisibleCount / 2;
      const newPanOffset = Math.round(currentCenterIndex - newVisibleCount / 2);

      const maxOffset = Math.max(0, dataLength - newVisibleCount);
      const clampedOffset = Math.max(0, Math.min(newPanOffset, maxOffset));

      this.panOffset.set(clampedOffset);
      this.zoomLevel.set(newZoom);
  }

  panLeft() {
      const dataLength = this.report()?.securitiesLending.historicalData.length ?? 0;
      const step = Math.max(1, Math.floor(dataLength / 10));
      this.panOffset.update(offset => Math.max(0, offset - step));
  }

  panRight() {
      const dataLength = this.report()?.securitiesLending.historicalData.length ?? 0;
      const visiblePoints = Math.max(5, Math.floor(dataLength / this.zoomLevel()));
      const maxOffset = dataLength - visiblePoints;
      const step = Math.max(1, Math.floor(dataLength / 10));
      this.panOffset.update(offset => Math.min(maxOffset, offset + step));
  }

  resetZoom() {
      this.zoomLevel.set(1);
      this.panOffset.set(0);
  }

  getSqueezeSignalColor(active: boolean): string {
    return active
      ? 'bg-red-50 border-red-500 text-red-900'
      : 'bg-green-50 border-green-500 text-green-900';
  }

  getRecommendationColor(rating: 'Buy' | 'Hold' | 'Sell'): string {
    switch (rating) {
      case 'Buy': return 'bg-green-100 border-green-400 text-green-800';
      case 'Hold': return 'bg-amber-100 border-amber-400 text-amber-800';
      case 'Sell': return 'bg-red-100 border-red-400 text-red-800';
      default: return 'bg-gray-100 border-gray-400 text-gray-800';
    }
  }

  showTooltip(event: MouseEvent, data: HistoricalLendingData, index: number) {
    const formattedData = { ...data, date: new Date(data.date).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric'}) };
    this.tooltip.set({ visible: true, content: formattedData, x: event.clientX, y: event.clientY });
    this.hoveredPointIndex.set(index);
  }

  hideTooltip() {
    this.tooltip.update((t) => ({ ...t, visible: false }));
    this.hoveredPointIndex.set(null);
  }

  async downloadReportAsPdf() {
    const report = this.report();
    if (!report) return;

    this.isDownloadingPdf.set(true);

    try {
      const { jsPDF } = (window as any).jspdf;
      const doc = new jsPDF({ orientation: 'p', unit: 'px', format: 'a4' });

      const pageHeight = doc.internal.pageSize.getHeight();
      const pageWidth = doc.internal.pageSize.getWidth();
      const margin = 40;
      const contentWidth = pageWidth - margin * 2;
      let yPos = 0;

      const safeString = (value: unknown, fallback: string = '-'): string => String(value ?? fallback).trim() || fallback;
      
      const addHeader = () => {
        yPos = margin;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(24);
        doc.setTextColor(15, 23, 42);
        doc.text(safeString(report.ticker) + ' - AI Short Interest Analysis', margin, yPos);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        doc.setTextColor(100, 116, 139);
        yPos += 15;
        doc.text(`Report Generated: ${new Date().toLocaleDateString('en-US', { dateStyle: 'long' })}`, margin, yPos);
        yPos += 25;
      };

      const addPageIfNeeded = (spaceNeeded: number) => {
        if (yPos + spaceNeeded > pageHeight - margin) {
          doc.addPage();
          addHeader();
        }
      };

      const addSectionTitle = (title: string) => {
        addPageIfNeeded(30);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(14);
        doc.setTextColor(30, 64, 175);
        doc.text(title, margin, yPos);
        yPos += 10;
        doc.setDrawColor(226, 232, 240);
        doc.line(margin, yPos, pageWidth - margin, yPos);
        yPos += 20;
      };

      const addBodyText = (text: unknown) => {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        doc.setTextColor(51, 65, 85);
        const lines = doc.splitTextToSize(safeString(text), contentWidth);
        addPageIfNeeded(lines.length * 12 + 10);
        doc.text(lines, margin, yPos);
        yPos += lines.length * 12 + 10;
      };
      
      const addTwoColumnList = (items: { label: unknown, value: unknown }[]) => {
        doc.setFontSize(10);
        const col1X = margin;
        const col2X = pageWidth / 2 + 20;
        items.forEach(item => {
           addPageIfNeeded(15);
           doc.setFont('helvetica', 'bold');
           doc.setTextColor(71, 85, 105);
           doc.text(safeString(item.label), col1X, yPos);
           doc.setFont('courier', 'normal');
           doc.setTextColor(30, 64, 175);
           doc.text(safeString(item.value), col2X, yPos);
           yPos += 15;
        });
        yPos += 10;
      }

      addHeader();
      
      addSectionTitle('Short Squeeze Signal');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      doc.setTextColor(report.shortSqueezeSignal.active ? '#dc2626' : '#16a34a');
      doc.text(safeString(report.shortSqueezeSignal.message), margin, yPos);
      yPos += 20;
      addBodyText(report.shortSqueezeSignal.details.join('\n'));

      addSectionTitle('Key Short Interest Metrics');
      const shortMetrics = [
          { label: 'Short % of Float', value: safeString(report.shortInterest.shortPercentageOfFloat, '0.0') + '%' },
          { label: 'Shares Short', value: safeString(report.shortInterest.sharesShort) },
          { label: 'Days to Cover', value: safeString(report.securitiesLending.daysToCover, '0.0') },
          { label: 'Settlement Date', value: safeString(report.shortInterest.settlementDate) },
      ];
      addTwoColumnList(shortMetrics);

      addSectionTitle('Key Lending Metrics');
      const lendingMetrics = [
          { label: 'Borrow Fee Rate', value: safeString(report.securitiesLending.borrowFeeRate, '0.00') + '%' },
          { label: 'Utilization Rate', value: safeString(report.securitiesLending.utilizationRate, '0.00') + '%' },
          { label: 'On-Loan Value', value: safeString(report.securitiesLending.onLoanValue) },
          { label: 'Demand Level', value: safeString(report.securitiesLending.demandLevel) },
      ];
      addTwoColumnList(lendingMetrics);

      addSectionTitle('Price vs. Borrow Fee Trend');
      const chartElement = document.getElementById('lendingChartContainer');
      if (chartElement) {
        const controls = chartElement.querySelector('#chartControls');
        const originalDisplay = controls ? (controls as HTMLElement).style.display : '';
        if (controls) (controls as HTMLElement).style.display = 'none';
        
        const canvas = await html2canvas(chartElement, { scale: 3, backgroundColor: null });
        
        if (controls) (controls as HTMLElement).style.display = originalDisplay;

        const imgData = canvas.toDataURL('image/png');
        const imgProps = doc.getImageProperties(imgData);
        const imgHeight = (imgProps.height * contentWidth) / imgProps.width;
        addPageIfNeeded(imgHeight + 20);
        doc.addImage(imgData, 'PNG', margin, yPos, contentWidth, imgHeight);
        yPos += imgHeight + 20;
      }
      
      addSectionTitle('Data Sources');
      const sources = this.sources();
      if (sources.length > 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(6, 182, 212);
        for (const source of sources) {
            const url = safeString(source.web.uri, '#');
            const title = safeString(source.web.title || url, url);
            const lines = doc.splitTextToSize(title, contentWidth);
            addPageIfNeeded(lines.length * 12 + 5);
            doc.textWithLink(lines.join(' '), margin, yPos, { url });
            yPos += (lines.length * 12) + 5;
        }
      }

      const pageCount = doc.internal.getNumberOfPages();
      for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFontSize(8);
        doc.setTextColor(148, 163, 184);
        doc.text(`Page ${i} of ${pageCount}`, pageWidth / 2, pageHeight - 20, { align: 'center' });
      }

      doc.save(`${safeString(report.ticker, 'report')}_Short_Interest_Report.pdf`);

    } catch (err) {
      console.error('Failed to generate PDF:', err);
      this.error.set('Could not generate the PDF report. Please try again.');
    } finally {
      this.isDownloadingPdf.set(false);
    }
  }
}
