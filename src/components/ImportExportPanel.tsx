import { useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { api, type ImportResult } from '../api';

interface ImportExportPanelProps {
  token: string;
  canWrite: boolean;
  onImported: (msg: string) => Promise<void>;
  onError: (msg: string) => void;
}

const SAMPLE_COMPANY_CSV = `legal_name,common_name,corporate_group_name,ownership_type,country_of_origin,market_category_id,headquarters_province,main_commodities
PT Vale Indonesia Tbk,Vale Indonesia,MIND ID / Vale Base Metals,Publicly Listed,Indonesia,mkt-01,DKI Jakarta,Nickel
PT Sample Industrial Nusantara,Sample Industrial,Sample Group,Private Domestic,Indonesia,mkt-05,West Java,Specialty Chemicals`;

export function ImportExportPanel({
  token,
  canWrite,
  onImported,
  onError,
}: ImportExportPanelProps) {
  const [scope, setScope] = useState<'companies' | 'facilities'>('companies');
  const [format, setFormat] = useState<'csv' | 'json'>('csv');
  const [payload, setPayload] = useState('');
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);

  const handleExport = async (
    expScope: 'companies' | 'facilities' | 'epc_contractors' | 'epc_projects',
    expFormat: 'csv' | 'json'
  ) => {
    setExporting(true);
    try {
      await api.downloadExport(token, expScope, expFormat);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <h2 className="text-base font-bold text-slate-900">Export National Industrial Database</h2>
        <p className="mt-1 text-xs text-slate-500">
          Download structured master datasets (with CMP-XXXX / PLT-XXXX / PRJ-XXXX IDs, EPC tiers,
          market linkages, completeness scores, and coordinates) in CSV or JSON format.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExport('companies', 'csv')}
            className="inline-flex items-center gap-2 rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            Export Companies (CSV)
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExport('companies', 'json')}
            className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export Companies (JSON)
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExport('facilities', 'csv')}
            className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export Facilities (CSV)
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExport('facilities', 'json')}
            className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export Facilities (JSON)
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExport('epc_contractors', 'csv')}
            className="inline-flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            <Download className="h-3.5 w-3.5" />
            Export EPC Contractors (CSV)
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExport('epc_projects', 'csv')}
            className="inline-flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            <Download className="h-3.5 w-3.5" />
            Export EPC Projects (CSV)
          </button>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">Import &amp; Deduplicate Records</h2>
            <p className="mt-1 text-xs text-slate-500">
              All imported rows run through name normalization and alias duplicate detection. New
              entries are staged as <span className="font-semibold">To Verify</span> in the Review Queue.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setScope('companies');
              setFormat('csv');
              setPayload(SAMPLE_COMPANY_CSV);
            }}
            className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Load Sample CSV (Includes Duplicate Test)
          </button>
        </div>

        {!canWrite ? (
          <p className="text-xs text-amber-800">
            Your current role does not have permission to import new records.
          </p>
        ) : (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setImporting(true);
              setResult(null);
              try {
                const res = await api.importDatabase(token, { scope, format, payload });
                setResult(res);
                await onImported(
                  `Import finished: ${res.created} created, ${res.duplicates_skipped} duplicates skipped, ${res.errors} errors.`
                );
              } catch (err) {
                onError(err instanceof Error ? err.message : 'Import failed.');
              } finally {
                setImporting(false);
              }
            }}
            className="space-y-4"
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Target Dataset</label>
                <select
                  value={scope}
                  onChange={(e) => setScope(e.target.value as 'companies' | 'facilities')}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="companies">Company Master</option>
                  <option value="facilities">Plant &amp; Facility Master</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Format</label>
                <select
                  value={format}
                  onChange={(e) => setFormat(e.target.value as 'csv' | 'json')}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="csv">CSV</option>
                  <option value="json">JSON Array</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Or Upload File</label>
                <input
                  type="file"
                  accept=".csv,.json,.txt"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    if (file.name.endsWith('.json')) setFormat('json');
                    else setFormat('csv');
                    void file.text().then((txt) => setPayload(txt));
                  }}
                  className="mt-1 block w-full text-xs text-slate-600"
                />
              </div>
            </div>

            <textarea
              required
              rows={7}
              value={payload}
              onChange={(e) => setPayload(e.target.value)}
              placeholder={
                format === 'csv'
                  ? 'Paste CSV with header row (e.g., legal_name,common_name,headquarters_province,...)'
                  : 'Paste JSON array of objects...'
              }
              className="w-full rounded-md border border-slate-300 p-3 font-mono text-xs focus:border-slate-900 focus:outline-none"
            />

            <button
              type="submit"
              disabled={importing}
              className="inline-flex items-center gap-2 rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              {importing ? 'Validating & Importing...' : 'Run Validated Import'}
            </button>
          </form>
        )}

        {result && (
          <div className="border-t border-slate-200 pt-4 space-y-3">
            <div className="flex flex-wrap gap-6 text-xs">
              <span>
                Created: <strong className="font-mono text-emerald-700">{result.created}</strong>
              </span>
              <span>
                Duplicates Skipped:{' '}
                <strong className="font-mono text-amber-700">{result.duplicates_skipped}</strong>
              </span>
              <span>
                Errors: <strong className="font-mono text-rose-700">{result.errors}</strong>
              </span>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {result.details.map((d, idx) => (
                <div key={idx} className="flex items-center justify-between gap-4 py-2">
                  <span>
                    <span className="font-mono text-slate-400">Row {d.row}</span> ·{' '}
                    <span className="font-semibold text-slate-800">{d.name}</span>
                  </span>
                  <span
                    className={
                      d.status === 'created'
                        ? 'text-emerald-700'
                        : d.status === 'duplicate'
                        ? 'text-amber-700'
                        : 'text-rose-700'
                    }
                  >
                    {d.message}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
