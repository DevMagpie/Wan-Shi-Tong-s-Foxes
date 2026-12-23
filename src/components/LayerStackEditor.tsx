import { ArrowDown, ArrowUp, Layers, Plus, Trash2 } from 'lucide-react';
import type { ExtractMode, LayerTrace, ParserLayer, SelectorEngine } from '../types/archiver';

interface LayerStackEditorProps {
  ownerLabel: string;
  layers: ParserLayer[];
  traces?: LayerTrace[];
  isChapterUrl?: boolean;
  onChange: (next: ParserLayer[]) => void;
}

function makeLayerId(): string {
  return `lyr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function LayerStackEditor({
  ownerLabel,
  layers,
  traces,
  isChapterUrl = false,
  onChange,
}: LayerStackEditorProps) {
  function addLayer() {
    const newLayer: ParserLayer = {
      id: makeLayerId(),
      engine: 'css',
      expression: '',
      extractMode: isChapterUrl ? 'attr' : 'text',
      attrName: isChapterUrl ? 'href' : undefined,
      regexFlags: 'gi',
      regexGroup: 1,
      multiple: true,
    };
    onChange([...layers, newLayer]);
  }

  function updateLayer(id: string, patch: Partial<ParserLayer>) {
    onChange(layers.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }

  function removeLayer(id: string) {
    onChange(layers.filter((l) => l.id !== id));
  }

  function moveLayer(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= layers.length) return;
    const copy = [...layers];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    onChange(copy);
  }

  const traceSummary =
    traces && traces.length > 1
      ? traces.map((t) => `L${t.layerIndex + 1}: ${t.matchCount}`).join(' → ')
      : null;

  return (
    <div className="space-y-2">
      {layers.length > 0 && (
        <div className="rounded-md border border-[var(--color-hairline)] bg-[var(--color-subtle)]/55 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--color-ink-muted)]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--color-ink)]">
              <Layers className="h-3.5 w-3.5 text-[var(--color-accent)]" aria-hidden="true" />
              Stacked Sub-Layers (each runs inside the previous layer&apos;s output)
            </span>
            {traceSummary && (
              <span className="font-mono text-[11px] text-[var(--color-ink-muted)] tabular-nums">
                {traceSummary}
              </span>
            )}
          </div>

          <div className="space-y-2">
            {layers.map((layer, idx) => {
              const stepNumber = idx + 2; // Layer 1 is the base selector above
              const layerTrace = traces?.find((t) => t.layerIndex === idx + 1);
              const isLastChapterLayer = isChapterUrl && idx === layers.length - 1;

              return (
                <div
                  key={layer.id}
                  className="rounded border border-[var(--color-hairline)] bg-[var(--color-surface)] p-2.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="font-mono font-semibold text-[var(--color-accent)] tabular-nums">
                        Layer {stepNumber}
                      </span>
                      <span className="text-[var(--color-ink-faint)]">
                        runs on Layer {stepNumber - 1} result
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {layerTrace && (
                        <span
                          className={`font-mono text-[11px] tabular-nums ${
                            layerTrace.error
                              ? 'text-[var(--color-danger)]'
                              : layerTrace.matchCount > 0
                                ? 'text-[var(--color-ok)]'
                                : 'text-[var(--color-ink-faint)]'
                          }`}
                        >
                          {layerTrace.error
                            ? 'Error'
                            : `${layerTrace.matchCount} match${layerTrace.matchCount === 1 ? '' : 'es'}`}
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveLayer(idx, -1)}
                        aria-label={`Move ${ownerLabel} layer ${stepNumber} up`}
                        className="rounded p-1 text-[var(--color-ink-faint)] hover:bg-[var(--color-subtle)] hover:text-[var(--color-ink)] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === layers.length - 1}
                        onClick={() => moveLayer(idx, 1)}
                        aria-label={`Move ${ownerLabel} layer ${stepNumber} down`}
                        className="rounded p-1 text-[var(--color-ink-faint)] hover:bg-[var(--color-subtle)] hover:text-[var(--color-ink)] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeLayer(layer.id)}
                        aria-label={`Remove ${ownerLabel} layer ${stepNumber}`}
                        className="rounded p-1 text-[var(--color-ink-faint)] hover:bg-[var(--color-danger-soft)] hover:text-[var(--color-danger)] cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-[100px_1fr_115px]">
                    <select
                      aria-label={`${ownerLabel} layer ${stepNumber} engine`}
                      value={layer.engine}
                      onChange={(e) => {
                        const nextEngine = e.target.value as SelectorEngine;
                        updateLayer(layer.id, {
                          engine: nextEngine,
                          extractMode:
                            nextEngine === 'regex'
                              ? 'text'
                              : isLastChapterLayer
                                ? 'attr'
                                : layer.extractMode,
                          attrName:
                            nextEngine !== 'regex' && isLastChapterLayer
                              ? layer.attrName || 'href'
                              : layer.attrName,
                        });
                      }}
                      className="rounded border border-[var(--color-hairline-strong)] px-2 py-1 text-xs font-medium"
                    >
                      <option value="css">CSS</option>
                      <option value="xpath">XPath</option>
                      <option value="regex">RegEx</option>
                    </select>

                    <input
                      aria-label={`${ownerLabel} layer ${stepNumber} expression`}
                      type="text"
                      value={layer.expression}
                      onChange={(e) => updateLayer(layer.id, { expression: e.target.value })}
                      placeholder={
                        layer.engine === 'css'
                          ? 'li a'
                          : layer.engine === 'xpath'
                            ? './/a[@href]'
                            : '"href"\\s*:\\s*"([^"]+)"'
                      }
                      className="rounded border border-[var(--color-hairline-strong)] px-2 py-1 font-mono text-xs"
                    />

                    {layer.engine !== 'regex' ? (
                      <select
                        aria-label={`${ownerLabel} layer ${stepNumber} extract mode`}
                        value={isLastChapterLayer ? 'attr' : layer.extractMode}
                        disabled={isLastChapterLayer}
                        onChange={(e) =>
                          updateLayer(layer.id, { extractMode: e.target.value as ExtractMode })
                        }
                        className="rounded border border-[var(--color-hairline-strong)] px-2 py-1 text-xs disabled:opacity-70"
                      >
                        <option value="text">Text</option>
                        <option value="innerHTML">innerHTML</option>
                        <option value="outerHTML">outerHTML</option>
                        <option value="attr">Attribute</option>
                      </select>
                    ) : (
                      <input
                        aria-label={`${ownerLabel} layer ${stepNumber} regex flags`}
                        type="text"
                        value={layer.regexFlags ?? 'gi'}
                        onChange={(e) => updateLayer(layer.id, { regexFlags: e.target.value })}
                        placeholder="flags (gi)"
                        className="rounded border border-[var(--color-hairline-strong)] px-2 py-1 font-mono text-xs"
                      />
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--color-ink-muted)]">
                    {layer.engine !== 'regex' && (isLastChapterLayer || layer.extractMode === 'attr') && (
                      <label className="flex items-center gap-1.5">
                        Attr:
                        <input
                          type="text"
                          value={layer.attrName ?? (isLastChapterLayer ? 'href' : '')}
                          onChange={(e) => updateLayer(layer.id, { attrName: e.target.value })}
                          placeholder="href"
                          className="w-24 rounded border border-[var(--color-hairline-strong)] px-1.5 py-0.5 font-mono text-[11px]"
                        />
                      </label>
                    )}
                    {layer.engine === 'regex' && (
                      <label className="flex items-center gap-1.5">
                        Group:
                        <input
                          type="number"
                          min={0}
                          value={layer.regexGroup ?? 1}
                          onChange={(e) =>
                            updateLayer(layer.id, { regexGroup: Number(e.target.value) || 0 })
                          }
                          className="w-14 rounded border border-[var(--color-hairline-strong)] px-1.5 py-0.5 font-mono text-[11px] tabular-nums"
                        />
                      </label>
                    )}
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isLastChapterLayer ? true : layer.multiple}
                        disabled={isLastChapterLayer}
                        onChange={(e) => updateLayer(layer.id, { multiple: e.target.checked })}
                        className="accent-[var(--color-accent)]"
                      />
                      Multiple
                    </label>
                    {layerTrace?.error && (
                      <span className="text-[var(--color-danger)]">{layerTrace.error}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={addLayer}
        className="inline-flex items-center gap-1 rounded border border-[var(--color-hairline)] bg-[var(--color-surface)] px-2 py-1 text-[11px] font-medium text-[var(--color-ink-muted)] hover:border-[var(--color-accent)] hover:text-[var(--color-accent)] whitespace-nowrap cursor-pointer"
      >
        <Plus className="h-3 w-3" aria-hidden="true" />
        Add Layer
      </button>
    </div>
  );
}
