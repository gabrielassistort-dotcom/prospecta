import React, { useCallback, useState } from 'react';
import { Upload, FileText, X, AlertCircle } from 'lucide-react';

interface CsvUploaderProps { onDataParsed: (headers: string[], rows: string[][]) => void; }

function detectDelimiter(firstLine: string): string {
  const delimiters = [';', ',', '\t', '|'];
  let best = ',', max = 0;
  for (const d of delimiters) {
    const count = (firstLine.match(new RegExp(d === '|' ? '\\|' : d, 'g')) || []).length;
    if (count > max) { max = count; best = d; }
  }
  return best;
}

function parseCSV(text: string) {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) return { headers: [] as string[], rows: [] as string[][] };
  const d = detectDelimiter(lines[0]);
  const headers = lines[0].split(d).map(h => h.trim().replace(/^["']|["']$/g, ''));
  const rows = lines.slice(1).map(l => l.split(d).map(c => c.trim().replace(/^["']|["']$/g, '')));
  return { headers, rows };
}

const CsvUploader: React.FC<CsvUploaderProps> = ({ onDataParsed }) => {
  const [fileName, setFileName] = useState<string | null>(null);
  const [previewHeaders, setPreviewHeaders] = useState<string[]>([]);
  const [previewRows, setPreviewRows] = useState<string[][]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFile = useCallback((file: File) => {
    setError(null);
    if (!file.name.endsWith('.csv') && !file.name.endsWith('.txt')) { setError('Use .csv ou .txt'); return; }
    const reader = new FileReader();
    reader.onload = (e) => {
      const { headers, rows } = parseCSV(e.target?.result as string);
      if (!headers.length) { setError('O arquivo está vazio. Exporte de novo da planilha, com os títulos na primeira linha.'); return; }
      if (!rows.length) { setError('O arquivo só tem os títulos. Coloque um contato por linha e envie de novo.'); return; }
      setFileName(file.name); setPreviewHeaders(headers); setPreviewRows(rows.slice(0, 5)); onDataParsed(headers, rows);
    };
    reader.readAsText(file, 'UTF-8');
  }, [onDataParsed]);

  return (
    <div className="space-y-4">
      {!fileName ? (
        <div onDragOver={e => { e.preventDefault(); setIsDragging(true); }} onDragLeave={() => setIsDragging(false)}
          onDrop={e => { e.preventDefault(); setIsDragging(false); const f = e.dataTransfer.files[0]; if (f) handleFile(f); }}
          className={`relative border border-dashed rounded-2xl p-8 text-center cursor-pointer transition-all ${isDragging ? 'border-[var(--via-navy-30)] bg-[var(--via-navy-05)]' : 'border-[var(--via-navy-14)] hover:border-[var(--via-navy-25)] hover:bg-[var(--via-navy-02)]'}`}>
          <input type="file" accept=".csv,.txt" onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); }} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
          <Upload className="w-10 h-10 mx-auto mb-3 text-muted-foreground" strokeWidth={1.5} />
          <p className="text-sm font-medium text-foreground">Arraste seu arquivo CSV aqui</p>
          <p className="text-xs text-muted-foreground mt-1">ou clique para selecionar</p>
        </div>
      ) : (
        <div className="flex items-center gap-3 p-3 bg-[var(--via-navy-03)] rounded-xl border border-[var(--via-navy-08)]">
          <FileText className="w-5 h-5 text-foreground" strokeWidth={1.75} />
          <div className="flex-1 min-w-0"><p className="text-sm font-medium text-foreground truncate">{fileName}</p><p className="font-mono text-xs tabular-nums text-muted-foreground">{previewHeaders.length} colunas</p></div>
          <button onClick={() => { setFileName(null); setPreviewHeaders([]); setPreviewRows([]); onDataParsed([], []); }} className="p-1.5 rounded-lg hover:bg-destructive/10" aria-label="Remover arquivo"><X className="w-4 h-4 text-muted-foreground" /></button>
        </div>
      )}
      {error && <div className="flex items-center gap-2 p-3 bg-destructive/5 border border-destructive/20 rounded-xl text-sm text-destructive"><AlertCircle className="w-4 h-4" />{error}</div>}
      {previewHeaders.length > 0 && previewRows.length > 0 && (
        <div className="border border-[var(--via-navy-08)] rounded-xl overflow-hidden">
          <div className="px-4 py-2 bg-[var(--via-navy-03)] border-b border-[var(--via-navy-08)]"><p className="eyebrow">Prévia</p></div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-[var(--via-navy-08)]">{previewHeaders.map((h, i) => <th key={i} className="px-3 py-2 text-left text-xs font-medium text-foreground bg-[var(--via-navy-03)]">{h}</th>)}</tr></thead>
              <tbody>{previewRows.map((row, i) => <tr key={i} className="row-wash border-b border-[var(--via-navy-06)] last:border-0">{row.map((cell, j) => <td key={j} className="px-3 py-2 text-xs text-muted-foreground truncate max-w-[200px]">{cell || <span className="text-[var(--via-ink-3)] opacity-60">vazio</span>}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default CsvUploader;