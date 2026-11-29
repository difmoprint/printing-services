const PRICING_TABLE = {
  bw: { a4: 2, a3: 5 },
  color: { a4: 10, a3: 20 },
};

function calculatePrintQuote({ pageCount, colorMode, paperSize, sides, copies, pricing }) {
  const safePages = Math.max(1, Math.floor(Number(pageCount) || 1));
  const safeCopies = Math.min(100, Math.max(1, Math.floor(Number(copies) || 1)));
  const mode = colorMode === 'color' ? 'color' : 'bw';
  const size = paperSize === 'a3' ? 'a3' : 'a4';
  const sideMode = sides === 'double' ? 'double' : 'single';

  const table = pricing || PRICING_TABLE;
  const unitPriceInr = Number(table?.[mode]?.[size] ?? PRICING_TABLE[mode][size]);
  const totalPagesToPrint = safePages * safeCopies;
  const totalPriceInr = Number((totalPagesToPrint * unitPriceInr).toFixed(2));
  const secondsPerPage = mode === 'color' ? 8 : 4;
  const duplexOverhead = sideMode === 'double' ? Math.ceil(totalPagesToPrint / 2) * 1.5 : 0;
  const estimatedSeconds = Math.max(8, Math.round(5 + totalPagesToPrint * secondsPerPage + duplexOverhead));

  return {
    pageCount: safePages,
    colorMode: mode,
    paperSize: size,
    sides: sideMode,
    copies: safeCopies,
    unitPriceInr,
    totalPriceInr,
    estimatedSeconds,
  };
}

module.exports = { PRICING_TABLE, calculatePrintQuote };
