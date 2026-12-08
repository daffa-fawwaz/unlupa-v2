import React, { useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { Printer, X } from "lucide-react";
import {
  JUZ_LIST,
  getQuranPageImageUrl,
  getSurahForPage,
} from "../../data/quranData";
import { Language } from "../../types";

const PAGES_PER_SHEET = 20;

const PRINT_CSS = `
.quran-print-root {
  position: fixed;
  inset: 0;
  z-index: 9999;
  overflow: auto;
  padding: 16px 12px 40px;
  background: #e7ebf1;
  color: #0f172a;
  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif;
  font-variant-numeric: tabular-nums;
}
.quran-print-toolbar {
  position: sticky;
  top: 0;
  z-index: 3;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  max-width: 210mm;
  margin: 0 auto 18px;
  padding: 10px 12px;
  background: #fff;
  border: 1px solid #d9e0e9;
  border-radius: 14px;
  box-shadow: 0 10px 28px rgba(15, 23, 42, 0.14);
}
.quran-print-toolbar p {
  flex: 1 1 240px;
  min-width: 190px;
  margin: 0;
  font-size: 11.5px;
  line-height: 1.4;
  color: #5b6b82;
}
.quran-print-action,
.quran-print-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 36px;
  padding: 0 15px;
  border: 1px solid transparent;
  border-radius: 10px;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}
.quran-print-action { background: #ff6f3d; color: #fff; }
.quran-print-close { background: #f1f5f9; color: #334155; border-color: #d9e0e9; }
.quran-print-sheets { display: flex; flex-direction: column; align-items: center; }

/* ---------- A4 sheet ---------- */
.quran-sheet {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  width: 210mm;
  min-height: 297mm;
  margin: 0 auto 18px;
  padding: 8mm;
  background: #fff;
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.18);
}
.quran-sheet-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 8mm;
  padding-bottom: 2mm;
  border-bottom: 0.5mm solid #0f172a;
}
.quran-sheet-kicker {
  margin: 0 0 1mm;
  font-size: 6.4pt;
  font-weight: 700;
  letter-spacing: 1.3pt;
  text-transform: uppercase;
  color: #64748b;
}
.quran-sheet-heading h1 {
  margin: 0;
  font-size: 15pt;
  font-weight: 800;
  letter-spacing: -0.3pt;
  line-height: 1;
}
.quran-sheet-heading h1 small {
  margin-right: 1.2mm;
  font-size: 8pt;
  font-weight: 700;
  letter-spacing: 0.6pt;
  text-transform: uppercase;
  color: #64748b;
}
.quran-sheet-facts { text-align: right; line-height: 1.35; }
.quran-sheet-span {
  margin: 0;
  font-size: 8pt;
  font-weight: 700;
  color: #0f172a;
}
.quran-sheet-range {
  margin: 0.4mm 0 0;
  font-size: 7pt;
  font-weight: 600;
  color: #64748b;
}
.quran-sheet-fields {
  display: grid;
  grid-template-columns: 1.5fr 1fr 0.7fr;
  gap: 5mm;
  margin: 2mm 0 2.6mm;
  font-size: 7pt;
  font-weight: 700;
  color: #334155;
}
.quran-sheet-fields span { display: flex; align-items: flex-end; gap: 1.4mm; }
.quran-sheet-fields b {
  flex: 1;
  height: 3.6mm;
  border-bottom: 0.3mm dotted #94a3b8;
}

/* ---------- 4 rows x 5 columns ---------- */
.quran-sheet-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 1.6mm;
  direction: rtl;
}
.quran-cell {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 0.7mm;
  border: 0.22mm solid #cfd8e3;
  border-radius: 1.4mm;
  direction: ltr;
  break-inside: avoid;
  page-break-inside: avoid;
}
.quran-cell-meta {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 1mm;
  width: 100%;
  height: 3.2mm;
  margin-bottom: 0.7mm;
  font-size: 6.2pt;
  line-height: 3.2mm;
}
.quran-cell-page { font-weight: 800; color: #0f172a; white-space: nowrap; }
.quran-cell-surah {
  max-width: 19mm;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 500;
  color: #64748b;
  text-align: right;
}
.quran-cell img {
  display: block;
  width: auto;
  height: 50mm;
  max-width: 100%;
  border: 0.15mm solid #e6ebf1;
  background: #fff;
}
.quran-cell-marks {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  align-items: center;
  width: 100%;
  height: 3.6mm;
  margin-top: 0.7mm;
  font-size: 5.4pt;
  color: #0f172a;
}
.quran-cell-marks span {
  display: inline-flex;
  align-items: center;
  gap: 0.6mm;
  white-space: nowrap;
}
.quran-cell-marks span:nth-child(2) { justify-content: center; }
.quran-cell-marks span:nth-child(3) { justify-content: flex-end; }
.quran-cell-marks i {
  display: inline-block;
  width: 2mm;
  height: 2mm;
  border: 0.3mm solid #0f172a;
  border-radius: 50%;
}

.quran-sheet-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4mm;
  margin-top: 2.4mm;
  padding-top: 1.4mm;
  border-top: 0.22mm solid #e2e8f0;
  font-size: 6.2pt;
  color: #94a3b8;
}
.quran-sheet-foot b { color: #475569; font-weight: 700; }

/* ---------- Print ---------- */
@media print {
  @page { size: A4 portrait; margin: 8mm; }
  html, body { background: #fff !important; }
  body > #root { display: none !important; }
  .quran-print-root {
    position: static !important;
    inset: auto !important;
    z-index: auto !important;
    overflow: visible !important;
    padding: 0 !important;
    background: #fff !important;
  }
  .quran-print-toolbar { display: none !important; }
  .quran-print-sheets { display: block !important; }
  .quran-sheet {
    width: auto !important;
    min-height: 0 !important;
    margin: 0 !important;
    padding: 0 !important;
    box-shadow: none !important;
    break-after: page;
    page-break-after: always;
  }
  .quran-sheet:last-child { break-after: auto; page-break-after: auto; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}
`;

interface Props {
  juzNumber: number;
  language: Language;
  onClose: () => void;
}

export const QuranJuzPrintSheet: React.FC<Props> = ({
  juzNumber,
  language,
  onClose,
}) => {
  const juz = JUZ_LIST.find((item) => item.juzNumber === juzNumber);

  const sheets = useMemo(() => {
    if (!juz) return [] as number[][];
    const pages: number[] = [];
    for (let page = juz.startPage; page <= juz.endPage; page += 1) {
      pages.push(page);
    }
    const chunks: number[][] = [];
    for (let index = 0; index < pages.length; index += PAGES_PER_SHEET) {
      chunks.push(pages.slice(index, index + PAGES_PER_SHEET));
    }
    return chunks;
  }, [juz]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  if (!juz) return null;

  const copy =
    language === "en"
      ? {
          kicker: "Murajaah sheet",
          juz: "Juz",
          name: "Name",
          date: "Date",
          signature: "Sign",
          page: "Page",
          pages: "pages",
          sheet: "Sheet",
          notYet: "Not yet",
          fluent: "Fluent",
          mastered: "Mastered",
          instruction: "Circle one: Not yet · Fluent · Mastered",
          print: "Print / Save as PDF",
          close: "Close",
          hint: 'Use "Save as PDF" in the print dialog to keep this sheet as a file.',
        }
      : {
          kicker: "Lembar murajaah",
          juz: "Juz",
          name: "Nama",
          date: "Tanggal",
          signature: "Paraf",
          page: "Hal",
          pages: "halaman",
          sheet: "Lembar",
          notYet: "Belum",
          fluent: "Lancar",
          mastered: "Mutqin",
          instruction: "Lingkari salah satu: Belum · Lancar · Mutqin",
          print: "Cetak / Simpan PDF",
          close: "Tutup",
          hint: 'Pilih "Simpan sebagai PDF" di dialog cetak untuk menyimpan lembar ini sebagai file.',
        };

  return createPortal(
    <div id="quran-print-root" className="quran-print-root">
      <style>{PRINT_CSS}</style>

      <div className="quran-print-toolbar">
        <p>{copy.hint}</p>
        <button
          type="button"
          className="quran-print-action"
          onClick={() => window.print()}
        >
          <Printer className="w-4 h-4" />
          {copy.print}
        </button>
        <button type="button" className="quran-print-close" onClick={onClose}>
          <X className="w-4 h-4" />
          {copy.close}
        </button>
      </div>

      <div className="quran-print-sheets">
        {sheets.map((pages, sheetIndex) => {
          const firstPage = pages[0];
          const lastPage = pages[pages.length - 1];
          return (
            <section
              key={`${juz.juzNumber}-${sheetIndex}`}
              className="quran-sheet"
            >
              <header className="quran-sheet-head">
                <div className="quran-sheet-heading">
                  <p className="quran-sheet-kicker">{copy.kicker}</p>
                  <h1>
                    <small>{copy.juz}</small>
                    {juz.juzNumber}
                  </h1>
                </div>
                <div className="quran-sheet-facts">
                  <p className="quran-sheet-span">{juz.surahSpan}</p>
                  <p className="quran-sheet-range">
                    {copy.page} {firstPage}–{lastPage} · {pages.length}{" "}
                    {copy.pages}
                  </p>
                </div>
              </header>

              <div className="quran-sheet-fields">
                <span>
                  {copy.name} <b />
                </span>
                <span>
                  {copy.date} <b />
                </span>
                <span>
                  {copy.signature} <b />
                </span>
              </div>

              <div className="quran-sheet-grid">
                {pages.map((pageNumber) => {
                  const surah = getSurahForPage(pageNumber);
                  return (
                    <article key={pageNumber} className="quran-cell">
                      <div className="quran-cell-meta">
                        <span className="quran-cell-page">
                          {copy.page} {pageNumber}
                        </span>
                        <span className="quran-cell-surah">
                          {surah.nameEn}
                        </span>
                      </div>
                      <img
                        src={getQuranPageImageUrl(pageNumber, 1260)}
                        alt={`${copy.page} ${pageNumber} — ${surah.nameEn}`}
                        loading="eager"
                        decoding="sync"
                      />
                      <div className="quran-cell-marks">
                        <span>
                          <i />
                          {copy.notYet}
                        </span>
                        <span>
                          <i />
                          {copy.fluent}
                        </span>
                        <span>
                          <i />
                          {copy.mastered}
                        </span>
                      </div>
                    </article>
                  );
                })}
              </div>

              <footer className="quran-sheet-foot">
                <span>{copy.instruction}</span>
                <span>
                  <b>Unlupa</b> · {copy.sheet} {sheetIndex + 1}/{sheets.length}
                </span>
              </footer>
            </section>
          );
        })}
      </div>
    </div>,
    document.body,
  );
};
