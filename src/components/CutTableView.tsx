import React, { useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { SimulationResult } from '../types/cnc';
import { generateCutCsv } from '../engine/kinematics';

interface CutTableViewProps {
  sim: SimulationResult;
  selectedCutIndex: number | null;
  onJumpToCut: (index: number) => void;
}

export const CutTableView: React.FC<CutTableViewProps> = ({
  sim,
  selectedCutIndex,
  onJumpToCut,
}) => {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const pageSize = 50;

  const filtered = useMemo(() => {
    const q = query.trim();
    if (!q) return sim.cuts;
    return sim.cuts.filter(
      (c) =>
        String(c.index).includes(q) ||
        c.bAngleDeg.toFixed(1).includes(q) ||
        c.xPosMm.toFixed(2).includes(q)
    );
  }, [sim.cuts, query]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const pageRows = filtered.slice(safePage * pageSize, (safePage + 1) * pageSize);

  const handleDownloadCsv = () => {
    const csv = generateCutCsv(sim);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ringcut-schedule-${sim.cuts.length}-cuts.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-slate-50">
      {/* Toolbar */}
      <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
              placeholder="Filter cut #, B-angle, or X..."
              className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded w-56 focus:outline-none focus:ring-1 focus:ring-blue-600 focus:border-blue-600"
            />
          </div>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            {filtered.length.toLocaleString()} cuts
          </span>
        </div>

        <button
          type="button"
          onClick={handleDownloadCsv}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Download CSV</span>
        </button>
      </div>

      {/* Table Container */}
      <div className="flex-1 overflow-auto p-4 sm:p-5">
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-3">Cut #</th>
                  <th className="py-2.5 px-3">Cycle</th>
                  <th className="py-2.5 px-3">Time (s)</th>
                  <th className="py-2.5 px-3">Rev</th>
                  <th className="py-2.5 px-3">B-Angle (°)</th>
                  <th className="py-2.5 px-3">Circ. (mm)</th>
                  <th className="py-2.5 px-3">X Pos (mm)</th>
                  <th className="py-2.5 px-3">C-Angle (°)</th>
                  <th className="py-2.5 px-3">A-Angle (°)</th>
                  <th className="py-2.5 px-3">Length (mm)</th>
                  <th className="py-2.5 px-3">V-Width (mm)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs font-mono tabular-nums">
                {pageRows.map((cut) => {
                  const isSelected = selectedCutIndex === cut.index;
                  return (
                    <tr
                      key={cut.index}
                      onClick={() => onJumpToCut(cut.index)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-blue-50 text-blue-900'
                          : 'hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <td className="py-2 px-3 font-semibold text-slate-900">{cut.index}</td>
                      <td className={`py-2 px-3 font-medium ${cut.cycle === 2 ? 'text-teal-700' : 'text-slate-600'}`}>
                        C{cut.cycle}
                      </td>
                      <td className="py-2 px-3">{cut.timeSec.toFixed(3)}</td>
                      <td className="py-2 px-3">{cut.revolution}</td>
                      <td className="py-2 px-3">{cut.bAngleDeg.toFixed(2)}°</td>
                      <td className="py-2 px-3">{cut.circumferenceMm.toFixed(3)}</td>
                      <td className="py-2 px-3">{cut.xPosMm.toFixed(3)}</td>
                      <td className="py-2 px-3">{cut.cAngleDeg.toFixed(2)}°</td>
                      <td className="py-2 px-3">{cut.aAngleDeg.toFixed(2)}°</td>
                      <td className="py-2 px-3 text-blue-700">{cut.cutLengthMm.toFixed(3)}</td>
                      <td className="py-2 px-3 text-blue-700">{cut.cutWidthTotalMm.toFixed(3)}</td>
                    </tr>
                  );
                })}
                {pageRows.length === 0 && (
                  <tr>
                    <td colSpan={11} className="py-8 text-center font-sans text-xs text-slate-500">
                      No cuts match your filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
            <span>
              Click any row to highlight and inspect that cut on the 2D surface diagram.
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={safePage === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="px-2.5 py-1 rounded border border-slate-300 bg-white disabled:opacity-40 hover:bg-slate-100 transition-colors"
              >
                Previous
              </button>
              <span className="font-mono tabular-nums">
                {safePage + 1} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages - 1}
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                className="px-2.5 py-1 rounded border border-slate-300 bg-white disabled:opacity-40 hover:bg-slate-100 transition-colors"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
